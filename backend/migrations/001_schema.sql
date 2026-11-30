CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES accounts,
  expires_at timestamptz NOT NULL
);
CREATE TABLE products (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  genre text NOT NULL,
  platform text NOT NULL,
  region text NOT NULL,
  description text NOT NULL,
  art text NOT NULL,
  list_cents integer NOT NULL CHECK (list_cents > 0)
);
CREATE INDEX products_title_trgm ON products USING gin (lower(title) gin_trgm_ops);
CREATE TABLE sellers (id integer PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE offers (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products,
  seller_id integer NOT NULL REFERENCES sellers,
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 1 AND 1000000),
  UNIQUE(product_id,seller_id)
);
CREATE TABLE orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES accounts,
  request_id uuid NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('paid','declined','stock','price')),
  created_at timestamptz NOT NULL DEFAULT now(),
  total_cents integer NOT NULL DEFAULT 0,
  UNIQUE(user_id,request_id)
);
CREATE INDEX orders_owner ON orders(user_id,id DESC);
CREATE TABLE inventory (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  offer_id integer NOT NULL REFERENCES offers,
  code text NOT NULL UNIQUE
);
CREATE INDEX inventory_offer ON inventory(offer_id,id);
CREATE TABLE order_items (
  key_id bigint PRIMARY KEY REFERENCES inventory,
  order_id bigint NOT NULL REFERENCES orders,
  unit_cents integer NOT NULL CHECK (unit_cents > 0),
  title text NOT NULL,
  seller text NOT NULL
);
CREATE INDEX order_items_order ON order_items(order_id);
CREATE TABLE campaigns (
  id integer PRIMARY KEY,
  product_id integer NOT NULL REFERENCES products,
  kicker text NOT NULL, headline text NOT NULL, body text NOT NULL, cta text NOT NULL
);
CREATE TABLE staff_picks (
  position integer PRIMARY KEY, product_id integer NOT NULL UNIQUE REFERENCES products
);
CREATE VIEW offer_stock AS
SELECT o.*, s.name AS seller, (SELECT count(*) FROM inventory k
  WHERE k.offer_id=o.id AND NOT EXISTS (SELECT FROM order_items i WHERE i.key_id=k.id))::int AS stock
FROM offers o JOIN sellers s ON s.id=o.seller_id;
CREATE VIEW product_cards AS
SELECT p.*, COALESCE(min(o.price_cents) FILTER (WHERE o.stock>0),min(o.price_cents)) AS cents,
       COALESCE(sum(o.stock),0)::int AS stock
FROM products p JOIN offer_stock o ON o.product_id=p.id GROUP BY p.id;
