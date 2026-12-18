-- Atomic read-only MCP quota reservations.
--
-- One row per license holds the current UTC day/month counters. Consuming a
-- call is a conditional UPDATE whose WHERE includes the remaining budget, so
-- concurrent requests cannot both take the last slot. The row is reset when the
-- UTC day/month changes. Audit rows in mcp_usage_daily are still written by
-- recordMcpUsage for reporting.

CREATE TABLE "mcp_quota" (
  "id" TEXT NOT NULL,
  "license_id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "day_used" INTEGER NOT NULL DEFAULT 0,
  "month_used" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mcp_quota_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mcp_quota_license_id_key" ON "mcp_quota"("license_id");
