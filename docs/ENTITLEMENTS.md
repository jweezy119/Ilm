# Ilm entitlements & monetization spec

This is the operating spec for what each license can do, how keys are issued,
and how quotas are enforced. It is intentionally concrete: the pricing page,
the API, and the admin console should not drift apart.

## Principles

- The reading room is free: all 62,154 passages across 11 texts in 6 traditions, search,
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
| Free Reader | $0 | anonymous 600 req/min | shared IP | 10 read-only tools + web | No key; all 11 corpora |
| Free Developer | $0 | 500 read-only + 3 Savant/month | 600/min | 10 read-only tools + 3 deep-reads | Self-serve key; `ilm_weigh`/research overage via x402 |
| Ilm Scholar | $9/mo or $60/yr | 1,000 read-only + 30 Savant/month (100/day) | 600/min | web workspace, sync, JSON backup, BibTeX/PDF, Reading Lenses, Saved Journeys | License key activates Library/Collections/Journeys; no Developer API quota |
| Developer API | $29/mo | 100,000 read-only + 50 Savant/month | 1,200/min | all 12 tools incl. `ilm_weigh`/`ilm_research` | API-only; no Scholar bundle. Key issued after Square payment; monthly caps |
| Class Pass | $149/quarter, recurring | 1,000 read-only + 30 Savant/month per reader key (100/day) | 600/min | read-only + reader workflow | Up to 30 seats/quarter; renews quarterly; self-serve code or mailto inquiry, no SSO/LMS |
| Institutional / Commercial | quote | 2,400+/min or custom | custom | custom journeys, institutional API, AGPL commercial license | Contact; procurement/legal as needed |

`0` in a quota column means unlimited. Daily and monthly caps both apply; the
stricter one gates the request.

## Enforcement

- Every licensed MCP request resolves the key, then checks the daily read-only
  quota and the UTC-month read-only quota before executing read-only tool
  calls. `ilm_research` is metered separately against the key's Savant/
  deep-read allowance; the count is incremented with a conditional update so
  concurrent calls cannot both take the last slot. A JSON-RPC batch costs one
  quota unit per tool call in the correct bucket, not per HTTP request.
- Over-quota returns HTTP 429 with `QUOTA_EXCEEDED` (daily read-only) or
  `MONTHLY_QUOTA_EXCEEDED` (monthly read-only), or
  `SAVANT_QUOTA_EXHAUSTED` (model-backed). The JSON-RPC error data includes the
  quota and a hint to upgrade or use x402 pay-per-call.
- `ilm_weigh` is a read-only tool for keyed callers; anonymous callers pay per
  call via x402. `ilm_research` is Savant-metered: a keyed caller with remaining
  allowance executes free; an exhausted allowance can use x402 pay-per-call
  (with a hard per-key monthly cap) or returns the structured quota error when
  x402 is not configured. A free key cannot use paid tools just by presenting
  a key.
- Usage is recorded per key per tool per UTC day in `mcp_usage_daily`; the
  monthly total is the sum of that month's rows. Savant use is recorded in
  `savant_usage` and includes web deep reads. Counters are soft (a restart or
  brief database blip can undercount by a few calls) but never lock a paying
  caller out on a database error.
- `requestsUsed` remains a throttled lifetime counter for dashboards and the
  `/api/license/me` display; it is not the quota.

## Key issuance

- **Free developer key:** `POST /api/license/dev-free` (rate-limited per IP,
  5/min). Mints an `ilm_dev_` key with 500 read-only calls/month, 3 Savant
  deep-reads/month, 600/min, `is_free = true`. The raw key is returned once.
  No email, no Square, no account.
- **Paid Developer key:** Square checkout, then `POST /api/license/claim` with
  the subscription id and the Square customer email. The webhook can also apply
  subscription state and set expiry. Mints 100,000 read-only calls/month, 50
  Savant deep-reads/month, 1,200/min, `is_free = false`. If the operator has
  not configured Square, the key is issued manually to the receipt email.
