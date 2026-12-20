"""Isolated local merchant. No production host, credential, or private key input."""

import ipaddress
import json
import os
import secrets
import ssl
import subprocess
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import httpx
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa

ROOT = Path(__file__).resolve().parents[2]
LOOPBACK = "127.0.0.1"
API = ROOT / "contracts/openapi.local.json"
ROLE_KEY = {
    "admin": "CAFE_ADMIN_PASSWORD",
    "sales": "CAFE_SALES_PASSWORD",
    "orders": "CAFE_ORDER_PASSWORD",
    "buyer": "CAFE_BUYER_CODE",
    "guest": "CAFE_GUEST_CODE",
}
DEMO = json.loads((ROOT / "server/internal/commerce/demo.json").read_text())
PEM = serialization.Encoding.PEM


def temporary_tls(directory):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = datetime.now(timezone.utc)
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, LOOPBACK)])
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(days=365))
        .add_extension(
            x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(LOOPBACK))]), False
        )
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
        .sign(key, hashes.SHA256())
    )
    cert_path, key_path = directory / "test.pem", directory / "test.key"
    cert_path.write_bytes(cert.public_bytes(PEM))
    key_path.write_bytes(
        key.private_bytes(PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    )
    return {"CAFE_TLS_CERT": str(cert_path), "CAFE_TLS_KEY": str(key_path)}


def build():
    local = ROOT / ".tools/go/bin/go"
    target = ROOT / ".local/swagger/cafe"
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(local) if local.exists() else "go", "build", "-trimpath", "-o", str(target), "./cmd/cafe"],
        cwd=ROOT / "server",
        env={**os.environ, "GOCACHE": str(ROOT / "server/.local/build")},
        check=True,
    )
    return target


@contextmanager
def backend(binary, port, public_port, persistent=None, *, access_log=None):
    """A distinct signing key, TLS trust root, and login set for each process."""
    channel = SimpleNamespace(
        app_id="mock-test-app",
        merchant_id="mock-test-merchant",
        serial="ABCD1234",
        api_key=secrets.token_hex(16).encode(),
        private=rsa.generate_private_key(public_exponent=65537, key_size=2048),
    )
    credentials = {k: secrets.token_urlsafe(24) for k in ROLE_KEY}
    # Only the persistent SSH-only instance has stable staff passwords. Verification
    # and buyer sessions stay independent from the interactive test instance.
    if persistent:
        for name in ("admin", "sales", "orders"):
            secret = os.environ.get(ROLE_KEY[name])
            if secret:
                if len(secret) < 16:
                    raise ValueError(ROLE_KEY[name])
                credentials[name] = secret
    otp = str(secrets.randbelow(900000) + 100000)
    with tempfile.TemporaryDirectory(prefix="cafe-mock-") as temp:
        directory = Path(temp)
        pub = directory / "platform.pem"
        pub.write_bytes(
            channel.private.public_key().public_bytes(
                PEM, serialization.PublicFormat.SubjectPublicKeyInfo
            )
        )
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "TZ", "HOME", "TMPDIR")}
        env.update(temporary_tls(directory))
        env.update({v: credentials[k] for k, v in ROLE_KEY.items()})
        env.update(
            CAFE_MOCK_SCENARIOS="1",
            CAFE_PORT=str(port),
            CAFE_MOCK_OTP=otp,
            CAFE_MOCK_BASE=f"http://{LOOPBACK}:{public_port}",
            CAFE_MOCK_WECHAT_SERIAL=channel.serial,
            CAFE_MOCK_WECHAT_APP_ID=channel.app_id,
            CAFE_MOCK_WECHAT_MERCHANT_ID=channel.merchant_id,
            CAFE_MOCK_WECHAT_PUBLIC_KEY=str(pub),
            CAFE_MOCK_WECHAT_API_KEY=channel.api_key.decode(),
        )
        if persistent:
            path = Path(persistent)
            path.mkdir(parents=True, exist_ok=True, mode=0o700)
            env.update(
                CAFE_STATE=str(path / "test.enc"), CAFE_SNAPSHOT_KEY=os.environ["CAFE_SNAPSHOT_KEY"]
            )
        trust = ssl.create_default_context(cafile=env["CAFE_TLS_CERT"])
        base = f"https://{LOOPBACK}:{port}"
        process = subprocess.Popen([str(binary)], env=env, stdout=access_log)
        try:
            with httpx.Client(base_url=base, verify=trust, trust_env=False, timeout=3) as http:
                for _ in range(100):
                    if process.poll() is not None:
                        raise RuntimeError("Go service exited")
                    try:
                        if http.get("/healthz").json() == {"status": "ok"}:
                            break
                    except httpx.ConnectError:
                        time.sleep(0.08)
                else:
                    raise RuntimeError("Go service readiness timed out")
            yield SimpleNamespace(
                credentials=credentials,
                otp=otp,
                channel=channel,
                base=base,
                trust=trust,
                public_port=public_port,
                process=process,
            )
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
