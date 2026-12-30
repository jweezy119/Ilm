-- Per-route Jev spend/refusals keyed by UTC day and route. The global ledger
-- remains the authority for the total; this table makes route caps/usage
-- survive API restarts and lets /ops hydrate them from SQL.
CREATE TABLE "jev_route_ledger" (
  "id" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "route" TEXT NOT NULL,
  "spent_cents" INTEGER NOT NULL DEFAULT 0,
  "refused" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "jev_route_ledger_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "jev_route_ledger_day_route_key"
  ON "jev_route_ledger"("day", "route");
