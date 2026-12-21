# Abuse / cost controls: deployment notes and verification

This PR implements the abuse/cost assessment items 1–4 and the safe parts of 5–7.

## Deployment status — 2026-12-21

Merged as PR #19 (`4ac7c38`) and deployed:

- `ilm-api` release image deployed successfully. Its `[deploy] release_command`
  runs `npm run db:deploy -w @ilm/api` before traffic; production now has
  `ai_spend_ledger`, `api_quota_daily`, and `licenses.api_daily_quota`, and
  `prisma migrate status` reports 26 migrations up to date.
- `ilm-web` deployed successfully.
- Production smoke: `/health` and `/ready` 200; anonymous `/api/search` and
  `/api/search/intent` on `ilm-api.fly.dev` 403; a freshly minted free API key
  got 200 on `/api/search`, `/api/recommendations`, and `/api/search/intent`
  without an edge header; `/mcp` initialize 200 with `ilm-mcp` 2.2.0;
  `yadailm.org/api/search` and `/api/recommendations` 200; anonymous
  `yadailm.org/api/search/intent` 403.
- The temporary test license used for the keyed smoke test was deleted.
- `/api/texts` remains a public read and is intentionally 200 directly on
  `ilm-api.fly.dev`; only expensive routes are edge-gated. The earlier review
  smoke expecting `/api/texts` 403 should be read as “expensive routes 403.”

Production migration used `DATABASE_URL` through the Fly pgbouncer endpoint
because a direct `w867508pzp7r3pk4.flympg.net` host does not resolve from the
Fly machine and `DIRECT_URL` is not configured. `prisma migrate deploy`
succeeded through pgbouncer; future deploys use the same release command. If
strict direct-connection migrations become a requirement, provision
`DIRECT_URL` and re-run the release command.

The earlier local `SKIP_MIGRATE=1` test instance that returned
`P2022 licenses.api_daily_quota` did not have migration 26 applied; that was
a test-environment artifact, not the deployed API.

### Follow-up deployment — de605ea

PR #20 (`feat(api): export Jev metrics and add migration/keyed API smoke test`)
was merged and deployed to `ilm-api` (web unchanged). The API release command
completed and `/health` returned 200; `/metrics` exposes the Jev counters
(0 before traffic), and anonymous `/api/search` still returns 403
`EDGE_ORIGIN_REQUIRED`. No schema migration was required for this follow-up.

The integration guard now runs as part of `npm run test:integration`: it
applies migration 26 to a real Postgres, boots a pack-mode API, verifies the
three schema objects, proves a keyed `/api/texts` request and an anonymous
expensive-route 403, and checks `/metrics` for the Jev counter series.

## Topology and edge trust

The intended path is:

```
browser -> https://yadailm.org (Cloudflare) -> ilm-web (Next) -> http://ilm-api.internal:4000 (Fly 6PN)
```

`ilm-api` also keeps the public `ilm-api.fly.dev` hostname for operational and MCP
compatibility. Anonymous requests to expensive routes on that public host are
rejected with `403 EDGE_ORIGIN_REQUIRED` unless they arrive through a trusted hop
or present a valid API key. This is deliberate: Cloudflare WAF/rate rules on
`yadailm.org` do not apply to a direct `ilm-api.fly.dev` request.

Important routing detail: the browser and ilm-web server-side calls use
`NEXT_INTERNAL_API_URL=http://ilm-api.internal:4000` (Fly 6PN), so they do not
go through Cloudflare and do not need `X-Ilm-Edge`. The edge secret/Transform
Rule matters for a separately proxied public API hostname (for example
`api.yadailm.org`) or for any client that calls `ilm-api.fly.dev` directly.
`/mcp` remains public by design for MCP v2.2.0 compatibility; API-key requests
to expensive routes are exempt from the edge gate and are limited by their key
quota. If external agents must use a Cloudflare-proxied hostname, put that
hostname behind the same Transform Rule; otherwise keep `/mcp` public and rely
on its existing MCP/auth behavior.

`apps/api/src/lib/edge-trust.ts` decides trust per request:

- trusted host: request hostname ends with `TRUSTED_PROXY_HOST_SUFFIXES`
  (default `.internal`);