- **Scholar:** same key-claim mechanics with a Scholar license; the web app
  uses it for cross-device Library/Collections/Journeys sync, JSON backup,
  BibTeX/PDF exports, Reading Lenses, Saved Journeys, and 30 Savant deep-reads
  per month. Mints 1,000 read-only calls/month, 100/day, 600/min, and 30
  Savant deep-reads/month. It does not inherit the Developer API quota. A
  separate $9/mo Scholar subscription is the normal path; it does not change
  the Developer API quotas.
- **Class Pass:** instructor purchases; the self-serve claim mints one key for
  the purchaser. An operator or fulfillment flow mints up to 30 reader keys
  (or one class code redeemable by readers) and emails the codes. Each reader
  key carries the same 1,000 read-only/month, 100/day, 600/min, and 30
  Savant/month caps. $149 per quarter, renewing every quarter, up to
  30 seats/quarter. Self-serve checkout/code redemption or a mailto inquiry;
  no SSO, no LMS, no contract.
- **Class Pass batch:** `POST /api/admin/licenses/batch` with the admin token
  mints up to 30 Scholar reader keys in one call (default 100/day, 1,000/month,
  600/min, 90-day expiry). The response returns each raw key once. Keys are not
  linked to the class subscription id, so renewal re-mints them at the next
  quarter rather than extending the old rows.
- **Admin:** `POST /api/admin/licenses` mints any tier with explicit
  `dailyQuota`, `monthlyQuota`, `isFree`, and rate limit. `ADMIN_TOKEN` gates it.

## How keys and access work

There is no password or account. The license key is the credential; activating
it binds that key to a workspace and sets an HttpOnly `ilm_uid` cookie for the
browser.

1. The buyer pays with Square. The subscription is the entitlement record.
2. The buyer opens the claim section and enters the subscription ID from the
   receipt and the email used at checkout. The API checks that the subscription
   is active and the email matches, then mints the raw key once. The raw key is
   shown once and is not stored in plaintext.
3. The buyer chooses **Activate here**. The API verifies the key, merges any
   anonymous local library rows into the license workspace, and sets the
   `ilm_uid` cookie to the license's workspace user ID. Library, Collections,
   and Journeys sync then use that cookie; the key itself is not needed for
   every page view.
4. On a new device, the buyer pastes the key into **Activate & Sync**. The
   claim step is only needed once, to obtain the key. Activating the same key
   on another device binds that device to the same workspace, so saved work
   appears. The key is the login. If it is lost, support can reissue from
   Square or an admin can mint a replacement and revoke the old key; the old
   key remains valid until it expires or is revoked.
5. Read-only MCP tool calls count against the key's daily/monthly caps; Savant
   deep reads count separately. Over-quota returns 429; Savant exhaustion can
   use x402 pay-per-call or an upgrade. The key's tier determines the caps.

## Environment / configuration

Web (Next.js public env):

- `NEXT_PUBLIC_SCHOLAR_URL` — monthly Scholar checkout.
- `NEXT_PUBLIC_SCHOLAR_ANNUAL_URL` — $60/year checkout. If unset, the yearly
  toggle falls back to contact; set it when the annual product exists.
- `NEXT_PUBLIC_API_TIER_URL` — $29/month API checkout.
- `NEXT_PUBLIC_STUDY_PACK_URL` — $9 study pack checkout.
- `NEXT_PUBLIC_CLASS_PASS_URL` — $149/quarter recurring checkout.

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
  `monthlyQuota=500`, `savantQuota=3`, `isFree=true`, and `readOnlyUsage` /
  `savantUsage` increment after MCP calls; confirm the 501st read-only call
  returns `MONTHLY_QUOTA_EXCEEDED` and the 4th Savant call returns
  `SAVANT_QUOTA_EXHAUSTED` with an upgrade/x402 hint; confirm a paid Developer
  key gets 100,000 read-only + 50 Savant/month and bypasses x402 for
  `ilm_weigh`/`ilm_research` within those buckets; confirm a Scholar key has
  `dailyQuota=100`, `monthlyQuota=1000`, `savantQuota=30`, and that
  `/api/admin/licenses/batch` returns 30 distinct keys with the same quotas.