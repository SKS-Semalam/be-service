-- Normalized 3NF migration:
-- 1) Create order_shippers, order_consignees, order_customs_metadata (1:1 with orders)
-- 2) Backfill existing orders data safely before dropping moved columns
-- 3) Upgrade chat_messages to structured format linked to orders & nullable sessions

-- ---------------------------------------------------------------------------
-- 1. Create normalized 1:1 tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "order_shippers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "name" VARCHAR(120),
    "address" TEXT,
    "phone" VARCHAR(30),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_shippers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "order_consignees" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "name" VARCHAR(120),
    "address" TEXT,
    "phone" VARCHAR(30),
    "postal_code" VARCHAR(20),
    "korean_name" VARCHAR(120),
    "korean_address" TEXT,
    "pccc" VARCHAR(20),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_consignees_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "order_customs_metadata" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_id" UUID NOT NULL,
    "ecommerce_type" CHAR(1),
    "forwarder_code" VARCHAR(40),
    "account_code" VARCHAR(40),
    "product_url" TEXT,
    "overseas_seller_code" VARCHAR(40),
    "overseas_seller_name" VARCHAR(120),
    "purchasing_agent_code" VARCHAR(40),
    "purchasing_agent_name" VARCHAR(120),
    "marketplace_code" VARCHAR(40),
    "marketplace_name" VARCHAR(120),
    "external_order_number" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_customs_metadata_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_shippers_order_id_key" ON "order_shippers"("order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "order_consignees_order_id_key" ON "order_consignees"("order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "order_customs_metadata_order_id_key" ON "order_customs_metadata"("order_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'order_shippers_order_id_fkey') THEN
    ALTER TABLE "order_shippers"
      ADD CONSTRAINT "order_shippers_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'order_consignees_order_id_fkey') THEN
    ALTER TABLE "order_consignees"
      ADD CONSTRAINT "order_consignees_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'order_customs_metadata_order_id_fkey') THEN
    ALTER TABLE "order_customs_metadata"
      ADD CONSTRAINT "order_customs_metadata_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Backfill existing data from orders (zero data loss)
-- ---------------------------------------------------------------------------
INSERT INTO "order_shippers" ("order_id", "name", "address", "phone", "created_at", "updated_at")
SELECT "id", "shipper_name", "shipper_address", "shipper_phone", "created_at", "updated_at"
FROM "orders"
WHERE "shipper_name" IS NOT NULL
   OR "shipper_address" IS NOT NULL
   OR "shipper_phone" IS NOT NULL
ON CONFLICT ("order_id") DO NOTHING;

INSERT INTO "order_consignees" (
  "order_id", "name", "address", "phone", "postal_code", "korean_name", "korean_address", "pccc", "created_at", "updated_at"
)
SELECT
  "id", "consignee_name", "consignee_address", "consignee_phone", "consignee_postal_code",
  "consignee_korean_name", "consignee_korean_address", "pccc", "created_at", "updated_at"
FROM "orders"
WHERE "consignee_name" IS NOT NULL
   OR "consignee_address" IS NOT NULL
   OR "consignee_phone" IS NOT NULL
   OR "consignee_postal_code" IS NOT NULL
   OR "consignee_korean_name" IS NOT NULL
   OR "consignee_korean_address" IS NOT NULL
   OR "pccc" IS NOT NULL
ON CONFLICT ("order_id") DO NOTHING;

INSERT INTO "order_customs_metadata" (
  "order_id", "ecommerce_type", "forwarder_code", "account_code", "product_url",
  "overseas_seller_code", "overseas_seller_name", "purchasing_agent_code", "purchasing_agent_name",
  "marketplace_code", "marketplace_name", "external_order_number", "created_at", "updated_at"
)
SELECT
  "id", "ecommerce_type", "forwarder_code", "account_code", "product_url",
  "overseas_seller_code", "overseas_seller_name", "purchasing_agent_code", "purchasing_agent_name",
  "marketplace_code", "marketplace_name", "external_order_number", "created_at", "updated_at"