- or an edge header matches the canonical `EDGE_AUTH_SECRET`/`X-Ilm-Edge`
  pair using a timing-safe compare. The legacy `EDGE_SECRET`/`x-ilm-edge-secret`
  pair is a cutover fallback used only when `EDGE_AUTH_SECRET` is absent. If
  both secrets are set, the canonical pair wins and the legacy header is
  rejected even when it matches the legacy value. Thus `X-Ilm-Edge` is the
  canonical header and `x-ilm-edge-secret` is the legacy header.
- `CF-Connecting-IP` and the leftmost `X-Forwarded-For` are used only when one of
  those is true. Otherwise the socket address is used and client headers are
  ignored. Spoofed headers on a direct public request do not change the rate
  limit bucket.

With no `EDGE_SECRET`, the API still trusts only the internal host. Public
anonymous expensive traffic therefore fails closed. Do not add `.fly.dev` to the
trusted suffix list.

### Cloudflare / Fly manual steps

1. **Preferred:** keep the browser and web app on `yadailm.org/api`, with Next
   rewriting to `http://ilm-api.internal:4000`. Verify that the rewrite forwards
   the client IP (see “Verify the web path” below). If it does not, add a small
   proxy route or edge header so the API sees the original client; otherwise all
   web readers can share one anonymous IP bucket.
2. **If `ilm-api.fly.dev` must stay public for MCP/agents:** configure a
   Cloudflare Transform Rule on the Cloudflare-proxied API hostname that adds
   `X-Ilm-Edge: <secret>` to requests from Cloudflare. Store the secret in
   Cloudflare’s secret/environment configuration, never in this repository. Set
   the canonical value with:
   `fly secrets set -c apps/api/fly.toml EDGE_AUTH_SECRET='<secret>'`
   (or, only during legacy cutover, `EDGE_SECRET='<secret>'`).
   Set the legacy `EDGE_SECRET` only if an existing client still sends
   `x-ilm-edge-secret`; if both are set, `EDGE_AUTH_SECRET` wins and a
   legacy-only request is rejected. With only the canonical secret configured,
   the legacy header is rejected; with only the legacy secret configured, the
   canonical header is rejected. The API fails closed when neither secret is
   configured (internal host remains the only trusted path).
   Requests to the public Fly hostname without the header are rejected for
   anonymous expensive routes.
3. If practical, stop advertising/directly exposing `ilm-api.fly.dev` for
   anonymous use, or restrict the Fly service to the internal web proxy and a
   separate authenticated MCP/API hostname. API-key traffic may still use the
   public host if that is required.
4. Do **not** enable Cloudflare Bot Fight Mode over `/api/*` or `/mcp`; it cannot
   be tuned on Free and can challenge legitimate MCP/agent clients. Use WAF custom
   rules / rate limiting on the expensive routes, and keep Turnstile optional and
   API-key-exempt.
5. Turnstile (optional, off by default): set `TURNSTILE_ENABLED=1`,
   `TURNSTILE_SECRET_KEY`, and optionally `TURNSTILE_THRESHOLD` (default 25).
   The first 25 expensive requests per IP/route/hour pass; later anonymous
   requests need a server-verified token and get `428 TURNSTILE_REQUIRED` or
   `403 TURNSTILE_INVALID`. API keys and `/api/search/suggest` are not
   challenged. A web UI challenge flow is a follow-up; the API contract is
   explicit.
6. Jev/shared budget: set `JEV_DAILY_LIMIT_USD` (for example `2`) and the gate
   limits in `apps/api/fly.toml`. Apply the ledger migration before or with the
   API deploy:
   `npm run db:deploy -w @ilm/api` (or `fly deploy` with the image’s migrate
   step). The deploy script now prefers `DIRECT_URL` when it is set and
   otherwise runs Prisma with `DATABASE_URL`; if production uses pgbouncer,
   set `DIRECT_URL` to the non-pooled connection before migrating. Verify the
   resulting tables/columns:
   `SELECT to_regclass('public.ai_spend_ledger'), to_regclass('public.api_quota_daily');`
   and `\d licenses` (or check `api_daily_quota`). The migration
   `26_jev_ledger_api_quotas` creates `ai_spend_ledger`
   and `api_quota_daily`, adds `licenses.api_daily_quota`, and is idempotent
   via Prisma. If the table is missing, `reserveJevCall` refuses the Jev call
   and the route falls back to derived; do not ship a deploy that skips the
   migration and expect per-process accounting to stand in for it.
   Run `fly secrets set -c apps/api/fly.toml EDGE_AUTH_SECRET=...` only if
   using the edge-secret path.
7. In the TypeSafe dashboard, disable auto-recharge or set a hard provider cap.
   The app ledger reserves spend before each call, but it cannot cap an
   open-ended payment method.

