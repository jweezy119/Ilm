-- Durable metering for the long-context (Savant) reads.
--
-- Counters live in the database, not in process memory: an API restart must not
-- hand a reader a fresh monthly allowance, and a flight of API instances must
-- share one count. One row per (subject, period), where period is YYYY-MM for a
-- monthly allowance or 'lifetime' for the Researcher pool.
--
-- subject_key is a license id, a HMAC of the device cookie, or an IP hash --
-- never an email address or a raw IP.
CREATE TABLE "savant_usage" (
    "id" TEXT NOT NULL,
    "subject_key" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "used" INTEGER NOT NULL DEFAULT 0,
    "bonus" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "savant_usage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "savant_usage_subject_key_period_key" ON "savant_usage"("subject_key", "period");
CREATE INDEX "savant_usage_period_idx" ON "savant_usage"("period");
