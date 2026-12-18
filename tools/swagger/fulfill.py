"""Synthetic merchant flow. Keys belong to this isolated local run only."""

import base64
import json
import secrets
import time
from datetime import datetime, timezone

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

BUYER = "buyer"
ADMIN = "admin"
DISPATCH = "orders"
STEP_UP_MOBILE = "13800001001"
SIGNATURE = "Wechatpay-Signature"
RETRY = "Idempotency-Key"
SKU = "huakui"


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# Swagger examples contain no reusable proof, signature or payment token.
_INVOICE = {"title": "Demo Coffee", "taxId": "91330106MA0YU0001L", "email": "buyer@example.invalid"}
_SHIP = {"carrier": "Local Express", "trackingNo": "MOCK-OUT-01"}
_RETURN_SHIP = {"carrier": "Local Express", "trackingNo": "MOCK-RETURN-01"}
_RETURN_LINES = [{"skuId": SKU, "quantity": 1}]
_CORRECTION = {**_SHIP, "trackingNo": "MOCK-OUT-02", "version": 1, "reason": "Label replaced"}
_EXAMPLE_PAID = {"id": "YR000086"}
_EXAMPLE_SHIPPED = {"id": "YR000085"}
_EXAMPLE_UNPAID = {"id": "YR000088"}
_EXAMPLE_CASE = {"id": "replace-with-case-id"}
EXAMPLES = {
    "ship": _SHIP,
    "correctShipment": _CORRECTION,
    "followup": {"note": "Deliver on business days"},
    "invoice": _INVOICE,
    "issueInvoice": {"number": "DEMO-INV-01", "issuedAt": _now()},
    "newCase": {
        "type": "REFUND",
        "reason": "Cancel before shipping",
        "items": [{"skuId": SKU, "quantity": 10}],
    },
    "requestReturn": {"note": "Send back the unopened bag"},
    "returnParcel": _RETURN_SHIP,
    "inspect": {"version": 3, "restock": _RETURN_LINES},
    "refund": {"version": 1, "freightFen": 0, "proof": "replace-with-step-up-proof"},
    "closeCase": {"reason": "Buyer withdrew request", "version": 1},
}
PARAMS = {
    "preparePay": _EXAMPLE_UNPAID,
    "paymentState": _EXAMPLE_PAID,
    "cancelOrder": _EXAMPLE_UNPAID,
    "miniParcel": {"id": "YR000089"},
    "receive": {"id": "YR000089"},
    "newCase": _EXAMPLE_PAID,
    "invoice": _EXAMPLE_PAID,
    "staffPayment": _EXAMPLE_PAID,
    "staffParcel": _EXAMPLE_SHIPPED,
    "ship": _EXAMPLE_PAID,
    "followup": _EXAMPLE_PAID,
    "correctShipment": _EXAMPLE_SHIPPED,
    "printCopy": _EXAMPLE_PAID,
    "issueInvoice": {"id": "replace-with-invoice-id"},
    **{
        op: _EXAMPLE_CASE
        for op in (
            "caseDetail",
            "manageCase",
            "returnParcel",
            "requestReturn",
            "inspect",
            "refund",
            "closeCase",
        )
    },
}


