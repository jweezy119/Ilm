-- Usage-ledger cumulative latency counters: int4 -> int8 (additive).
--
-- The old int4 column capped at 2,147,483,647 ms. A daily or per-scope roll-up
-- could hit that cap from many calls, so the additive SUM overflowed before the
-- old LEAST/integer cast could clamp it. These counters are cumulative; the
-- storage type and the writes must both grow. Existing values are preserved by
-- USING latency_ms_sum::bigint. The per-request producers still bound a single
-- value; this migration removes the ceiling from the running total.
--
-- Also remove the old cast-to-integer in the Jev upsert path; the column and
-- the write expression are both bigint now. Laya/Savant writes increment the
-- bigint column directly.

ALTER TABLE "jev_daily_feature_usage"
  ALTER COLUMN "latency_ms_sum" TYPE bigint USING "latency_ms_sum"::bigint;

ALTER TABLE "laya_daily_usage"
  ALTER COLUMN "latency_ms_sum" TYPE bigint USING "latency_ms_sum"::bigint;

ALTER TABLE "savant_daily_usage"
  ALTER COLUMN "latency_ms_sum" TYPE bigint USING "latency_ms_sum"::bigint;

ALTER TABLE "savant_daily_by_scope"
  ALTER COLUMN "latency_ms_sum" TYPE bigint USING "latency_ms_sum"::bigint;