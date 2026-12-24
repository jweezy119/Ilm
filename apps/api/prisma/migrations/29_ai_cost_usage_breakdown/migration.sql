-- AI cost + end-user usage breakdown (additive).
--
-- JevDailyFeatureUsage keeps the per-feature cost roll-up next to the existing
-- ai_spend_ledger. ProductUsageDaily holds aggregate reader counts only; no
-- query text, user IDs, IPs, or key material. LayaDailyUsage and
-- SavantDailyByScope keep Laya and Savant accounting separate from Jev caps.

CREATE TABLE "jev_daily_feature_usage" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_cents" INTEGER NOT NULL DEFAULT 0,
    "latency_ms_sum" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "jev_daily_feature_usage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jev_daily_feature_usage_day_feature_outcome_key" UNIQUE ("day", "feature", "outcome"),
    CONSTRAINT "jev_daily_feature_usage_calls_check" CHECK ("calls" >= 0),
    CONSTRAINT "jev_daily_feature_usage_tokens_check" CHECK (
      "input_tokens" >= 0 AND "output_tokens" >= 0 AND "latency_ms_sum" >= 0
    ),
    CONSTRAINT "jev_daily_feature_usage_cost_check" CHECK ("cost_cents" >= 0)
);

CREATE INDEX "jev_daily_feature_usage_day_feature_idx"
  ON "jev_daily_feature_usage"("day", "feature");

CREATE TABLE "product_usage_daily" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_usage_daily_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_usage_daily_day_surface_category_key_key" UNIQUE ("day", "surface", "category", "key"),
    CONSTRAINT "product_usage_daily_count_check" CHECK ("count" >= 0)
);

CREATE INDEX "product_usage_daily_day_surface_idx"
  ON "product_usage_daily"("day", "surface");

CREATE TABLE "laya_daily_usage" (
    "day" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "success" INTEGER NOT NULL DEFAULT 0,
    "error" INTEGER NOT NULL DEFAULT 0,
    "cache_hit" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" NUMERIC(14, 8) NOT NULL DEFAULT 0,
    "latency_ms_sum" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "laya_daily_usage_pkey" PRIMARY KEY ("day"),
    CONSTRAINT "laya_daily_usage_calls_check" CHECK (
      "calls" >= 0 AND "success" >= 0 AND "error" >= 0 AND "cache_hit" >= 0
    ),
    CONSTRAINT "laya_daily_usage_cost_check" CHECK ("cost_usd" >= 0),
    CONSTRAINT "laya_daily_usage_latency_check" CHECK ("latency_ms_sum" >= 0)
);

CREATE TABLE "savant_daily_by_scope" (
    "day" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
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
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "savant_daily_by_scope_calls_check" CHECK (
      "savant_calls" >= 0 AND "derived_calls" >= 0 AND "cached_calls" >= 0
    ),
    CONSTRAINT "savant_daily_by_scope_tokens_check" CHECK (
      "input_tokens" >= 0 AND "cached_input_tokens" >= 0 AND "output_tokens" >= 0
    ),
    CONSTRAINT "savant_daily_by_scope_findings_check" CHECK ("findings_count" >= 0),
    CONSTRAINT "savant_daily_by_scope_cost_check" CHECK ("cost_usd" >= 0),
    CONSTRAINT "savant_daily_by_scope_latency_check" CHECK ("latency_ms_sum" >= 0)
);

CREATE UNIQUE INDEX "savant_daily_by_scope_day_scope_key"
  ON "savant_daily_by_scope"("day", "scope");

CREATE INDEX "savant_daily_by_scope_day_idx"
  ON "savant_daily_by_scope"("day");