## Quota summary (anonymous / licensed)

| Route | Anon/min | Key/min | Key daily cap |
|---|---:|---:|---|
| `/api/search` | 30 | 600 | optional |
| `/api/search/intent` | 120 (anonymous denied at edge) | 600 | optional |
| `/api/search/suggest` | 120 | 600 | no |
| `/api/cross-examine` | 10 | 600 | optional |
| `/api/weigh` | 10 | 600 | optional |
| `/api/recommendations` | 20 | 600 | optional |
| `/api/tts` | 10 | 600 | optional |
| `/api/lexicon` | 60 | 600 | no |
| `/api/compare` | 10 | 600 | optional |
| `/api/savant/deep-read` | 3 | 30 | optional |

Anonymous `/api/search` is forced to `semantic:false`, `expand:false`, and
`intent:'unknown'` server-side, ignoring the request body. Anonymous offset is
capped at 1000; key offset at 5000. Suggest is capped at 10 results and has a
45-second in-process cache. Recommendations have a 60-second in-process cache.
These per-process caches are not shared across API instances.

## Jev gate, exceptions, and ledger

`JevBusyError` is reserved for semaphore/admission saturation. It is the only
error that produces 429. The other Jev failures are reader fallbacks:

| Condition | Behavior |
|---|---|
| Semaphore saturated / wait timeout | `429 JEV_BUSY` + `Retry-After` before the provider call |
| Shared daily ledger cap exhausted | No 429; route returns `source: "derived"` (or the next non-Jev engine); warn at 50/80/100% |
| Provider timeout/5xx/network | No 429; route falls back to derived within its score budget |
| Ledger/Postgres unavailable | No spend; Jev call refused and route falls back to derived; alert/log |

The ledger is one Postgres row per UTC day/currency in `ai_spend_ledger`.
`reserveJevCall` uses a single conditional `INSERT ... ON CONFLICT DO UPDATE ... WHERE spent + estimate <= limit`, so concurrent instances cannot reserve past the cap. Reconciliation also caps the final row at `limit_cents`; a rare actual-usage overage is logged and clamped rather than overspending. If the reservation was made but the provider was never invoked, it is released; once the provider call starts, the estimate remains because a timeout may still have been billed. Alerts/logs fire at 50%, 80%, and 100%.

`JevBudgetExhaustedError` and `JevProviderError` are explicit non-429 fallbacks; `askJev` returns `null` for them so routes use local/derived results. `scoreCandidates` and recommendation rethrow only `JevBusyError`, so saturation 429s while budget/provider failures degrade.

The memory ledger logs projected vs. limit when actual usage would exceed the cap; the Postgres path locks the day row, projects `previous spent + actual delta`, logs the overage, then applies the same clamped update. The row itself still stores only the enforced amount, so a dashboard should alert on the warning/overage log rather than reading clamped spend for actual usage.

The migration `apps/api/prisma/migrations/26_jev_ledger_api_quotas/migration.sql` creates both tables and adds `licenses.api_daily_quota`; it is applied by `npm run db:deploy -w @ilm/api`. `JEV_DAILY_LIMIT_USD` is the single source of truth, with legacy `JEV_BUDGET_USD` as fallback only. The semaphore and caches are in-process; multi-instance deployment needs a Redis/Postgres semaphore and shared cache.

## Jev metrics and alerts

`GET /metrics` now exports the Jev counters that were previously only in memory:

```
ilm_jev_calls_total{priority="key|anon", outcome="jev|laya|derived|busy|budget|provider_error"}
ilm_jev_busy_rejections_total
ilm_jev_budget_exhausted_total
ilm_jev_provider_errors_total
ilm_jev_queue_wait_ms_total
```

Recommended alert rules (Prometheus syntax; adjust thresholds to traffic):

```yaml
- alert: IlmJevBusySpike
  expr: sum(ilm_jev_busy_rejections_total) > 10
  for: 10m
  labels: { severity: warning }
  annotations:
    summary: "Ilm Jev saturation is rejecting requests"

- alert: IlmJevBudgetHit
  expr: increase(ilm_jev_budget_exhausted_total[5m]) > 0
  for: 1m
  labels: { severity: warning }
  annotations:
    summary: "Ilm Jev shared daily budget was exhausted"

- alert: IlmJevProviderErrors
  expr: increase(ilm_jev_provider_errors_total[5m]) > 0
  for: 5m
  labels: { severity: warning }
  annotations:
    summary: "Ilm Jev provider failures are falling back to derived"
```

