"""Encrypt staff credentials before they enter any Swagger HTTP request."""

import base64
import json
import re
import secrets

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

CHALLENGE_PATH = "/api/v1/staff/login-challenge"
PROTECTED_PATHS = {"/api/v1/staff/sessions", "/api/v1/staff/password"}
LOGIN = "login+jwe"
RESET = "reset+jwe"
COMPACT = re.compile(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){4}")
MAX_ENVELOPE = 8192
MAX_PAYLOAD = 4096
KEY_BITS = 2048


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def _public_key(info):
    if not isinstance(info, dict) or set(info) != {"challenge", "publicKey"}:
        raise ValueError("Invalid challenge")
    kid = info["challenge"]
    if not isinstance(kid, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", kid):
        raise ValueError("Invalid challenge identifier")
    if _b64(base64.urlsafe_b64decode(kid + "=")) != kid:
        raise ValueError("Invalid challenge identifier")
    spki = info["publicKey"]
    if not isinstance(spki, str) or len(spki) > 1024:
        raise ValueError("Invalid key")
    der = base64.b64decode(spki, validate=True)
    try:
        key = serialization.load_der_public_key(der)
    except UnsupportedAlgorithm:
        raise ValueError("Invalid key") from None
    if (
        not isinstance(key, rsa.RSAPublicKey)
        or key.key_size != KEY_BITS
        or key.public_numbers().e != 65537
        or key.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        != der
    ):
        raise ValueError("Expected an RSA SPKI key")
    return key


def seal_credentials(info, payload, purpose):
    if purpose not in {LOGIN, RESET}:
        raise ValueError("Invalid credential operation")
    plaintext = _encode(payload)
    if len(plaintext) > MAX_PAYLOAD:
        raise ValueError("Credentials too long")
    key = _public_key(info)
    header = {"alg": "RSA-OAEP-256", "enc": "A256GCM", "kid": info["challenge"], "typ": purpose}
    protected = _b64(_encode(header))
    content_key = AESGCM.generate_key(bit_length=256)
    encrypted_key = key.encrypt(
        content_key,
        padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
    )
    iv = secrets.token_bytes(12)
    sealed = AESGCM(content_key).encrypt(iv, plaintext, protected.encode("ascii"))
    envelope = ".".join(
        [protected, _b64(encrypted_key), _b64(iv), _b64(sealed[:-16]), _b64(sealed[-16:])]
    )
    if len(envelope) > MAX_ENVELOPE:
        raise ValueError("Credentials too long")
    return {"envelope": envelope}


def envelope_only(data):
    # Validate without normalizing or decrypting the original request. Reject duplicate fields.
    try:
        entries = json.loads(data, object_pairs_hook=tuple)
    except (UnicodeError, ValueError, RecursionError):
        return False
    if not isinstance(entries, tuple) or len(entries) != 1:
        return False
    name, token = entries[0]
    return (
        name == "envelope"
        and isinstance(token, str)
        and len(token) <= MAX_ENVELOPE
        and COMPACT.fullmatch(token) is not None
    )
