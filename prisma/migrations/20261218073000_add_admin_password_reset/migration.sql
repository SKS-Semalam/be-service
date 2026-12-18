-- Forward-only migration: Admin password reset via WhatsApp OTP & JWT revocation
-- Safe for existing rows: all new columns are nullable or have safe defaults.
--
-- Forward-only rollback plan (apply only after code stops referencing these columns/table):
--   DROP INDEX IF EXISTS "idx_password_reset_tokens_expires";
--   DROP INDEX IF EXISTS "idx_password_reset_tokens_admin_created";
--   DROP TABLE IF EXISTS "password_reset_tokens";
--   ALTER TABLE "admin_users"
--     DROP COLUMN IF EXISTS "password_changed_at",
--     DROP COLUMN IF EXISTS "token_version",
--     DROP COLUMN IF EXISTS "phone_number";

ALTER TABLE "admin_users"
  ADD COLUMN IF NOT EXISTS "phone_number"        VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "token_version"       INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMPTZ(6);

CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
  "id"            UUID NOT NULL DEFAULT gen_random_uuid(),
  "admin_user_id" UUID NOT NULL,
  "token_hash"    VARCHAR(64) NOT NULL,
  "attempts"      INTEGER NOT NULL DEFAULT 0,
  "max_attempts"  INTEGER NOT NULL DEFAULT 5,
  "expires_at"    TIMESTAMPTZ(6) NOT NULL,
  "used_at"       TIMESTAMPTZ(6),
  "requested_ip"  VARCHAR(64),
  "created_at"    TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "password_reset_tokens_admin_user_id_fkey"
    FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_admin_created"
  ON "password_reset_tokens"("admin_user_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_expires"
  ON "password_reset_tokens"("expires_at");
