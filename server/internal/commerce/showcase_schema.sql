CREATE TABLE dataset (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), batch TEXT NOT NULL,
 revision INTEGER NOT NULL, sealed_state BLOB NOT NULL
);
CREATE TABLE product_images (
 artwork_key TEXT PRIMARY KEY, sha256 TEXT NOT NULL, png BLOB NOT NULL
);
CREATE TABLE products (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL, category TEXT NOT NULL,
 process TEXT NOT NULL, roast TEXT NOT NULL, flavor TEXT NOT NULL,
 weight_grams INTEGER NOT NULL, price_fen INTEGER NOT NULL,
 available INTEGER NOT NULL CHECK(available>=0), visible INTEGER NOT NULL, artwork_key TEXT NOT NULL
);
CREATE TABLE customers (
 id TEXT PRIMARY KEY, sales_id TEXT NOT NULL, version INTEGER NOT NULL
);
CREATE TABLE orders (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id),
 sales_id TEXT NOT NULL, status TEXT NOT NULL, total_fen INTEGER NOT NULL, freight_fen INTEGER NOT NULL,
 created_at TEXT NOT NULL, paid_at TEXT, shipped_at TEXT
);
CREATE TABLE order_items (
 order_id TEXT REFERENCES orders(id), line_no INTEGER NOT NULL,
 sku_id TEXT NOT NULL, quantity INTEGER NOT NULL, price_fen INTEGER NOT NULL,
 PRIMARY KEY(order_id,line_no)
);
CREATE TABLE inbox (
 recipient_id TEXT NOT NULL, message_id TEXT NOT NULL, order_id TEXT NOT NULL,
 is_read INTEGER NOT NULL, PRIMARY KEY(recipient_id,message_id)
);
CREATE INDEX order_sales ON orders(sales_id,created_at);