`ilm_jev_provider_errors_total` increments in `askJev` when a Jev provider throws `JevProviderError`; budget exhaustion is counted when the ledger refuses a reservation. Busy rejections come from the semaphore and are the only path that becomes 429. Counters are per-process; on a multi-instance deployment, `sum()` them or use a shared backend before alerting on absolute thresholds. The `/metrics` endpoint is public for scraping and contains no prompts, keys, IPs, or query text.

`apps/api/test/migration-api-key.integration.test.ts` is the deployment regression test: it applies migrations to a real Postgres, boots a pack-mode API against the migrated schema, verifies `ai_spend_ledger`, `api_quota_daily`, and `licenses.api_daily_quota`, then proves a keyed `/api/texts` request succeeds, an anonymous `/api/search` is 403, and `/metrics` exposes the Jev counters. It is part of `npm run test:integration`.

## Verification run

Commands from the repository root:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run budget
```

Observed after the final code changes (all from the repository root):

```text
npm run typecheck   PASS (shared, api, web)
npm run lint        PASS (api tsc, web eslint)
npm test            PASS 666 API tests / 410 web tests
npm run test:integration PASS 3 integration files / 7 tests (includes migration + keyed API smoke)
npm run build       PASS (shared, api bundle, Next production build; requires NEXT_INTERNAL_API_URL)
npm run budget      PASS (all 30 routes within budget)
```

### Pre-deploy local checks (no deploy)

A production-mode instance on port 4017 was started with
`EDGE_AUTH_SECRET=edge-test-secret`, `JUDGE_MODE=jev-first`, Laya/local
judge disabled, a memory ledger, and the final image. Results:

- `GET /health` with no edge header → **200** (health/readiness exempt).
- `GET /ready` with no edge header → **200**.
- `POST /api/search` with no header → **403** `EDGE_ORIGIN_REQUIRED`.
- `POST /api/search` with `X-Ilm-Edge: wrong` → **403**.
- `POST /api/search` with the canonical header → **200** with cheap-search results.
- Same instance with only `EDGE_AUTH_SECRET` set: `X-Ilm-Edge` → **200**,
  legacy `x-ilm-edge-secret` → **403**, `/health` and `/ready` → **200**.

The web build/server path was inspected: `apps/web/fly.toml` sets
`NEXT_INTERNAL_API_URL=http://ilm-api.internal:4000`, and
`apps/web/next.config.js` proxies browser `/api/*` to that same internal
origin. No server-side fetch to the public `ilm-api.fly.dev` was found for
normal pages; `/mcp` is public by design for MCP v2.2.0 compatibility, and
API-key requests to expensive routes are exempt from the edge gate. The
Cloudflare Transform Rule remains required only for a separately proxied public
API hostname; it should use **Set static header** (not append), so a
client-supplied `X-Ilm-Edge` is overwritten.

Migration plumbing: the Prisma schema still points at `DATABASE_URL`, and
`DIRECT_URL` is not set in this checkout. `apps/api/package.json` now runs
`db:deploy` with `DIRECT_URL` when present, otherwise `DATABASE_URL`; before a
pgbouncer production deploy, set `DIRECT_URL` to the direct connection and
run `npm run db:deploy -w @ilm/api`, then verify
`to_regclass('public.ai_spend_ledger')` / `api_quota_daily` and
`licenses.api_daily_quota`.

IPv6 rate limiting now normalizes trusted client IPs to /64 in the API
rate limiter and Turnstile bucket (IPv4-mapped IPv6 becomes IPv4), with
`edge-trust.test.ts` coverage. Canonical edge precedence is also covered:
both secrets set means `EDGE_AUTH_SECRET` wins and a legacy-only request is
rejected.

Additional live checks against a pack-mode API instance with Jev disabled for
the cheap-route path:

- `GET /api/search` through `Host: ilm-api.internal` (anonymous, trusted hop):
  HTTP 200.
- Same route on the public/untrusted host: HTTP 403 `EDGE_ORIGIN_REQUIRED`.
- `/api/search/intent` through the internal hop with no key: HTTP 403
  `API_KEY_REQUIRED`.
- `/api/weigh` with alternating trusted `CF-Connecting-IP` values: 12/12 HTTP
  200, showing the trusted hop buckets by client IP rather than by socket.
