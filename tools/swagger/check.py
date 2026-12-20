"""Drive a disposable FastAPI+Go test service from the published OpenAPI operation IDs."""

import json
import secrets
import time
from collections import Counter
from datetime import datetime, timezone
from urllib.parse import quote, urlsplit

import httpx
from jsonschema import Draft7Validator, FormatChecker

import catalog
import clients
import fulfill
import knowledge
from auth_envelope import LOGIN, RESET, envelope_only, seal_credentials
from gateway import FIXTURE, ROLE_LOGIN, login_body
from runtime import API, DEMO, LOOPBACK, ROOT


class Run:
    def __init__(self, http, env):
        self.http = http
        self.channel = env.channel
        self.env = env
        self.tokens = {}
        self.results = []
        self.doc = http.get("/openapi.json").raise_for_status().json()
        self.index = {
            op["operationId"]: (path, m, op)
            for path, v in self.doc["paths"].items()
            for m, op in v.items()
        }
        # Each page gets fresh idempotency examples without replacing real contract inputs.
        next_doc = http.get("/openapi.json").raise_for_status().json()

        def sample_key(doc):
            entry = doc["paths"]["/api/v1/mini/orders"]["post"]
            return next(p["example"] for p in entry["parameters"] if p["name"] == "Idempotency-Key")

        assert sample_key(self.doc) != sample_key(next_doc)
        assert http.get("/docs").raise_for_status().text.count("data-role=") == len(ROLE_LOGIN)
        assert http.get("/_ui/swagger-ui-bundle.js").status_code == 200
        assert http.get("/_ui/swagger-ui.css").status_code == 200
        if (ROOT / "REVISION").is_file():
            index = http.get("/admin/").raise_for_status()
            assert "/admin/assets/" in index.text
            assert "script-src 'self' 'unsafe-inline'" not in index.headers["content-security-policy"]
            for asset in (ROOT / "admin/assets").iterdir():
                data = http.get("/admin/assets/" + asset.name).raise_for_status().content
                assert data == asset.read_bytes()
                assert all(value.encode() not in data for value in env.credentials.values())
        assert http.post("/_lab/session/admin").status_code == 403
        assert (
            http.post(
                "/_lab/otp", headers={"X-Cafe-Lab": "swagger", "Origin": "https://example.invalid"}
            ).status_code
            == 403
        )
        assert http.get("/openapi.json", headers={"Host": "example.invalid"}).status_code == 403
        frozen = json.loads(API.read_text())
        assert self.doc["components"] == frozen["components"]
        assert len(self.index) == sum(len(items) for items in frozen["paths"].values())
        for key, (path, m, op) in self.index.items():
            original = frozen["paths"][path][m]
            assert original["operationId"] == key
            assert original["responses"] == op["responses"] and original["security"] == op["security"]
            if "requestBody" in op:
                block = op["requestBody"]["content"]["application/json"]
                assert (
                    block["schema"] == original["requestBody"]["content"]["application/json"]["schema"]
                )
                if "example" in block:
                    self.validate(block["schema"], block["example"], key + " example")

    def validate(self, schema, instance, label):
        v = Draft7Validator(
            dict(schema, components=self.doc["components"]), format_checker=FormatChecker()
        )
        error = next(v.iter_errors(instance), None)
        if error:
            raise AssertionError(f"{label}: {error.json_path} violates {error.validator}")

    def call(
        self,
        op,
        role="admin",
        *,
        args=None,
        body=None,
        headers=None,
        raw=None,
        expect=None,
        response_headers=None,
    ):
        path, method, spec = self.index[op]
        args = dict(args or {})
        headers = dict(headers or {})
        if role:
            headers["Authorization"] = "Bearer " + self.tokens[role]
        success = next(int(x) for x in spec["responses"] if x.startswith("2"))
        status = success if expect is None else expect
        for p in spec["parameters"]:
            k = p["name"]
            if k == "Idempotency-Key":
                headers.setdefault(k, secrets.token_hex(16))
            value = headers.get(k) if p["in"] == "header" else args.get(k)
            if p.get("required") or value is not None:
                self.validate(p["schema"], value, op + " " + k)
            if p["in"] == "path":
                path = path.replace("{" + k + "}", quote(str(args.pop(k)), safe=""))
        if "requestBody" in spec:
            self.validate(
                spec["requestBody"]["content"]["application/json"]["schema"],
                body if raw is None else json.loads(raw),
                op + " input",
            )
        else:
            assert body is None and raw is None, op
        if op in ("staffLogin", "resetPassword"):
            assert not args and not role and raw is None and envelope_only(json.dumps(body))
        started = time.monotonic()
        r = self.http.request(
            method.upper(), path, headers=headers, json=body, content=raw, params=args
        )
        elapsed = round(1000 * (time.monotonic() - started), 2)
        if r.status_code != status:
            raise AssertionError(f"{op} / {role} returned {r.status_code}, expected {status}")
        response = spec["responses"][str(status)]
        for name, expected in (response_headers or {}).items():
            assert name in response["headers"] and r.headers.get(name) == expected, (op, name)
        result = None
        if "content" in response:
            assert r.headers.get("content-type", "").startswith("application/json"), op
            result = r.json()
            self.validate(response["content"]["application/json"]["schema"], result, op + " response")
        elif status == 204:
            assert not r.content, op
        self.results.append(
            {"id": op, "status": status, "role": role or spec["x-access"], "ms": elapsed}
        )
        return result

    def blob(self, method, url, content=None, content_type=None, expect=200):
        u = urlsplit(url)
        assert u.scheme == "http" and u.netloc == f"{LOOPBACK}:{self.env.public_port}"
        assert u.path.startswith(("/mock-exports/", "/mock-storage/"))
        headers = {"content-type": content_type} if content_type else {}
        r = self.http.request(method, u.path, content=content, headers=headers)
        assert r.status_code == expect, ("attachment", r.status_code, expect)
        return r.content

    def login(self, role):
        challenge = self.call("loginChallenge", None) if ROLE_LOGIN[role] == "staff" else None
        body = login_body(self.env, role, challenge)
        data = self.call(ROLE_LOGIN[role] + "Login", None, body=body)
        if challenge:
            self.call("staffLogin", None, body=body, expect=400)
        assert data["user"]["id"] == role
        self.tokens[role] = data["token"]
        return data

    def proof(self, purpose, mobile, role=None):
        challenge = self.call("challenge", role, body={"mobile": mobile, "purpose": purpose})
        command = {"challengeId": challenge["id"], "code": self.env.otp}
        grant = self.call("verify", role, body=command)
        self.call("verify", role, body=command, expect=401)
        return grant["proof"]

    def activate_staff(self, invitation):
        call = self.call
        invite = call("inviteStaff", body=invitation)
        mobile = invitation["phone"]
        command = {
            "proof": self.proof("ACTIVATE", mobile),
            "newPassword": secrets.token_urlsafe(20),
        }
        sealed = seal_credentials(call("loginChallenge", None), command, RESET)
        call("resetPassword", None, body=sealed)
        call("resetPassword", None, body=sealed, expect=400)
        # New ciphertext, spent OTP proof. This must still fail independently of replay checks.
        reused = seal_credentials(call("loginChallenge", None), command, RESET)
        call("resetPassword", None, body=reused, expect=401)
        credentials = {"account": invite["id"], "password": command["newPassword"]}
        login = seal_credentials(call("loginChallenge", None), credentials, LOGIN)
        staff = call("staffLogin", None, body=login)
        self.tokens["new"] = staff["token"]
        profile = call("profile", "new")
        assert profile["id"] == invite["id"] and profile["role"] == invitation["role"]
        if profile["role"] == "ORDER_MANAGER":
            assert all(u["id"] != invite["id"] for u in call("sales"))
            assert call("staffOrders", "new") == call("staffOrders")
            call("customers", "new", expect=403)
            call("employees", "new", expect=403)
        change = {
            "proof": self.proof("STEP_UP", DEMO["mobiles"]["admin"], "admin"),
            "status": "FROZEN",
            "version": 1,
        }
        call("employeeStatus", body=change, args={"id": invite["id"]})
        call("profile", "new", expect=401)
        return [
            command["newPassword"],
            command["proof"],
            mobile,
            sealed["envelope"],
            login["envelope"],
        ]

    def team(self):
        call = self.call
        admin = call("profile")
        assert admin["id"] == "admin"
        assert len(call("sales", "sales")) == 1
        assert any(u["id"] == admin["id"] for u in call("sales"))
        assert {u["role"] for u in call("employees")} == {"ADMIN", "SALES", "ORDER_MANAGER"}
        assert call("profile", "orders")["role"] == "ORDER_MANAGER"
        assert all(u["role"] != "ORDER_MANAGER" for u in call("sales"))
        call("employees", "sales", expect=403)
        sample = FIXTURE["bodies"]
        protected = self.activate_staff(sample["inviteStaff"])
        protected += self.activate_staff(FIXTURE["orderManager"])
        self.call("preference", "sales", body=sample["preference"])
        device = {"id": "demo-staff-device"}
        self.call("registerDevice", "sales", args=device, body=sample["registerDevice"])
        self.call("removeDevice", args=device, expect=404)
        self.call("removeDevice", "sales", args=device)
        messages = call("messages", "sales")
        call("markRead", "sales", args={"id": messages[0]["id"]})
        audit = call("audit")
        assert any(e["action"] == "employeeStatus" for e in audit)
        assert all(
            secret not in json.dumps(audit)
            for secret in [*self.env.credentials.values(), *protected]
        )

    def orders(self):
        call = self.call
        sample = FIXTURE["bodies"]["placeOrder"]
        key = {"Idempotency-Key": secrets.token_hex(18)}
        order = call("placeOrder", "buyer", body=sample, headers=key)
        assert order == call("placeOrder", "buyer", body=sample, headers=key)
        assert order["status"] == "UNPAID" and order["totalFen"] == 46400
        target = {"id": order["id"]}
        for role in ("sales", "admin"):
            assert sum(m["orderId"] == order["id"] for m in call("messages", role)) == 1
            assert call("staffOrder", role, args=target) == order
        assert order in call("miniOrders", "buyer")
        assert call("miniOrder", "buyer", args=target) == order
        assert all(o["salesId"] == "sales" for o in call("staffOrders", "sales"))
        assert len(call("staffOrders")) > len(call("staffOrders", "sales"))
        assert call("staffOrders", "orders") == call("staffOrders")
        assert call("staffOrder", "orders", args=target) == order
        call("placeOrder", "orders", body=sample, expect=403)
        assert all(c["salesId"] == "sales" for c in call("customers", "sales"))
        call("staffOrder", "sales", args={"id": "YR000085"}, expect=404)
        call("ship", args=target, body=FIXTURE["bodies"]["ship"], expect=409)
        call("placeOrder", "admin", body=sample, expect=403)

    def renewal(self):
        # Keep all credentials out of the report. Only the returned user is JSON.
        wire = login_body(self.env, "sales", self.call("loginChallenge", None))
        mode = {"X-Session-Mode": "app"}
        auth = self.http.post(self.index["staffLogin"][0], headers=mode, json=wire)
        assert auth.status_code == 200 and set(auth.json()) == {"user"}
        assert auth.headers["Authorization"].startswith("Bearer ")
        headers = {**mode, "X-Refresh-Token": auth.headers["X-Refresh-Token"]}
        renewed = self.call("sessionRefresh", None, headers=headers)
        assert renewed == auth.json()
        self.call("sessionRefresh", None, headers=headers, expect=401)

    def verify(self):
        assert self.call("health", None) == {"status": "ok"}
        for role in ROLE_LOGIN:
            self.login(role)
        self.renewal()
        self.orders()
        fulfill.check(self)
        clients.check(self)
        catalog.check(self)
        knowledge.check(self)
        self.team()
        for actor in ROLE_LOGIN:
            self.call("logout", actor)
            self.call("profile" if ROLE_LOGIN[actor] == "staff" else "customer", actor, expect=401)
        passed = {r["id"] for r in self.results if r["status"] < 300}
        missing = sorted(set(self.index) - passed)
        assert not missing, ("missing", missing)
        return {
            "verifiedAt": datetime.now(timezone.utc).isoformat(),
            "operations": sorted(passed),
            "statusCounts": dict(Counter(str(x["status"]) for x in self.results)),
            "checks": self.results,
        }


def validate(env, output):
    with httpx.Client(
        base_url=f"http://{LOOPBACK}:{env.public_port}", timeout=15, trust_env=False
    ) as client:
        result = Run(client, env).verify()
    if (ROOT / "REVISION").is_file():
        result["revision"] = (ROOT / "REVISION").read_text().strip()
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(json.dumps(result, indent=2) + "\n")
    print(
        "PASS",
        len(result["operations"]),
        "operations,",
        len(result["checks"]),
        "requests",
        result["statusCounts"],
    )
