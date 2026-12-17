-- Forward-only migration: Expand orders & items for FastAPI AI/ML ingestion and Korea Customs export
-- Safe for existing rows: all new columns are nullable or have safe defaults.

ALTER TABLE orders ALTER COLUMN session_id DROP NOT NULL;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS external_session_id      varchar(120),
  ADD COLUMN IF NOT EXISTS idempotency_key          varchar(128),
  ADD COLUMN IF NOT EXISTS package_ref              varchar(50),
  ADD COLUMN IF NOT EXISTS hawb                     varchar(64),
  ADD COLUMN IF NOT EXISTS gross_weight_kg          decimal(10, 2),
  ADD COLUMN IF NOT EXISTS currency                 char(3) NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS item_summary             text,
  ADD COLUMN IF NOT EXISTS shipper_name             varchar(120),
  ADD COLUMN IF NOT EXISTS shipper_address          text,
  ADD COLUMN IF NOT EXISTS shipper_phone            varchar(30),
  ADD COLUMN IF NOT EXISTS consignee_name           varchar(120),
  ADD COLUMN IF NOT EXISTS consignee_address        text,
  ADD COLUMN IF NOT EXISTS consignee_phone          varchar(30),
  ADD COLUMN IF NOT EXISTS consignee_postal_code    varchar(20),
  ADD COLUMN IF NOT EXISTS consignee_korean_name    varchar(120),
  ADD COLUMN IF NOT EXISTS consignee_korean_address text,
  ADD COLUMN IF NOT EXISTS pccc                     varchar(20),
  ADD COLUMN IF NOT EXISTS ecommerce_type           char(1),
  ADD COLUMN IF NOT EXISTS forwarder_code           varchar(40),
  ADD COLUMN IF NOT EXISTS account_code             varchar(40),
  ADD COLUMN IF NOT EXISTS product_url              text,
  ADD COLUMN IF NOT EXISTS overseas_seller_code     varchar(40),
  ADD COLUMN IF NOT EXISTS overseas_seller_name     varchar(120),
  ADD COLUMN IF NOT EXISTS purchasing_agent_code    varchar(40),
  ADD COLUMN IF NOT EXISTS purchasing_agent_name    varchar(120),
  ADD COLUMN IF NOT EXISTS marketplace_code         varchar(40),
  ADD COLUMN IF NOT EXISTS marketplace_name         varchar(120),
  ADD COLUMN IF NOT EXISTS external_order_number    varchar(64),
  ADD COLUMN IF NOT EXISTS notes                    text;

-- Adjust session foreign key to ON DELETE SET NULL ON UPDATE CASCADE when session_id is nullable
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'orders' AND constraint_name = 'orders_session_id_fkey'
  ) THEN
    ALTER TABLE orders DROP CONSTRAINT orders_session_id_fkey;
    ALTER TABLE orders
      ADD CONSTRAINT orders_session_id_fkey
      FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_key"
  ON "orders"("idempotency_key");
CREATE INDEX IF NOT EXISTS "idx_orders_external_session" ON "orders"("external_session_id");
CREATE INDEX IF NOT EXISTS "idx_orders_hawb" ON "orders"("hawb");
CREATE INDEX IF NOT EXISTS "idx_orders_status_created" ON "orders"("status", "created_at" DESC);

ALTER TABLE items
  ADD COLUMN IF NOT EXISTS item_position  integer,
  ADD COLUMN IF NOT EXISTS brand_info     varchar(120),
  ADD COLUMN IF NOT EXISTS declared_value decimal(12, 2);

ALTER TABLE items
  ALTER COLUMN satuan TYPE varchar(15),
  ALTER COLUMN source TYPE varchar(15);

ALTER TABLE items DROP CONSTRAINT IF EXISTS items_satuan_chk;
ALTER TABLE items
  ADD CONSTRAINT items_satuan_chk
  CHECK (satuan IN ('pcs', 'pack', 'btl', 'kg', 'box', 'pasang', 'set', 'lainnya'));

ALTER TABLE items DROP CONSTRAINT IF EXISTS items_source_chk;
ALTER TABLE items
  ADD CONSTRAINT items_source_chk
  CHECK (source IN ('whatsapp', 'manual', 'ai_api'));

CREATE INDEX IF NOT EXISTS idx_items_order_position ON items (order_id, item_position);
