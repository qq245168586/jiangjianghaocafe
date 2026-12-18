"""Swagger exposes the frozen Go contract. FastAPI forwards original request bytes."""

import json
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

import catalog
import clients
import fulfill
import httpx
from fastapi import FastAPI, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from runtime import API, LOOPBACK, ROOT
from swagger_ui_bundle import swagger_ui_path

HERE = Path(__file__).resolve().parent
FIXTURE = json.loads((HERE / "fixtures.json").read_text())
ALLOWED_HEADERS = {
    "authorization",
    "content-type",
    "idempotency-key",
    "wechatpay-timestamp",
    "wechatpay-nonce",
    "wechatpay-serial",
    "wechatpay-signature",
    "wechatpay-signature-type",
}
FORWARD = {"content-type", "content-disposition", "x-stock-version"}
ROLE_LOGIN = {"buyer": "mini", "guest": "mini", "admin": "staff", "sales": "staff", "orders": "staff"}


def schema():
    spec = json.loads(API.read_text())
    spec["servers"] = [{"url": "/"}]
    examples = {
        **catalog.EXAMPLES,
        **clients.EXAMPLES,
        **getattr(fulfill, "EXAMPLES", {}),
        **FIXTURE["bodies"],
    }
    params = {
        **getattr(catalog, "PARAMS", {}),
        **getattr(fulfill, "PARAMS", {}),
        **FIXTURE["parameters"],
        **clients.PARAMS,
    }
    for path, group in spec["paths"].items():
        for method, op in group.items():
            op_id = op["operationId"]
            if op_id in examples:
                op["requestBody"]["content"]["application/json"]["example"] = examples[op_id]
            for p in op["parameters"]:
                if p["name"] == "Idempotency-Key":
                    p["example"] = "demo-" + secrets.token_hex(10)
                elif p["name"] in params.get(op_id, {}):
                    p["example"] = params[op_id][p["name"]]
    return spec


def login_body(env, role):
    secret = env.credentials[role]
    if ROLE_LOGIN[role] == "mini":
        return {"code": secret}
    return {"account": role, "password": secret}


def application(env):
    @asynccontextmanager
    async def lifespan(app):
        async with httpx.AsyncClient(
            base_url=env.base, verify=env.trust, timeout=12, trust_env=False, follow_redirects=False
        ) as session:
            app.state.client = session
            yield

    app = FastAPI(
        docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan, redirect_slashes=False
    )
    doc = schema()
    app.openapi = lambda: doc
    app.mount("/_ui", StaticFiles(directory=swagger_ui_path), name="offline-ui")
    if (ROOT / "admin/index.html").is_file():
        app.mount("/admin", StaticFiles(directory=ROOT / "admin", html=True), name="management")
    allowed = {f"{host}:{env.public_port}" for host in (LOOPBACK, "localhost")}

    @app.middleware("http")
    async def boundary(request: Request, call_next):
        host = request.headers.get("host")
        origin = request.headers.get("origin")
        if (
            host not in allowed
            or (origin and origin != "http://" + host)
            or request.headers.get("sec-fetch-site") == "cross-site"
        ):
            return Response(status_code=403)
        response = await call_next(request)
        response.headers.update(
            {
                "cache-control": "no-store",
                "x-content-type-options": "nosniff",
                "x-frame-options": "DENY",
                "referrer-policy": "no-referrer",
                "content-security-policy": "default-src 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
            }
        )
        if request.url.path.startswith("/admin/"):
            response.headers["content-security-policy"] = (
                "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; "
                "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; form-action 'self'"
            )
        return response

    @app.get("/")
    async def index():
        return RedirectResponse("/docs")

    @app.get("/docs")
    async def docs():
        html = (HERE / "docs.html").read_text()
        version = ROOT / "REVISION"
        revision = version.read_text().strip()[:10] if version.is_file() else "local"
        link = '<a href="/checks">验收报告 ↗</a>' if (ROOT / "report.html").is_file() else ""
        return HTMLResponse(
            html.replace("%%MARK%%", (ROOT / "brand/mark.svg").read_text())
            .replace("%%VERSION%%", revision)
            .replace("%%REPORT%%", link)
        )

    @app.get("/checks")
    async def report():
        path = ROOT / "report.html"
        if not path.is_file():
            return Response(status_code=404)
        return HTMLResponse(path.read_text())

    @app.get("/openapi.json")
    async def contract():
        return JSONResponse(schema())

    @app.post("/_lab/session/{role}")
    async def lab_login(role: str, request: Request):
        # Only the isolated local Swagger UI can use the demo identities.
        if role not in ROLE_LOGIN or request.headers.get("x-cafe-lab") != "swagger":
            return Response(status_code=403)
        result = await app.state.client.post(
            f"/api/v1/{ROLE_LOGIN[role]}/sessions", json=login_body(env, role)
        )
        return Response(
            content=result.content, status_code=result.status_code, media_type="application/json"
        )

    @app.post("/_lab/otp")
    async def lab_otp(request: Request):
        if request.headers.get("x-cafe-lab") != "swagger":
            return Response(status_code=403)
        return JSONResponse({"code": env.otp})

    async def relay(request: Request):
        headers = {}
        for name in ALLOWED_HEADERS:
            values = request.headers.getlist(name)
            if len(values) > 1:
                return JSONResponse({"code": "INVALID_INPUT"}, 400)
            if values:
                headers[name] = values[0]
        raw = request.scope["raw_path"]
        if not raw.startswith(b"/") or raw.startswith(b"//") or b"\\" in raw:
            return Response(status_code=400)
        url = env.base + raw.decode("ascii")
        if request.scope["query_string"]:
            url += "?" + request.scope["query_string"].decode("ascii")
        limit = 2 * 1024 * 1024 if raw.startswith(b"/mock-storage/") else 65536
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > limit:
                return JSONResponse({"code": "INVALID_INPUT"}, 400)
            data.extend(chunk)
        try:
            result = await app.state.client.request(
                request.method, url, headers=headers, content=bytes(data)
            )
        except httpx.HTTPError:
            return JSONResponse({"code": "INTERNAL_ERROR"}, 502)
        return Response(
            result.content,
            result.status_code,
            {k: v for k, v in result.headers.items() if k in FORWARD},
        )

    for path, group in doc["paths"].items():
        for method, op in group.items():
            app.add_api_route(
                path,
                relay,
                methods=[method.upper()],
                operation_id=op["operationId"],
                name=op["operationId"],
            )
    app.add_api_route("/mock-storage/{token}", relay, methods=["GET", "PUT"], include_in_schema=False)
    app.add_api_route("/mock-exports/{token}", relay, methods=["GET"], include_in_schema=False)
    return app