- `/api/weigh` with one trusted `CF-Connecting-IP`: 10x HTTP 200, then HTTP 429
  `RATE_LIMITED` with `Retry-After: 60`.
- `/api/recommendations`-style budget exhaustion: a production-mode instance
  with `JUDGE_MODE=jev-first`, Laya/local disabled, `TYPESAFE_API_KEY` set, and
  a 1-cent memory ledger returned HTTP 200 with `source: "derived"` and empty
  traditions rather than a 500; a second request stayed 200/derived after the
  ledger reported exhausted.
- Live semaphore check with `JEV_MAX_CONCURRENCY=1`, 500 ms wait, and ten
  concurrent `/api/weigh` requests: 1x HTTP 200 (the holder) and 9x HTTP 429
  `JEV_BUSY` with `Retry-After`; the provider was not invoked by the overflow.
- Cheap-route load (`scripts/abuse-load-test.mjs`, no Jev): 120 requests at
  concurrency 20 -> 120x 200, p95 1526 ms (includes cold index/startup);
  300 requests at concurrency 30 after quotas were warm -> 300x 429, p95 53 ms.

The load script is intentionally limited to cheap routes (`/api/search/suggest`,
`/api/lexicon`, `/api/passages/context`) so it cannot accidentally invoke Jev.

`apps/api/test/stub-provider.test.ts` is the stubbed-provider harness for the
expensive path. It uses a fake TypeSafe client and fresh gate/ledger modules:
50 concurrent requests with capacity 6/40 ms prove `maxActive <= 6`, overflow
gets `JevBusyError`/429, and provider call count equals fulfilled requests; a
3-question fan-out makes one provider call and releases the slot; a 10-candidate
recommendation splits into three chunk calls without deadlock; a provider 500
rejects and `askJev` returns null (derived fallback, not 429); a 1-cent ledger
cap allows one call then returns null and throws `JevBudgetExhaustedError` (not
`JevBusyError`) on the next call. `judge-budget.test.ts` additionally proves
20 concurrent reservations cannot exceed a 5-cent cap and reconciliation clamps
actual usage. Existing tests cover quota matrices, forced anonymous flags,
intent denial, suggest cap/cache, pagination/body/Unicode limits, and the
migration's schema. Edge tests cover both alias pairs, canonical precedence
when both secrets are set, and IPv6 /64 rate-limit bucketing (including
IPv4-mapped IPv6).

Web clients now show a non-blocking 429 panel with a localized retry button
for search and the passage recommendation panel; `ApiError` carries
`Retry-After` for callers that want backoff. `api-retry.test.ts` proves a 429
carries `retryAfterSeconds` and `isRateLimitError`, and does not auto-retry the
POST.

## Remaining risks / follow-ups

- Verify the Next rewrite forwards the real client IP. If not, anonymous web
  quotas are shared across all readers; add a proxy header or per-request
  identity before relying on the 30/min search cap.
- `/api/search/intent` is anonymous-denied even on the internal hop; only
  licensed keys can use it.
- Turnstile is server-enforced but the browser has no challenge UI yet; clients
  will see 428/403 until that is implemented.
- `JEV_BUDGET_USD` is retained as a fallback for compatibility, but new
  deployments should set `JEV_DAILY_LIMIT_USD` and remove the old variable.
- The cheap-route load script does not exercise Jev; `stub-provider.test.ts`
  covers concurrency/fan-out/budget/provider fallbacks with a fake provider.
- A saturated Jev gate propagates `JevBusyError` through
  `scoreCandidates`/`recommendation` as 429 instead of returning a derived
  recommendation. Budget and provider failures return `null`/derived and never
  become 429. `ask-jev.test.ts` and `stub-provider.test.ts` cover both.
- `.hermes/` is already in `.gitignore`; stale `/tmp` logs are not cited.
  `corpus-manifest.test.ts` skips cleanly when `DATABASE_URL`/`DIRECT_URL` is
  absent or `CORPUS_MANIFEST_DB=0`, and remains a real gate when CI provides a
  database.
- Web search and recommendations show a localized 429 panel with a retry
  button; `/api/weigh` and `/api/cross-examine` render the API's readable
  `RATE_LIMITED` message through the existing `ApiError.message` path (a
  follow-up would add an explicit retry control there).
- The 429 response path was fixed and observed with `Retry-After: 60`; rate
  limits are still per-process, so a multi-instance deployment needs a shared
  counter (Redis/Postgres) to make the 30/min etc. limits global.