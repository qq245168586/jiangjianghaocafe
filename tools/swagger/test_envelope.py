"""Local transport invariants. No remote credentials, ports or services."""

import base64
import json
import secrets
import unittest
from types import SimpleNamespace

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from auth_envelope import CHALLENGE_PATH, LOGIN, RESET, seal_credentials
from gateway import application


def decode(segment):
    return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))


class EnvelopeTest(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.spki = base64.b64encode(
            cls.key.public_key().public_bytes(
                serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
            )
        ).decode("ascii")

    def setUp(self):
        self.challenge = {"challenge": secrets.token_urlsafe(32), "publicKey": self.spki}
        self.password = secrets.token_urlsafe(18)

    def decrypt(self, body, typ):
        self.assertEqual(set(body), {"envelope"})
        compact = body["envelope"]
        self.assertTrue(self.password not in compact)
        self.assertRegex(compact, r"^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+){4}$")
        header, encrypted, nonce, data, tag = compact.split(".")
        self.assertEqual(
            json.loads(decode(header)),
            {
                "alg": "RSA-OAEP-256",
                "enc": "A256GCM",
                "kid": self.challenge["challenge"],
                "typ": typ,
            },
        )
        raw_key = self.key.decrypt(
            decode(encrypted),
            padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
        )
        self.assertEqual(len(raw_key), 32)
        self.assertEqual(len(decode(nonce)), 12)
        self.assertEqual(len(decode(tag)), 16)
        plaintext = AESGCM(raw_key).decrypt(
            decode(nonce), decode(data) + decode(tag), header.encode("ascii")
        )
        return json.loads(plaintext)

    def test_login_and_reset_are_compact_envelopes(self):
        for purpose, fields in [
            (LOGIN, {"account": "sales", "password": self.password}),
            (RESET, {"proof": secrets.token_urlsafe(24), "newPassword": self.password}),
        ]:
            sent = seal_credentials(self.challenge, fields, purpose)
            self.assertTrue(self.decrypt(sent, purpose) == fields)
            self.assertNotEqual(sent, seal_credentials(self.challenge, fields, purpose))

    def test_invalid_challenges_fail_closed(self):
        for change in ({"challenge": ""}, {"publicKey": "AA=="}, {"challenge": "=" * 43}):
            with self.assertRaises(ValueError):
                seal_credentials(self.challenge | change, {"password": self.password}, LOGIN)

    def test_payload_limit_is_checked_locally(self):
        with self.assertRaises(ValueError):
            seal_credentials(self.challenge, {"account": "sales", "password": "x" * 4096}, LOGIN)

    async def test_docs_use_applied_encryption(self):
        app = application(SimpleNamespace(public_port=18480))
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:18480", transport=httpx.ASGITransport(app=app)
        ) as client:
            page = await client.get("/docs")
            self.assertIn('id="credentials"', page.text)
            module = await client.get("/_lab/seal.js")
            self.assertEqual(module.status_code, 200)
            self.assertIn("sealCredentials", module.text)
            self.assertEqual(module.headers["cache-control"], "no-store")

    async def test_lab_switch_issues_envelope_and_rejects_plaintext(self):
        env = SimpleNamespace(
            base="https://127.0.0.1:18481", public_port=18480, credentials={"sales": self.password}
        )
        app = application(env)
        sent = []

        async def capture(req):
            self.assertTrue(self.password.encode() not in req.content)
            sent.append(req.url.path)
            if req.url.path == CHALLENGE_PATH:
                return httpx.Response(200, json=self.challenge)
            fields = self.decrypt(json.loads(req.content), LOGIN)
            self.assertTrue(fields == {"account": "sales", "password": self.password})
            return httpx.Response(200, json={"user": {"role": "SALES"}})

        async with (
            httpx.AsyncClient(base_url=env.base, transport=httpx.MockTransport(capture)) as backend,
            httpx.AsyncClient(
                base_url="http://127.0.0.1:18480", transport=httpx.ASGITransport(app=app)
            ) as client,
        ):
            app.state.client = backend
            session = await client.post("/_lab/session/sales", headers={"X-Cafe-Lab": "swagger"})
            self.assertEqual(session.status_code, 200)
            self.assertEqual(sent, [CHALLENGE_PATH, "/api/v1/staff/sessions"])
            for path, body in [
                ("/api/v1/staff/sessions", {"account": "sales", "password": "obsolete"}),
                ("/api/v1/staff/password", {"proof": "old", "newPassword": "obsolete"}),
            ]:
                self.assertEqual((await client.post(path, json=body)).status_code, 400)
            self.assertEqual(len(sent), 2)
