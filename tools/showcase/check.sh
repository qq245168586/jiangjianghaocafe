#!/usr/bin/env bash
# Inspect one read-only snapshot. Only aggregate counts and amounts leave the host.
set -euo pipefail
[[ "${CAFE_TEST_HOST:-cafe}" =~ ^[[:alnum:]_][[:alnum:]_.-]*$ ]]
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes "${CAFE_TEST_HOST:-cafe}" 'bash -s' <<'REMOTE'
set -euo pipefail
exec python3 -IB - <<'PY'
from contextlib import closing
from hashlib import sha256
from http.client import HTTPConnection
import sqlite3

database = "file:/var/lib/cafe-test/showcase-v1.sqlite3?mode=ro"
batch = "coffee-showcase-v1"
artwork = ("sun", "gold", "mist", "pine", "kenya", "huila", "mandheling", "harbor")
statuses = ("UNPAID", "TO_SHIP", "SHIPPED", "COMPLETED", "CLOSED")
# Minimums include the original history and the showcase, without optional scenarios.
minimum = {"dataset": 1, "product_images": len(artwork), "products": 8,
           "customers": 7, "orders": 17, "order_items": 17, "inbox": 17}

def require(ok, check):
    if not ok:
        raise SystemExit("FAIL " + check)

def inspect(db):
    db.execute("PRAGMA query_only=ON")
    db.execute("BEGIN")
    tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    require(set(minimum) <= tables, "required tables")
    counts = {}
    for table, floor in minimum.items():
        counts[table] = db.execute("SELECT COUNT(*) FROM " + table).fetchone()[0]
        require(counts[table] >= floor, "row count " + table)
    require(counts["dataset"] == 1 and db.execute("""
        SELECT 1 FROM dataset WHERE singleton=1 AND batch=? AND revision>=1
        AND length(sealed_state)>0""", (batch,)).fetchone(), "dataset batch")
    require(db.execute("PRAGMA foreign_key_check").fetchone() is None, "foreign keys")
    require(db.execute("""
        SELECT 1 FROM order_items WHERE order_id IS NULL OR quantity<=0 OR price_fen<=0
        LIMIT 1""").fetchone() is None, "line values")
    # Verify every order independently. Opposite errors cannot cancel in a status sum.
    invalid = db.execute("""
        WITH goods AS (
            SELECT order_id, SUM(quantity*price_fen) AS subtotal
            FROM order_items GROUP BY order_id
        )
        SELECT 1 FROM orders o LEFT JOIN goods g ON g.order_id=o.id
        WHERE g.subtotal IS NULL OR o.freight_fen IS NULL OR o.freight_fen<0
           OR o.total_fen<>g.subtotal+o.freight_fen
           OR (o.status='UNPAID' AND o.paid_at IS NOT NULL)
           OR (o.status IN ('TO_SHIP','SHIPPED','COMPLETED') AND o.paid_at IS NULL)
           OR (o.status IN ('SHIPPED','COMPLETED'))<>(o.shipped_at IS NOT NULL)
        LIMIT 1""").fetchone()
    require(invalid is None, "order totals or payment and shipping state")
    summary = {s: (n, amount) for s, n, amount in db.execute("""
        SELECT status, COUNT(*), SUM(total_fen) FROM orders GROUP BY status""")}
    require(set(summary) <= set(statuses), "order status")
    print("PASS batch", batch)
    for table, count in counts.items():
        print(table, "rows", count)
    for status in statuses:
        n, amount = summary.get(status, (0, 0))
        print(status, "orders", n, "total_fen", amount)
    images = {}
    for key in artwork:
        row = db.execute("SELECT sha256, png FROM product_images WHERE artwork_key=?", (key,)).fetchone()
        require(row and row[1].startswith(b"\x89PNG\r\n\x1a\n") and
                sha256(row[1]).hexdigest() == row[0], "database PNG " + key)
        images[key] = (row[0], len(row[1]))
    return images

try:
    # Release the SQLite read lock before making any loopback requests.
    with closing(sqlite3.connect(database, uri=True, timeout=5)) as db:
        images = inspect(db)
    for key, (digest, size) in images.items():
        with closing(HTTPConnection("127.0.0.1", 8000, timeout=5)) as client:
            client.request("GET", "/media/products/" + key + ".png")
            with client.getresponse() as response:
                require(response.status == 200 and response.getheader("Content-Type") == "image/png"
                        and sha256(response.read(size + 1)).hexdigest() == digest, "served PNG " + key)
    print("PASS database and served PNG SHA-256", len(images))
except Exception:
    raise SystemExit("FAIL database or loopback image check") from None
PY
REMOTE
