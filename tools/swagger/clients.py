"""Synthetic customer examples and scoped end-to-end scenarios for the Swagger runner."""

import base64
import hashlib
import json
from pathlib import Path

_FIXTURE = Path(__file__).resolve().parents[2] / "server/internal/commerce/client_fixtures.json"
_RESOURCES = json.loads(_FIXTURE.read_text(encoding="utf-8"))
_SAMPLE = _RESOURCES["examples"]
_COMPANY = _SAMPLE["company"]
_BUYER = _SAMPLE["buyer"]
_SALES_CODE = next(k for k, v in _RESOURCES["salesCodes"].items() if v == "sales")
_PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4ssoPAASCAe0LkviQAAAAAElFTkSuQmCC"
)
_PROOF = "<BIND proof>"
EXAMPLES = {
    "enroll": {"salesCode": _SALES_CODE, "proof": _PROOF, "profile": _BUYER},
    "acceptInvite": {"inviteId": "<inviteId>", "proof": _PROOF},
    "addAddress": _SAMPLE["secondAddress"],
    "editAddress": {**_SAMPLE["secondAddress"], "detail": _SAMPLE["newDetail"]},
    "buyerPermit": _SAMPLE["permit"],
    "createCustomer": _COMPANY,
    "transfer": {"salesId": "admin", "version": 1},
    "editCustomer": {
        "version": 1,
        "name": _COMPANY["name"],
        "phone": _COMPANY["phone"],
        "contact": _COMPANY["contact"],
        "address": _COMPANY["address"],
    },
    "replaceLicense": {
        "version": 1,
        "licenseRef": _COMPANY["licenseRef"],
        "name": _SAMPLE["otherName"],
        "type": _COMPANY["type"],
        "reason": _SAMPLE["reason"],
    },
    "newStore": _SAMPLE["address"],
    "staffPermit": _SAMPLE["newPermit"],
    "invite": _SAMPLE["invitation"],
    "upload": {
        "kind": "LICENSE",
        "contentType": "image/png",
        "bytes": len(_PIXEL),
        "sha256": hashlib.sha256(_PIXEL).hexdigest(),
    },
}

# Mutable operations use placeholder IDs so a single click cannot transfer or
# revoke the shared demo customer's existing account.
_NEW_CUSTOMER = {"id": "replace-with-new-customer-id"}
_NEW_STORE = {"id": "replace-with-new-store-id"}
_FILE = {"id": "replace-with-upload-ref"}
PARAMS = {
    "resolveSales": {"code": _SALES_CODE},
    "customerDetail": {"id": "daylight"},
    "transfer": _NEW_CUSTOMER,
    "editCustomer": _NEW_CUSTOMER,
    "replaceLicense": _NEW_CUSTOMER,
    "newStore": _NEW_CUSTOMER,
    "invite": _NEW_CUSTOMER,
    "revokeBuyer": {**_NEW_CUSTOMER, "buyerId": "guest"},
    "editAddress": _NEW_STORE,
    "buyerPermit": _NEW_STORE,
    "staffPermit": _NEW_STORE,
    "readFile": _FILE,
    "ocr": _FILE,
}


def _verify(value, message):
    if not value:
        raise AssertionError(message)


def _upload(run):
    ticket = run.call("upload", "guest", body=EXAMPLES["upload"])
    file_args = {"id": ticket["ref"]}
    run.call("readFile", "guest", args=file_args, expect=404)
    run.blob("PUT", ticket["uploadUrl"], content=_PIXEL, content_type="image/png", expect=204)
    run.call("readFile", "buyer", args=file_args, expect=404)
    link = run.call("readFile", "guest", args=file_args)
    _verify(run.blob("GET", link["url"]) == _PIXEL, "blob round trip")
    run.blob("GET", link["url"], expect=404)
    info = run.call("ocr", "guest", args=file_args)
    _verify(info["creditCode"] == _BUYER["creditCode"], "OCR fixture")
    return ticket["ref"]


