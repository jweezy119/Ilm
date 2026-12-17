-- Monthly MCP quotas and the self-serve free developer flag.
--
-- `daily_quota` stays as the per-day safety cap; `monthly_quota` is the
-- merchant-visible allowance (500 for a free key, 100,000 for the paid API).
-- `is_free` keeps free keys out of the paid-tool bypass in the MCP dispatcher:
-- a free key may use the read-only tools, while `ilm_weigh`/`ilm_research`
-- still require a paid key or an x402 payment.

ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "monthly_quota" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "licenses" ADD COLUMN IF NOT EXISTS "is_free" BOOLEAN NOT NULL DEFAULT false;