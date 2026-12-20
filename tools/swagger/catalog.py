"""Catalog, delivery and sales. Exercises a new SKU without touching seeded stock."""

import csv
from datetime import date
from io import StringIO
from uuid import uuid4

_CATEGORY = {"name": "Filter tools", "description": "Drip equipment", "attributeNames": ["Material"], "tags": ["Light"]}
_DEMO_SKU = "roast250"
_PRICE_FEN = 7500
_BEAN = {
    "name": "Lot 12",
    "origin": "Yunnan",
    "category": "SOE",
    "roast": "medium",
    "flavor": "cocoa",
    "mainImage": "mock-product",
}
_SPEC = {
    "code": _DEMO_SKU,
    "weightGrams": 250,
    "priceFen": _PRICE_FEN,
    "threshold": 3,
}
_RANGE = {"from": f"{date.today().year - 1}-01-01", "to": f"{date.today().year + 1}-12-31"}

# OpenAPI examples contain no runtime credentials or real customer data.
EXAMPLES = {
    "createCategory": _CATEGORY,
    "updateCategory": dict(_CATEGORY, name="Filters", version=1),
    "createBean": _BEAN,
    "updateBean": dict(_BEAN, name="Lot 12 Honey", version=1),
    "editSku": _SPEC,
    "publish": {"visible": True, "version": 3},
    "adjustStock": {"quantityDelta": 12, "reason": "OPEN", "batch": "lot-12", "version": 1},
    "newExport": dict(_RANGE, kind="SALES"),
    "quote": {
        "customerVersion": 1,
        "storeId": "store-daylight",
        "items": [{"skuId": "huakui", "quantity": 1, "expectedPriceFen": 16800}],
    },
    "updateSettings": {
        "servicePhone": "0571-00001001",
        "returnAddress": "Demo warehouse 1",
        "baseFreightFen": 0,
        "regions": [],
        "version": 1,
    },
}
PARAMS = {
    "updateCategory": {"id": "replace-with-category-id"},
    "deleteCategory": {"id": "replace-with-category-id"},
    "productDetail": {"id": "huakui"},
    "reports": _RANGE,
    "movements": {"id": "huakui"},
    "adjustStock": {"id": "huakui"},
    "editSku": {"id": "replace-with-bean-id", "skuId": _DEMO_SKU},
    "updateBean": {"id": "replace-with-bean-id"},
    "publish": {"id": "replace-with-bean-id"},
    "getExport": {"id": "replace-with-export-id"},
}


def check(run):
    """Drive the entire state graph through the Go server via the documented HTTP routes."""
    assert any(row["id"] == "coffee" for row in run.call("categories", "sales"))
    run.call("categories", "orders", expect=403)
    run.call("createCategory", "sales", body=_CATEGORY, expect=403)
    group = run.call("createCategory", body=_CATEGORY)
    key = {"id": group["id"]}
    assert group["version"] == 1 and group["tags"] == _CATEGORY["tags"]
    run.call("createCategory", body=_CATEGORY, expect=409)
    edited = run.call("updateCategory", args=key, body=EXAMPLES["updateCategory"])
    assert edited["name"] == "Filters" and edited["version"] == 2
    run.call("updateCategory", args=key, body=EXAMPLES["updateCategory"], expect=409)
    assert run.call("deleteCategory", args=key)["id"] == group["id"]
    run.call("deleteCategory", args={"id": "coffee"}, expect=409)
    assert not any(row["id"] == group["id"] for row in run.call("categories"))
    draft = run.call("createBean", body=EXAMPLES["createBean"])
    item = {"id": draft["id"]}
    assert not draft["visible"] and draft["skus"] == []
    assert draft["id"] not in {row["id"] for row in run.call("catalog", "sales")}
    run.call("productDetail", None, args=item, expect=404)
    updated = run.call(
        "updateBean",
        args=item,
        body=dict(EXAMPLES["updateBean"], version=draft["bean"]["version"]),
    )
    assert updated["bean"]["name"] == EXAMPLES["updateBean"]["name"]
    code = f"{_DEMO_SKU}-{uuid4().hex[:12]}"
    sku = run.call("editSku", args=dict(item, skuId=code), body=dict(_SPEC, code=code))
    assert sku["id"] == code and sku["available"] == 0
    saved = next(row for row in run.call("catalog") if row["id"] == draft["id"])
    result = run.call("publish", args=item, body={"version": saved["bean"]["version"], "visible": True})
    assert result["id"] == draft["id"]

    stock = {"id": code}
    headers = {"Idempotency-Key": uuid4().hex}
    movement = run.call("adjustStock", args=stock, headers=headers, body=EXAMPLES["adjustStock"])
    again = run.call("adjustStock", args=stock, headers=headers, body=EXAMPLES["adjustStock"])
    assert movement == again and movement["quantityDelta"] == 12
    revision = EXAMPLES["adjustStock"]["version"] + 1
    assert run.call("movements", args=stock, response_headers={"X-Stock-Version": str(revision)}) == [
        movement
    ]
    detail = run.call("productDetail", None, args=stock)
    assert detail["id"] == draft["id"] and detail["skus"][0]["available"] == 12

    settings = run.call("settings")
    saved_settings = run.call("updateSettings", body=settings)
    assert saved_settings["version"] == settings["version"] + 1
    buyer = run.call("customer", "buyer")
    stores = run.call("addresses", "buyer")
    default = next(row for row in stores if row["address"]["isDefault"])
    quote = run.call(
        "quote",
        "buyer",
        body={
            "customerVersion": buyer["version"],
            "storeId": default["id"],
            "items": [{"skuId": code, "quantity": 2, "expectedPriceFen": sku["priceFen"]}],
        },
    )
    assert quote["goodsFen"] == 2 * _PRICE_FEN
    assert quote["totalFen"] == quote["goodsFen"] + settings["baseFreightFen"]
    assert run.call("productDetail", None, args=stock)["skus"][0]["available"] == 12

    rows = run.call("reports", "sales", args=_RANGE)
    assert len(rows) == 1 and rows[0]["salesId"] == "sales"
    task = run.call("newExport", "sales", body=EXAMPLES["newExport"])
    job = {"id": task["id"]}
    run.call("getExport", "admin", args=job, expect=404)
    link = run.call("getExport", "sales", args=job)
    exported = run.blob("GET", link["url"])
    parsed = list(csv.DictReader(StringIO(exported.decode("utf-8-sig"))))
    assert len(parsed) == 1 and parsed[0]["salesId"] == rows[0]["salesId"]
    assert int(parsed[0]["netFen"]) == rows[0]["netFen"]