def _json_bytes(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()


def signed_event(channel, kind, detail):
    """Serialize once, sign those exact bytes and pass them unchanged to FastAPI."""
    event = {"transaction": "TRANSACTION.SUCCESS", "refund": "REFUND.SUCCESS"}[kind]
    iv = secrets.token_hex(6)
    blob = AESGCM(channel.api_key).encrypt(iv.encode(), _json_bytes(detail), kind.encode())
    body = _json_bytes(
        {
            "id": secrets.token_hex(16),
            "create_time": _now(),
            "event_type": event,
            "resource_type": "encrypt-resource",
            "summary": "local fixture",
            "resource": {
                "original_type": kind,
                "algorithm": "AEAD_AES_256_GCM",
                "associated_data": kind,
                "nonce": iv,
                "ciphertext": base64.b64encode(blob).decode("ascii"),
            },
        }
    )
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(16)
    message = b"\n".join([timestamp.encode(), nonce.encode(), body, b""])
    signature = channel.private.sign(message, padding.PKCS1v15(), hashes.SHA256())
    return {
        "Content-Type": "application/json",
        "Wechatpay-Timestamp": timestamp,
        "Wechatpay-Nonce": nonce,
        "Wechatpay-Serial": channel.serial,
        SIGNATURE: base64.b64encode(signature).decode("ascii"),
    }, body


def _reject_then_deliver(run, kind, detail, before_accept):
    """A genuinely signed wrong amount and a tampered signature must both fail."""
    endpoint = {"transaction": "onPayment", "refund": "onRefund"}[kind]
    field = "total" if kind == "transaction" else "refund"
    amount = detail["amount"]
    wrong = dict(detail, amount={**amount, field: amount[field] - 1})
    headers, body = signed_event(run.channel, kind, wrong)
    run.call(endpoint, None, raw=body, headers=headers, expect=400)

    headers, body = signed_event(run.channel, kind, detail)
    corrupt = bytearray(base64.b64decode(headers[SIGNATURE]))
    corrupt[0] ^= 1
    damaged = {**headers, SIGNATURE: base64.b64encode(corrupt).decode("ascii")}
    run.call(endpoint, None, raw=body, headers=damaged, expect=400)
    before_accept()
    for _ in range(2):
        run.call(endpoint, None, raw=body, headers=headers, expect=204)


def _stock(run):
    return next(p for p in run.call("products", None) if p["id"] == SKU)


def _purchase(run, item, quantity):
    customer = run.call("customer", BUYER)
    order = run.call(
        "placeOrder",
        BUYER,
        body={
            "customerVersion": customer["version"],
            "items": [{"skuId": SKU, "quantity": quantity, "expectedPriceFen": item["priceFen"]}],
        },
    )
    assert order["status"] == "UNPAID"
    assert order["totalFen"] >= item["priceFen"] * quantity
    return order


def _payment(run, order):
    call = run.call
    target = {"id": order["id"]}
    shipment = EXAMPLES["ship"]
    key = {RETRY: secrets.token_hex(12)}
    attempt = call("preparePay", BUYER, args=target, headers=key)
    assert attempt["signType"] == "MOCK"
    replay = call("preparePay", BUYER, args=target, headers=key)
    assert attempt == replay

    def assert_unpaid():
        state = call("paymentState", BUYER, args=target)
        assert state["status"] == "UNPAID" and state["paidFen"] == 0
        call("ship", ADMIN, args=target, body=shipment, expect=409)
        assert call("staffPayment", DISPATCH, args=target) == state
        call("ship", DISPATCH, args=target, body=shipment, expect=409)

    transaction = {
        "appid": run.channel.app_id,
        "mchid": run.channel.merchant_id,
        "out_trade_no": order["id"],
        "transaction_id": secrets.token_hex(15),
        "trade_state": "SUCCESS",
        "trade_type": "JSAPI",
        "amount": {"total": order["totalFen"], "currency": "CNY"},
    }
    _reject_then_deliver(run, "transaction", transaction, assert_unpaid)
    state = call("paymentState", BUYER, args=target)
    assert state["status"] == "TO_SHIP" and state["paidFen"] == order["totalFen"]
    staff = call("staffPayment", ADMIN, args=target)
    assert staff == state and staff.get("paidAt")
    assert call("staffPayment", DISPATCH, args=target) == staff
    call("cancelOrder", BUYER, args=target, expect=409)
    call("followup", ADMIN, args=target, body=EXAMPLES["followup"])
    assert call("printCopy", ADMIN, args=target)["id"] == order["id"]
    invoice = call("invoice", BUYER, args=target, body=EXAMPLES["invoice"])
    call(
        "issueInvoice",
        ADMIN,
        args={"id": invoice["id"]},
        body={"number": secrets.token_hex(10), "issuedAt": _now()},
    )
    call("ship", "sales", args=target, body=shipment, expect=403)
    sent = call("ship", DISPATCH, args=target, body=shipment)
    assert sent["status"] == "SHIPPED"
    assert call("ship", DISPATCH, args=target, body=shipment) == sent
    assert call("ship", ADMIN, args=target, body=shipment) == sent
    call("ship", DISPATCH, args=target, body=dict(shipment, trackingNo="MOCK-OTHER"), expect=409)
    correction = EXAMPLES["correctShipment"]
    call("correctShipment", DISPATCH, args=target, body=correction, expect=403)
    call("correctShipment", ADMIN, args=target, body=correction)
    call("correctShipment", ADMIN, args=target, body=correction, expect=409)
    parcel = call("miniParcel", BUYER, args=target)
    assert parcel["trackingNo"] == correction["trackingNo"]
    assert call("staffParcel", ADMIN, args=target) == parcel
    assert call("staffParcel", DISPATCH, args=target) == parcel
    assert call("receive", BUYER, args=target)["status"] == "COMPLETED"
    return transaction


def _return(run, item, order, transaction):
    call = run.call
    target = {"id": order["id"]}
    lines = _RETURN_LINES
    claim = {"type": "RETURN", "reason": "Unopened bag", "items": lines}
    retry = {RETRY: secrets.token_hex(12)}
    case = call("newCase", BUYER, args=target, body=claim, headers=retry)
    assert case["status"] == "PENDING" and case["requestedFen"] == item["priceFen"]
    assert call("newCase", BUYER, args=target, body=claim, headers=retry) == case
    scope = {"id": case["id"]}
    assert call("caseDetail", BUYER, args=scope) == case
    assert call("manageCase", ADMIN, args=scope) == case
    assert case in call("cases", ADMIN)
    call("manageCase", "sales", args=scope, expect=403)
    call("requestReturn", ADMIN, args=scope, body=EXAMPLES["requestReturn"])
    sent = call("returnParcel", BUYER, args=scope, body=EXAMPLES["returnParcel"])
    assert sent["status"] == "INSPECT"
    before = _stock(run)["available"]
    inspection = {"version": sent["version"], "restock": lines}
    inspected = call("inspect", ADMIN, args=scope, body=inspection)
    call("inspect", ADMIN, args=scope, body=inspection, expect=409)
    assert _stock(run)["available"] == before + 1
    request = {"version": inspected["version"], "proof": "unverified", "freightFen": 0}
    call("refund", ADMIN, args=scope, body=request, expect=403)
    request["proof"] = run.proof("STEP_UP", STEP_UP_MOBILE, ADMIN)
    retry = {RETRY: secrets.token_hex(12)}
    refund = call("refund", ADMIN, args=scope, body=request, headers=retry)
    assert refund["state"] == "REFUNDING"
    assert call("refund", ADMIN, args=scope, body=request, headers=retry) == refund

    def assert_pending():
        result = call("caseDetail", BUYER, args=scope)
        assert result["status"] == "REFUNDING"
        call(
            "closeCase",
            ADMIN,
            args=scope,
            body={"reason": "Too early", "version": result["version"]},
            expect=409,
        )

    notification = {
        "mchid": run.channel.merchant_id,
        "out_trade_no": order["id"],
        "transaction_id": transaction["transaction_id"],
        "out_refund_no": refund["id"],
        "refund_id": secrets.token_hex(15),
        "refund_status": "SUCCESS",
        "amount": {"currency": "CNY", "total": order["totalFen"], "refund": case["requestedFen"]},
    }
    _reject_then_deliver(run, "refund", notification, assert_pending)
    settled = call("caseDetail", BUYER, args=scope)
    assert settled["status"] == "REFUNDED"
    assert settled["version"] == refund["version"] + 1
    assert _stock(run)["available"] == before + 1
    excessive = {**claim, "items": [{"skuId": SKU, "quantity": 3}]}
    call("newCase", BUYER, args=target, body=excessive, expect=409)
    second = call("newCase", BUYER, args=target, body=claim)
    closed = call(
        "closeCase",
        ADMIN,
        args={"id": second["id"]},
        body={
            "reason": "Buyer withdrew request",
            "version": second["version"],
        },
    )
    assert closed["state"] == "CLOSED"
    assert any(m["orderId"] == order["id"] for m in call("buyerMessages", BUYER))


def check(run):
    """Exercise the full customer, staff, print and signed callback paths."""
    item = _stock(run)
    cancelled = _purchase(run, item, 1)
    result = run.call("cancelOrder", BUYER, args={"id": cancelled["id"]})
    assert result["state"] == "CLOSED" and _stock(run)["available"] == item["available"]
    run.call("ship", DISPATCH, args={"id": cancelled["id"]}, body=EXAMPLES["ship"], expect=409)
    order = _purchase(run, item, 3)
    transaction = _payment(run, order)
    assert _stock(run)["available"] == item["available"] - 3
    _return(run, item, order, transaction)