def _register_and_revoke(run):
    sales = run.call("resolveSales", "guest", args={"code": _SALES_CODE})
    _verify(sales["id"] == "sales", "sales code")
    file_ref = _upload(run)
    body = {
        **EXAMPLES["enroll"],
        "profile": {**_BUYER, "licenseRef": file_ref},
        "proof": run.proof("BIND", _BUYER["phone"], None),
    }
    registered = run.call("enroll", "guest", body=body)
    _verify(registered["salesId"] == sales["id"], "auto assignment")
    _verify(run.call("customer", "guest")["id"] == registered["id"], "auto binding")
    run.call("revokeBuyer", "sales", args={"id": registered["id"], "buyerId": "guest"})
    run.call("customer", "guest", expect=401)
    run.login("guest")
    run.call("customer", "guest", expect=403)
    run.call("readFile", "guest", args={"id": file_ref}, expect=404)


def _address_and_permit(run):
    before = run.call("customer", "buyer")
    stores = run.call("addresses", "buyer")
    original = [s["id"] for s in stores if s["address"]["isDefault"]]
    _verify(len(original) == 1, "single default address")
    added = run.call("addAddress", "buyer", body=EXAMPLES["addAddress"])
    target = {"id": added["id"]}
    edited = run.call("editAddress", "buyer", args=target, body=EXAMPLES["editAddress"])
    _verify(edited["address"] == EXAMPLES["editAddress"], "address edit")
    permit = run.call("buyerPermit", "buyer", args=target, body=EXAMPLES["buyerPermit"])
    patch = {**EXAMPLES["staffPermit"], "version": permit["version"]}
    changed = run.call("staffPermit", "sales", args=target, body=patch)
    _verify(changed["version"] == permit["version"] + 1, "permit version")
    run.call("staffPermit", "sales", args=target, body=patch, expect=409)
    stores = run.call("addresses", "buyer")
    _verify([s["id"] for s in stores if s["address"]["isDefault"]] == original, "default unchanged")
    _verify(run.call("customer", "buyer") == before, "non-default edits must leave v1 checkout intact")


def _invite_and_transfer(run):
    created = run.call("createCustomer", "sales", body=EXAMPLES["createCustomer"])
    key = {"id": created["id"]}
    duplicate = {**_COMPANY, "name": _SAMPLE["otherName"], "creditCode": _COMPANY["creditCode"].lower()}
    rejected = run.call("createCustomer", "admin", body=duplicate, expect=409)
    _verify(rejected["code"] == "DUPLICATE_CUSTOMER", "registry uniqueness")
    old = run.call("customerDetail", "sales", args=key)
    _verify(old["phone"] != _COMPANY["phone"] and old["address"] != _COMPANY["address"], "staff masks")
    edit = {**EXAMPLES["editCustomer"], "version": old["version"]}
    current = run.call("editCustomer", "sales", args=key, body=edit)
    run.call("editCustomer", "sales", args=key, body=edit, expect=409)
    change = {**EXAMPLES["replaceLicense"], "version": current["version"]}
    updated = run.call("replaceLicense", "sales", args=key, body=change)
    run.call("newStore", "sales", args=key, body=EXAMPLES["newStore"])
    invitation = {**EXAMPLES["invite"], "version": updated["version"]}
    stale = run.call("invite", "sales", args=key, body=invitation)
    transfer = {**EXAMPLES["transfer"], "version": updated["version"]}
    result = run.call("transfer", "admin", args=key, body=transfer)
    run.call("customerDetail", "sales", args=key, expect=404)
    proof = run.proof("BIND", invitation["mobile"], None)
    run.call("acceptInvite", "guest", body={"inviteId": stale["inviteId"], "proof": proof}, expect=409)
    current = run.call("invite", "admin", args=key, body={**invitation, "version": result["version"]})
    joined = run.call("acceptInvite", "guest", body={"inviteId": current["inviteId"], "proof": proof})
    _verify(
        joined["id"] == created["id"] and joined["salesId"] == "admin", "owner invite after transfer"
    )


def check(run):
    """Use an unbound guest for onboarding; keep the original buyer's order flow intact."""
    _register_and_revoke(run)
    _address_and_permit(run)
    _invite_and_transfer(run)
