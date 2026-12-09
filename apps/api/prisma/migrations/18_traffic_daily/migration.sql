-- Aggregate request counters for the traffic dashboard. No prompts, no IPs.
CREATE TABLE IF NOT EXISTS "traffic_daily" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "total_ms" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "traffic_daily_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "traffic_daily_day_surface_name_key" ON "traffic_daily"("day", "surface", "name");
CREATE INDEX IF NOT EXISTS "traffic_daily_day_surface_idx" ON "traffic_daily"("day", "surface");
