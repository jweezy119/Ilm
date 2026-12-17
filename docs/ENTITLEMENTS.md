# Ilm entitlements & monetization spec

This is the operating spec for what each license can do, how keys are issued,
and how quotas are enforced. It is intentionally concrete: the pricing page,
the API, and the admin console should not drift apart.

## Principles

- The reading room is free: all 47,669 passages across 9 traditions, search,
  comparison, weighing, verification, lexicons, figures, and library features.
- No ads, no accounts required to read, no generated prose presented as
  scripture. Paid features add convenience, scale, machine access, or
  institutional workflow — never access to the primary sources.
- Provenance and citation integrity are the product. A paid tier must not
  weaken them; a free key must not unlock paid research tools without payment.
- Telemetry is aggregate and identifier-free. Events are names and counts.

## Tiers

| Tier | Price | MCP quota | Rate | Tools | Notes |
| --- | --- | --- | --- | --- | --- |
| Free Reader | $0 | anonymous 600 req/min | shared IP | 10 read-only tools + web | No key; all 9 corpora |
| Free Developer | $0 | 500 calls/month | 600/min | 10 read-only tools | Self-serve key; advanced tools require x402 |
| Ilm Scholar | $7/mo or $60/yr | n/a (web sync) | n/a | web workspace, sync, JSON backup, BibTeX/PDF | License key activates Library/Collections/Journeys |
| Developer API | $29/mo | 100,000 calls/month | 1,200/min | all 12 tools incl. `ilm_weigh`/`ilm_research` | Key issued after Square payment; monthly cap |
| Class Pass | $99 one-time | per reader key | 600/min | read-only + reader workflow | Up to 30 readers; self-serve code, no SSO/LMS |
| Institutional / Commercial | quote | 2,400+/min or custom | custom | custom journeys, institutional API, AGPL commercial license | Contact; procurement/legal as needed |

`0` in a quota column means unlimited. Daily and monthly caps both apply; the
stricter one gates the request.

## Enforcement

- Every licensed MCP request resolves the key, then checks the daily quota and
  the UTC-month quota before executing tool calls. A JSON-RPC batch costs one
  quota unit per tool call, not per HTTP request.
- Over-quota returns HTTP 429 with `QUOTA_EXCEEDED` (daily) or
  `MONTHLY_QUOTA_EXCEEDED` (monthly) and a message naming the allowance.
- `ilm_weigh` and `ilm_research` are paid tools. Anonymous agents and free keys
  must pay per call via x402; a paid Developer key bypasses x402. A free key
  cannot use them just by presenting a key.
- Usage is recorded per key per tool per UTC day in `mcp_usage_daily`; the
  monthly total is the sum of that month's rows. Counters are soft (a restart
  or brief database blip can undercount by a few calls) but never lock a paying
  caller out on a database error.
- `requestsUsed` remains a throttled lifetime counter for dashboards and the
  `/api/license/me` display; it is not the quota.

## Key issuance

- **Free developer key:** `POST /api/license/dev-free` (rate-limited per IP,
  5/min). Mints an `ilm_dev_` key with 500/month, 600/min, `is_free = true`.
  The raw key is returned once. No email, no Square, no account.
- **Paid Developer key:** Square checkout, then `POST /api/license/claim` with
  the subscription id and the Square customer email. The webhook can also apply
  subscription state and set expiry. Mints 100,000/month, 1,200/min,
  `is_free = false`. If the operator has not configured Square, the key is
  issued manually to the receipt email.
- **Scholar:** same key-claim mechanics with a Scholar license; the web app
  uses it for cross-device Library/Collections/Journeys sync, JSON backup, and
  BibTeX/PDF exports. Scholar does not by itself grant the Developer API quota.
- **Class Pass:** instructor purchases; an operator or fulfillment flow mints
  up to 30 reader keys (or one class code redeemable by readers) and emails the
  code. No SSO, no LMS, no contract.
- **Admin:** `POST /api/admin/licenses` mints any tier with explicit
  `dailyQuota`, `monthlyQuota`, `isFree`, and rate limit. `ADMIN_TOKEN` gates it.

## Environment / configuration

Web (Next.js public env):

- `NEXT_PUBLIC_SCHOLAR_URL` — monthly Scholar checkout.
- `NEXT_PUBLIC_SCHOLAR_ANNUAL_URL` — $60/year checkout. If unset, the yearly
  toggle falls back to the monthly link; set it when the annual product exists.
- `NEXT_PUBLIC_API_TIER_URL` — $29/month API checkout.
- `NEXT_PUBLIC_STUDY_PACK_URL` — $9 study pack checkout.
- `NEXT_PUBLIC_CLASS_PASS_URL` — $99 Class Pass checkout.

API:

- `SQUARE_ACCESS_TOKEN`, `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_WEBHOOK_URL`,
  `SQUARE_ENVIRONMENT` — enable self-serve claiming and webhook expiry.
- `ADMIN_TOKEN` — admin key issuance/inspection.
- `DATABASE_URL` — Postgres; migration `22_monthly_quota_free` adds
  `licenses.monthly_quota` and `licenses.is_free`.

## Analytics

Web events (closed set, aggregate, no identifiers):
`pricing_view`, `checkout_click_scholar`, `checkout_click_scholar_annual`,
`checkout_click_api`, `checkout_click_pack`, `checkout_click_class`,
`purchase_complete`, `free_key_claimed`, `free_key_activated`,
`license_activated`, plus the existing reading events.

Server events land in the aggregate traffic counters:
`license_free_issued`, `license_paid_issued` (on paid claim), and
`quota_exceeded`. These answer funnel questions without storing keys, emails,
queries, or passage text in the event stream.

## Verification

- `npm run typecheck -w @ilm/api`, `npm run build -w @ilm/web`, and
  `npm test -w @ilm/api` must pass.
- Migration `22_monthly_quota_free` must apply to the deployed database before
  new code reads `monthly_quota`.
- Smoke: issue a free key, call `/api/license/me`, confirm
  `monthlyQuota=500`, `isFree=true`, and `monthlyUsage` increments after MCP
  calls; confirm a 501st call returns `MONTHLY_QUOTA_EXCEEDED`; confirm a paid
  key gets 100,000/month and bypasses x402 for `ilm_weigh`/`ilm_research`.