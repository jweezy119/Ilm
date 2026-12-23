-- Durable Savant deep-read usage and spend.
--
-- The monthly allowance lives in savant_usage (migration 21). This ledger is
-- the cost/usage side of the same reads: one event per deep-read attempt (including
-- derived fallbacks and cache hits) plus a daily roll-up shared by every API
-- instance. It is deliberately separate from ai_spend_ledger so the Jev cap and
-- the Savant cap cannot be conflated or reserve against each other.

CREATE TABLE "savant_usage_events" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'savant',
    "scope" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "cached" BOOLEAN NOT NULL DEFAULT false,
    "fallback_reason" TEXT,
    "estimated_cost_usd" NUMERIC(14, 8) NOT NULL DEFAULT 0,
    "passages_read" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER NOT NULL DEFAULT 0,
    "findings_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "savant_usage_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "savant_usage_events_provider_check" CHECK ("provider" IN ('jev', 'savant', 'laya')),
    CONSTRAINT "savant_usage_events_source_check" CHECK ("source" IN ('savant', 'derived')),
    CONSTRAINT "savant_usage_events_cost_check" CHECK ("estimated_cost_usd" >= 0),
    CONSTRAINT "savant_usage_events_passages_check" CHECK ("passages_read" >= 0),
    CONSTRAINT "savant_usage_events_input_tokens_check" CHECK ("input_tokens" >= 0),
    CONSTRAINT "savant_usage_events_cached_input_tokens_check" CHECK ("cached_input_tokens" >= 0),
    CONSTRAINT "savant_usage_events_output_tokens_check" CHECK ("output_tokens" >= 0),
    CONSTRAINT "savant_usage_events_latency_check" CHECK ("latency_ms" >= 0),
    CONSTRAINT "savant_usage_events_findings_check" CHECK ("findings_count" >= 0)
);

CREATE INDEX "savant_usage_events_day_idx" ON "savant_usage_events"("day");
CREATE INDEX "savant_usage_events_day_scope_idx" ON "savant_usage_events"("day", "scope");
CREATE INDEX "savant_usage_events_created_at_idx" ON "savant_usage_events"("created_at" DESC);

CREATE TABLE "savant_daily_usage" (
    "day" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'savant',
    "calls" INTEGER NOT NULL DEFAULT 0,
    "savant_calls" INTEGER NOT NULL DEFAULT 0,
    "derived_calls" INTEGER NOT NULL DEFAULT 0,
    "cached_calls" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "passages_read" INTEGER NOT NULL DEFAULT 0,
    "findings_count" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" NUMERIC(14, 8) NOT NULL DEFAULT 0,
    "latency_ms_sum" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "savant_daily_usage_pkey" PRIMARY KEY ("day"),
    CONSTRAINT "savant_daily_usage_provider_check" CHECK ("provider" IN ('jev', 'savant', 'laya')),
    CONSTRAINT "savant_daily_usage_cost_check" CHECK ("cost_usd" >= 0),
    CONSTRAINT "savant_daily_usage_calls_check" CHECK (
      "calls" >= 0 AND "savant_calls" >= 0 AND "derived_calls" >= 0 AND "cached_calls" >= 0
    ),
    CONSTRAINT "savant_daily_usage_tokens_check" CHECK (
      "input_tokens" >= 0 AND "cached_input_tokens" >= 0 AND "output_tokens" >= 0
    ),
    CONSTRAINT "savant_daily_usage_findings_check" CHECK ("findings_count" >= 0),
    CONSTRAINT "savant_daily_usage_latency_check" CHECK ("latency_ms_sum" >= 0)
);

CREATE INDEX "savant_daily_usage_provider_idx" ON "savant_daily_usage"("provider");