FROM "orders"
WHERE "ecommerce_type" IS NOT NULL
   OR "forwarder_code" IS NOT NULL
   OR "account_code" IS NOT NULL
   OR "product_url" IS NOT NULL
   OR "overseas_seller_code" IS NOT NULL
   OR "overseas_seller_name" IS NOT NULL
   OR "purchasing_agent_code" IS NOT NULL
   OR "purchasing_agent_name" IS NOT NULL
   OR "marketplace_code" IS NOT NULL
   OR "marketplace_name" IS NOT NULL
   OR "external_order_number" IS NOT NULL
ON CONFLICT ("order_id") DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Drop moved columns from orders
-- ---------------------------------------------------------------------------
ALTER TABLE "orders"
  DROP COLUMN IF EXISTS "shipper_name",
  DROP COLUMN IF EXISTS "shipper_address",
  DROP COLUMN IF EXISTS "shipper_phone",
  DROP COLUMN IF EXISTS "consignee_name",
  DROP COLUMN IF EXISTS "consignee_address",
  DROP COLUMN IF EXISTS "consignee_phone",
  DROP COLUMN IF EXISTS "consignee_postal_code",
  DROP COLUMN IF EXISTS "consignee_korean_name",
  DROP COLUMN IF EXISTS "consignee_korean_address",
  DROP COLUMN IF EXISTS "pccc",
  DROP COLUMN IF EXISTS "ecommerce_type",
  DROP COLUMN IF EXISTS "forwarder_code",
  DROP COLUMN IF EXISTS "account_code",
  DROP COLUMN IF EXISTS "product_url",
  DROP COLUMN IF EXISTS "overseas_seller_code",
  DROP COLUMN IF EXISTS "overseas_seller_name",
  DROP COLUMN IF EXISTS "purchasing_agent_code",
  DROP COLUMN IF EXISTS "purchasing_agent_name",
  DROP COLUMN IF EXISTS "marketplace_code",
  DROP COLUMN IF EXISTS "marketplace_name",
  DROP COLUMN IF EXISTS "external_order_number";

-- ---------------------------------------------------------------------------
-- 4. Upgrade chat_messages for structured messages linked to orders & nullable sessions
-- ---------------------------------------------------------------------------
ALTER TABLE "chat_messages" ALTER COLUMN "session_id" DROP NOT NULL;

ALTER TABLE "chat_messages"
  ADD COLUMN IF NOT EXISTS "order_id" UUID,
  ADD COLUMN IF NOT EXISTS "sender_role" VARCHAR(12) NOT NULL DEFAULT 'customer',
  ADD COLUMN IF NOT EXISTS "message_type" VARCHAR(16) NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS "sent_at" TIMESTAMPTZ(6);

-- Backfill sender_role for existing outgoing messages
UPDATE "chat_messages"
SET "sender_role" = 'bot'
WHERE "direction" = 'out' AND "sender_role" = 'customer';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'chat_messages' AND constraint_name = 'chat_messages_session_id_fkey'
  ) THEN
    ALTER TABLE "chat_messages" DROP CONSTRAINT "chat_messages_session_id_fkey";
  END IF;

  ALTER TABLE "chat_messages"
    ADD CONSTRAINT "chat_messages_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_name = 'chat_messages' AND constraint_name = 'chat_messages_order_id_fkey'
  ) THEN
    ALTER TABLE "chat_messages"
      ADD CONSTRAINT "chat_messages_order_id_fkey"
      FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "chat_messages" DROP CONSTRAINT IF EXISTS "chat_messages_sender_role_chk";
ALTER TABLE "chat_messages"
  ADD CONSTRAINT "chat_messages_sender_role_chk"
  CHECK ("sender_role" IN ('customer', 'bot', 'admin'));

ALTER TABLE "chat_messages" DROP CONSTRAINT IF EXISTS "chat_messages_message_type_chk";
ALTER TABLE "chat_messages"
  ADD CONSTRAINT "chat_messages_message_type_chk"
  CHECK ("message_type" IN ('text', 'image', 'document', 'other'));

CREATE INDEX IF NOT EXISTS "idx_chat_messages_order_sent"
  ON "chat_messages"("order_id", "sent_at" ASC, "created_at" ASC);
