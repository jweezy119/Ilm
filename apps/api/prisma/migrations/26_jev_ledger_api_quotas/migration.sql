-- Shared Jev spend ledger and per-API-key daily caps.
--
-- ai_spend_ledger is one row per UTC day/currency. The reserve statement is a
-- conditional upsert, so concurrent instances cannot both reserve past the cap.
-- api_quota_daily is the per-key counter used by expensive API routes; a cap of
-- 0 on licenses.api_daily_quota means unlimited and no counter is required.

CREATE TABLE "ai_spend_ledger" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "day" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "spent_cents" INTEGER NOT NULL DEFAULT 0,
  "limit_cents" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ai_spend_ledger_day_currency_key" UNIQUE ("day", "currency")
);

CREATE TABLE "api_quota_daily" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "license_id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "used" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "api_quota_daily_license_day_key" UNIQUE ("license_id", "day")
);

CREATE INDEX "api_quota_daily_license_day_idx" ON "api_quota_daily"("license_id", "day");

ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "api_daily_quota" INTEGER NOT NULL DEFAULT 0;
