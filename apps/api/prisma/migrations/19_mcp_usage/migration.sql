-- Per-key MCP metering and a daily quota on the license.
ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "daily_quota" INTEGER NOT NULL DEFAULT 10000;

CREATE TABLE IF NOT EXISTS "mcp_usage_daily" (
    "id" TEXT NOT NULL,
    "license_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mcp_usage_daily_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "mcp_usage_daily_license_id_day_tool_key" ON "mcp_usage_daily"("license_id", "day", "tool");
CREATE INDEX IF NOT EXISTS "mcp_usage_daily_license_id_day_idx" ON "mcp_usage_daily"("license_id", "day");

DO $$
BEGIN
  ALTER TABLE "mcp_usage_daily" ADD CONSTRAINT "mcp_usage_daily_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "licenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
