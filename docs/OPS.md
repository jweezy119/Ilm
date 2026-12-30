# Ilm operations dashboard and alerts

This page documents the private `/ops` dashboard, its data sources, the `/metrics`
access restriction, and the alert checker. It is written for the owner and for the
next engineer maintaining Ilm.

The dashboard and `/metrics` gate are live: `https://yadailm.org/ops` serves the
English dashboard, and the API is deployed at `https://ilm-api.fly.dev`. The alert
checker is a repository script wired to a 5-minute GitHub Actions schedule; it is
gated on repository variable `OPS_ALERTS_ENABLED=true` and reads `/api/admin/ops`
only. Unsupported `/ar/ops` and `/he/ops` routes return 404 with `no-store` and
`noindex` headers.

## 1. `/ops` access

`/ops` is a private, English-only plain-language dashboard. It is not in the public
navigation, sitemap, or `llms.txt`, and it sends `Cache-Control: no-store` plus
`X-Robots-Tag: noindex, nofollow` in the browser and in the API response.

Choose one of the two access models.

### Preferred: Cloudflare Access (Zero Trust)

1. In the Cloudflare dashboard, open **Zero Trust → Access → Applications → Add an
   application → Self-hosted**.
2. Application domain: `yadailm.org`. Path: `/ops/*` and `/en/ops/*`. Add a second
   policy/application entry for `/en/ops/*` if the path picker requires separate
   entries. The dashboard is `https://yadailm.org/ops`.
3. Add a policy allowing only the owner email address (for example `jay@pabandi.com`).
   Set the session duration to the maximum the owner is comfortable with, and enable
   SSO/OTP as the identity provider already configured for the team.
4. Ensure the application's path does **not** include `/api/ops/overview` directly;
   the browser only calls `/ops`, and the page calls `/api/ops/overview` with the
   owner's Cloudflare Access session. If you want the API route gated at the edge
   too, add `/ops/api/ops/overview` or use the app-auth fallback below.
5. Do not enable Cloudflare Access on `/api/*` broadly; that would change public API
   behavior and is out of scope. `/ops` is the only new protected surface.

If `/ops` is behind Cloudflare Access, the app-level `ADMIN_TOKEN` login is a
fallback, not a requirement. The login form remains available for a direct API host
or a deployment without Access.

### Fallback: `ADMIN_TOKEN` httpOnly session

1. Set `ADMIN_TOKEN` to a long random secret on the web host (and on the API host
   for `/api/ops/overview`; the web route forwards the same token to the API).
   Generate it with `openssl rand -hex 32`.
2. Optionally set `ADMIN_SESSION_SECRET` to a separate long random secret. If it is
   absent, the web app falls back to `ADMIN_TOKEN` for signing sessions.
3. Open `/ops` (or `/en/ops`) and enter `ADMIN_TOKEN` in the login form. The app
   verifies it with a timing-safe comparison and sets an httpOnly, SameSite=Lax
   session cookie. The token is never placed in a URL, query string, or HTML.
4. The cookie is scoped to the host, `HttpOnly`, `SameSite=Strict`, and lasts 8 hours. Logout clears it.

The login form is intentionally unauthenticated; the data API (`/api/ops/overview`)
returns 401 until a valid session cookie is present.

### Coverage and indexing

- `/ops` is rewritten internally to `/en/ops`; the rewrite keeps the public URL
  `/ops` and prevents `/en/ops` from being a separate public entry point.
- `apps/web/src/app/robots.ts` disallows `/ops` and `/en/ops`.
- `apps/web/src/app/sitemap.ts` does not include `/ops`.
- `/ops` has `Cache-Control: no-store, max-age=0` and `X-Robots-Tag: noindex,
  nofollow`.
- The page is English-only; `/ar/ops` and `/he/ops` are not supported and return
  404.

## 2. `/metrics` restriction

`/metrics` is no longer public. It accepts one of:

- `X-Ilm-Internal: internal` from a private/Fly internal network (used by Fly
  machine scrapes and the dashboard when it uses the internal API URL);
- `X-Ilm-Edge: <EDGE_AUTH_SECRET>` or `x-ilm-edge-secret: <EDGE_SECRET>` when the
  request arrives through the public hostname and carries the edge shared secret;
- `Authorization: Bearer <API_KEY>` for a licensed API key.

Everything else gets `403 Forbidden`. `/health` and `/ready` remain unauthenticated
and unchanged.

The web dashboard calls `/metrics` through `/api/ops/overview`, which runs on the
web server and uses the API's trusted internal header when `NEXT_INTERNAL_API_URL`
is an internal URL. It does not expose `/metrics` to the browser and does not put
the API key or edge secret in HTML. If the API is reached over a public hostname
instead, add a Cloudflare Transform Rule that sets the matching edge secret header
on requests to `/metrics` only (do not broaden the rule to `/api/*` or `/mcp/*`).

The integration test `apps/api/test/migration-api-key.integration.test.ts` covers
the denial and the trusted internal/edge/API-key success path. Update any monitoring
that curls `/metrics` directly to use one of the headers above. The alert checker
does not call `/metrics`: it reads `/api/admin/ops`, which already carries the Jev
counters and the SQL-backed Savant daily roll-up. Keep `/metrics` restricted for
the dashboard and other monitoring.

### What `/ops` shows from `/metrics`

The dashboard parses `ilm_jev_busy_rejections_total`,
`ilm_jev_budget_exhausted_total`, `ilm_jev_provider_errors_total`, and
`ilm_jev_calls_total`, plus existing request/latency/derived-vs-Jev counters if
present. It shows totals with a **since process start** label when there is no
snapshot store, and a **per-process** caveat when the API reports more than one
machine. It never shows raw labels that could carry IPs, query text, or prompts.

## 3. Data sources and cards

| Card | Data source | Notes |
|---|---|---|
| Today's AI spend | Postgres `ai_spend_ledger` via `/api/ops/overview`; `/metrics` budget counter | Shows spent vs cap, percent, color thresholds, exhausted/derived state, reservations/refusals when present |
| AI health | `/metrics` Jev counters + `/health`/`/ready` + `/api/texts` | Provider errors, busy rejections, budget exhaustion, calls; one status sentence; derived vs Jev share when available |
| Reader experience | `/metrics` counters + `/health`/`/ready` + `/api/texts` | 429/busy count, keyed vs anonymous split, p95 when logged, derived vs Jev share; route-level events when present |
| Cache & traffic | Optional Cloudflare analytics via `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` | Cache hit %, requests, unique visitors, origin MB, top 5 paths. Shows **not connected** when tokens are absent; never fails the page |
| System health | `/health`, `/ready`, `/api/texts` + optional Fly metrics via `FLY_API_TOKEN` | API up/ready, manifest fingerprint/generatedAt/stale/partial, counts, RSS vs limit, CPU, machine count, last ingest/version |
| Recent events | `/metrics` event log + `/health`/`/ready` | Last 20 provider-error/budget/busy events with timestamps; route labels when available; links to Fly/Cloudflare dashboards |
| Quick links | Static links | Fly dashboard, Cloudflare analytics, GitHub Actions, `/metrics` (internal link) |

The dashboard fetches `/api/ops/overview` from the browser with `cache: 'no-store'`.
That route fetches the API `/metrics`, `/health`, `/ready`, `/api/texts`, and the
Postgres ledger/quota/license summary server-side. Optional Cloudflare/Fly sources
are omitted when tokens are absent; the cards render **not connected** with a
dashboard link. The page has a manual refresh, a 30-second auto-refresh toggle, an
**as of** footer, and a per-process caveat when more than one machine is reported.

The `/ops` page is intentionally isolated: its client bundle is about 31.5 KB gzipped, well below the 80 KB per-route and 200 KB total budgets (`npm run budget` reports 162.6 KB total for this route).

`manifest.version` is a per-process counter: it starts at 0, increments on
manifest invalidation/expiry, and resets on restart. It is not a content
fingerprint and must not be used alone for cache busting. `/api/texts` and
`/ready` also return `manifest.fingerprint`, a sha256 over manifest counts,
text IDs, coverage, and indexed text lists; it is stable across restarts for
unchanged content and changes on ingest/rebuild with different counts. `/ops`
displays the fingerprint; use `?v=<fingerprint>` (or the fingerprint as a
cache key) when a client needs a stable content version. If counts do not move
but passage text changes, a full content hash would be required; the current
manifest is count/coverage based.

### Judge routing and high-rigor safety

`JUDGE_POLICY` (legacy `JUDGE_MODE`) selects the default path. The value is
normalized to snake_case; unknown values fall back to `jev_first`:

| Value | Default path | Escalation/fallback |
|---|---|---|
| `jev_first` (default) | Jev answers the full batch | Laya only on Jev budget/provider error; Jev busy is a 429 with `Retry-After` |
| `laya_first` | Laya answers | Jev only for confidence below `LAYA_ESCALATE_BELOW_CONFIDENCE` (default 0.2) or `highRigor` |
| `laya_only` | Laya | Local derived; never instantiates Jev |
| `derived_only` | Local | No hosted/Laya inference |

The Jev-first interactive fallback is not the large-batch path. On a Jev budget
or provider error it prunes the weigh questions to `gate_*` questions, at most
two `s_*` stances per text, and an absolute 8-question cap. If the gates alone
exceed 8, it keeps the first 8 gates and drops stances; the cap wins over
keeping every gate. It gives Laya
`JEV_LAYA_FALLBACK_TIMEOUT_MS` (default 5000 ms). A pruned Laya timeout falls
through to local/derived. The 30 s large-batch budget remains for an
intentional full Laya batch, not an interactive fallback. `/api/weigh` records
candidate/question/pruned counts on the Judge routing card; Jev-first does not
prune the primary Jev batch.

In `laya_first`, a Laya error or timeout no longer falls straight to derived.
The judge spends Jev on the same pruned 8-question batch (gates first, then
stances trimmed to the cap), so a sidecar outage does not leave the request
silent. A busy Jev gate still returns 429 with `Retry-After`; a Jev budget or
provider error reaches derived. When Laya succeeds with answers above the
escalation threshold, Jev is not called, so a successful Laya read does not pay
twice. Laya failures are logged with the error message, question count, and
circuit state; `/health` and `/ops` retain the outcome counters.

The Jev daily feature ledger clamps the remaining `Int` columns (`input_tokens`,
`output_tokens`, `cost_cents`) at PostgreSQL's 32-bit max at the write boundary.
`latency_ms_sum` is cumulative and is stored as `bigint` (migration 30), so a
long-running day can grow past the old 2,147,483,647 cap. Judge-flow writes go
through a non-throwing helper, so a ledger exception cannot change the judge
source, trigger derived, or return a 500. A failed write increments a
process-local failure counter, records the feature/outcome and both the requested
and clamped values in the log, and surfaces `usageLedger` on `/api/ops/overview`
(plus a recent event and an `/ops` card) instead of being dropped silently.

### Jev route caps and UTC rollover

Route caps are not only process memory. `reserveJevCall` reserves the shared
daily row first, then atomically increments `jev_route_ledger` for
`(day, route)`; a route refusal releases the global reservation and increments
the route row's `refused` count. `getJevBudgetSnapshot` hydrates `budget.routes`
from that table, so `/ops` keeps route usage/refusals after an API restart.

The daily row is keyed by UTC day. A new day inserts a fresh `ai_spend_ledger`
row using the current `JEV_DAILY_LIMIT_USD`; day:route rows are keyed by the
same UTC day, so yesterday's route data cannot leak into today's caps. The
production variable is `JEV_DAILY_LIMIT_USD`; `JEV_BUDGET_USD` is only a legacy
fallback and should not be set alongside it. The env value is the default for a
new day row, while `ai_spend_ledger.limit_cents` is the cap actually used for
the existing row: changing the env alone does not raise a row created under the
old cap. For a mid-day temporary bump, update both the env and the current
day's `limit_cents`; for a normal rollover, the new row picks up the env value.

After UTC reset, verify: new day `spent_cents ~ 0`, `limit_cents = 200` for the
default `2.00` cap; route rows for the new day start empty; `/health` and `/ops`
read the new day; a small reserve succeeds and the route cap still enforces.
Do not reset the ledger manually without approval.

The 22003 traced to cumulative `latency_ms_sum` overflow after `SdkJudge`
started its latency timer outside the Jev gate/reservation, so it recorded
epoch milliseconds instead of duration. That producer is fixed. Migration 30
widens the four cumulative `latency_ms_sum` columns (`jev_daily_feature_usage`,
`laya_daily_usage`, `savant_daily_usage`, `savant_daily_by_scope`) to `bigint`
and preserves existing values. The Jev upsert now adds bigint without casting
back to `integer`. Historical rows may still contain epoch-polluted values from
the old timer bug; audit/reset those before using cumulative latency for
averages, and do not treat any pre-migration capped row as trustworthy for
p95/average calculations until backfilled.

`highRigor` is keyed-only. The route verifies the caller's license and passes
the flag to `weighInput` only for a valid active key; anonymous callers get the
default path and the same quota/Turnstile/Jev admission limits. The flag never
bypasses the daily quota, Turnstile, Jev semaphore, or the 8-question Laya
fallback cap. `/api/weigh` accepts `highRigor` for compatibility, but anon
requests cannot use it to buy escalation.

The recommendation response cache is keyed by `passageKey` (falling back to
`passageId`), normalized locale (`en-US` and `en` share the English key; default
is `en`), normalized weights, limit, exclusions, `excludeSameBook`, and
`minScore`. A hit returns before `generateRecommendationsUncached`, so it makes
no Jev call and does not write the Jev spend ledger. The cache is in-process,
60 s TTL, max 500 entries; a deploy clears it.

Search fast paths (Phase 1–3) are reported on `/ops` under **Search fast
paths** from `/api/admin/ops` `searchFastPath`: suggest requests/cache hit
rate/p50/p95, fulltext cache hit rate, judge-output cache hits, Jev calls
avoided, and static-expansion uses. Counts/timings only — no raw queries.
Caches: suggest (server-memory only, `private, no-store`, normalized prefix +
manifest fingerprint, 45 s); fulltext (`searchCache`, exact-then-normalized
keys partitioned by manifest fingerprint + filters/limit/weights, 5 min TTL,
max 400 entries / 48 MB via `SEARCH_CACHE_*` envs, cleared on ingest); judge
intent/expansion outputs (normalized query + `JUDGE_POLICY` + judge id,
10 min TTL, derived fallbacks evicted after 60 s). Phase 2 client result
cache and Phase 3 on-device semantic reranking are per-user opt-ins in
Settings and default off in prod (`NEXT_PUBLIC_ILM_SEARCH_RESULT_CACHE`,
`NEXT_PUBLIC_ILM_LOCAL_EXPANDED`, `NEXT_PUBLIC_ILM_SEMANTIC_RERANKER` unset);
their usage is intentionally invisible server-side.

Savant's system prompt is a scope manifest plus the verbatim canon. It contains
no row count, timestamp, or other per-read value; the query is in the user turn.
The header is byte-identical for the same scope/canon, which is what lets a
provider reuse the prefix. A warm read must still be re-measured live after
deploy because prefix-cache reuse is provider/routing dependent; `/ops` warns
when Savant calls are >0 and token-weighted `cachedInputTokens / inputTokens`
is 0%.

Test coverage note: the recommendation cache is covered at the service level
with an injectable compute, so a hit proves `compute` (and therefore the Jev
call/ledger path) is not entered. A full `/api/recommendations` route + database
E2E is a follow-up; the route resolves a passage by ID/key and then delegates
to that service seam. High-rigor is covered by the route's keyed-only gating
helper and the route code that runs the quota/Turnstile/Jev pre-handlers before
the handler; a full HTTP anon-vs-keyed request is a follow-up. The Savant warm
read uses a fake provider that reports `cachedInputTokens`; a live provider
measurement is still required after deploy.

Rollback envs: set `JUDGE_POLICY=jev_first` (or unset), clear any
`JUDGE_MODE`, and for the Laya rollback keep `ALLOW_LAYA=0`,
`LOCAL_JUDGE_ENABLED=0`, `LAYA_FORCE_INPROCESS=0`; do not resize VMs or change
Fly secrets during rollback. `JUDGE_POLICY=laya_only` is an emergency $0 path,
not a quality-equivalent fallback.

Verification after a deploy/rollback:

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run budget
curl -s https://ilm-api.fly.dev/health | jq '.judge, .laya'
curl -s -X POST https://ilm-api.fly.dev/api/weigh \
  -H 'content-type: application/json' \
  -d '{"input":"Is God merciful?","texts":["quran","nt"],"limit":3}'
curl -s https://ilm-api.fly.dev/api/ops/overview | jq '.judgeRouting, .laya, .savant.today'
```

The local `/ops` route must stay at or below 80 KB gzipped and the total web
bundle at or below 200 KB; `npm run budget` enforces that.

## 4. Alert checker

The checker is wired to `.github/workflows/ops-alerts.yml`, which runs every 5
minutes (`*/5 * * * *`) when repository variable `OPS_ALERTS_ENABLED=true`. It
uses only the standard library, reads `/api/admin/ops` (or an `--ops-file`
fixture), computes deltas from a small JSON state file, and logs alerts to
stderr. The workflow then opens or updates a GitHub Issue using `GITHUB_TOKEN`;
there is no Slack/Discord webhook and no OPS_ALERT_WEBHOOK_URL requirement. It
does not add a Prometheus/Grafana dependency. Spend alerts read the SQL daily
ledger from `/api/admin/ops` for both Jev (`ledger`) and Savant
(`savant.today.costUsd` / `savant.budget.capUsd`), not per-process gauges.

**It no longer calls `/metrics` and does not need an edge secret.** `/api/admin/ops`
already carries the counters the checker reads:

- Jev provider errors, budget exhaustion, and busy rejections from
  `data.jev.providerErrors`, `data.jev.budgetExhausted`, and
  `data.jev.busyRejections`.
- Total Jev calls as the sum of `data.jev.callsByOutcome`.
- The SQL-backed daily ledger from `data.ledger`.
- Savant spend/cap from `data.savant.today.costUsd` and
  `data.savant.budget.capUsd`.
- Savant/Laya series are present in the payload but are not needed by the rules;
  the rules use the SQL Savant roll-up and the SQL ledger.

The workflow runs on the public Fly hostname (`https://ilm-api.fly.dev`) because
GitHub Actions cannot reach the Fly `.internal` network. Direct
`/api/admin/ops` with `OPS_ADMIN_TOKEN` returns 200; `/metrics` on that hostname
returns 403 without the edge secret and is unused by the checker. Do not point
the workflow at `yadailm.org`: `/api/*` is proxied server-side by the Next app to
`http://ilm-api.internal:4000`, and `yadailm.org/metrics` returns 307 to
`/en/metrics` rather than Prometheus text. If a future checker needs `/metrics`,
use a Cloudflare-proxied API hostname with a Transform Rule that sets the static
`X-Ilm-Edge` header; that is not part of the current checker.

Issue behavior: a new alert opens one issue titled `Ops alert: <alert IDs>` with
label `ops-alert`; a later alert comments on the oldest open issue instead of
creating a duplicate; zero alerts comments `Recovered` and closes every open
`ops-alert` issue. The helper creates the label if missing and retries an empty
issue list briefly (because the GitHub list can lag behind a just-created
issue) before creating or recovering. The live and synthetic steps pass
`--retry-empty` for that reason. The workflow adds
`issues: write` and passes `GITHUB_TOKEN: ${{ github.token }}`. Synthetic
dispatch exercises create, comment, and recover with label
`ops-alert-synthetic-test-<run_id>`, then closes any leftovers.

Files:

- `scripts/check-ops-alerts.mjs` — checker; derives counters from
  `/api/admin/ops`, logs alerts, and has no `/metrics`/edge-secret or webhook path.
- `scripts/check-ops-alerts.test.mjs` — evaluator, counter derivation, dedupe,
  and dry-run CLI tests.
- `scripts/ops-alert-issue.mjs` — creates/comments/closes the GitHub Issue via
  the REST API; it is the webhook-free delivery path.
- `scripts/ops-alert-issue.test.mjs` — create/comment/recover and label-creation
  tests against a mocked GitHub API.
- `.github/workflows/ops-alerts.yml` — schedule, dispatch inputs, state cache,
  synthetic 85% first-run assertions, second-run empty-alert assertion, and the
  synthetic issue create/comment/recover test.

Scheduled runs use `OPS_BASE_URL=https://ilm-api.fly.dev` and `OPS_ADMIN_TOKEN`.
`OPS_BASE_URL` is optional and defaults to that public Fly hostname. Do not set
`OPS_METRICS_EDGE_SECRET` for the checker; it is only relevant to other monitoring
that calls `/metrics`. If you use a separate Cloudflare-proxied API hostname, the
Cloudflare Transform Rule must set the static `X-Ilm-Edge` header for `/metrics`
only (not `/api/*` or `/mcp/*`); the current web path does not use that rule.

State: `.ops-alerts-state.json` is restored and saved with separate
`actions/cache/restore@v4` and `actions/cache/save@v4` steps, keyed by
`github.run_id` with `restore-keys: ops-alerts-state-`, so 50/80 thresholds
dedupe per UTC day across ephemeral runners. The split avoids the restore action
trying to reserve the save key. Two live dispatches verified the cycle: run
51427844560 saved key `ops-alerts-state-51427844560`, and run
51427955148 restored that key and saved `ops-alerts-state-51427955148`, both
with `alerts: []`. The synthetic dispatch runs the checker twice against the
same fixture and state: the first run must include `savant-spend-50` and
`savant-spend-80`, and the second must return an empty alert list. GitHub cache
is best-effort and can evict; if you need hard guarantees, move the state file to
a Fly volume or SQL.

Verified after the issue change: synthetic run 51433153038 created issue #33,
commented on #33 for the new Jev fixture, then recovered and closed #33; the
run-specific label had no leftovers. Live non-dry run 51433584074 fetched
production, returned `alerts: []`, logged `ops-alert: none`, and saved state.
`npm test` passes: 15 ops-alert/helper tests plus the API suite (715 passed) and
web suite (448 passed).

Current auth audit (2026-12-23):

- `fly secrets list -a ilm-api` (names only) shows `ADMIN_TOKEN` and
  `SAVANT_QUOTA_SECRET`; there is no `EDGE_AUTH_SECRET` or `EDGE_SECRET`.
- The running API reports both edge secrets unset and `ADMIN_TOKEN` set.
- Direct `https://ilm-api.fly.dev/metrics` returns **403** with no header and
  **403** with a wrong `x-ilm-edge` header; the API fails closed.
- Direct `https://ilm-api.fly.dev/api/admin/ops` with the admin token returns
  **200**; without it returns **401**. This is the path the checker uses.
- The Fly VM shell's `ADMIN_TOKEN` can differ from the API process token (it was
  12 chars here, while the API process env had 64); a short VM token returns
  401. Set the repo secret from `/proc/<api pid>/environ`, not the VM shell.
  The 12-char value was not found in `/proc/1/environ`, `/etc/environment`,
  `/root/.bashrc`, `/root/.profile`, or the repo `.env` files; it behaves like a
  stale interactive-shell override. It is not accepted by `/api/admin/ops`, so
  production does not use it. If another service used that short value, rotate
  that service's credential; do not rotate the production 64-char token unless it
  was exposed.
- `https://yadailm.org/api/texts` returns **200** through the Next internal
  rewrite; `https://yadailm.org/metrics` returns **307** to `/en/metrics`, and
  `/en/metrics` currently returns **404 HTML**, not Prometheus text. There is no
  public metrics route; the checker uses `/api/admin/ops` only.
- The trusted internal path works: `/metrics` through `ilm-api.internal` returns
  Prometheus text (12 Jev and 17 Savant/Laya series in the last check), and
  `/api/admin/ops` with `ADMIN_TOKEN` returns the SQL-backed ledger/Savant rows.

So the checker is runnable against production with only `OPS_ADMIN_TOKEN`; it no
longer waits for `EDGE_AUTH_SECRET`. The workflow's issue step adds
`GITHUB_TOKEN` (with `issues: write`) and needs no `OPS_ALERT_WEBHOOK_URL`. The
API has no edge secret and therefore has no public `/metrics` path; internal
web→API traffic is trusted by hostname, API-key/MCP clients are authorized
separately, and setting a future `EDGE_AUTH_SECRET` would not affect those
internal/API-key routes.

Dry run (no issue creation, no state write):

```bash
OPS_BASE_URL=https://ilm-api.fly.dev \
OPS_ADMIN_TOKEN='<ADMIN_TOKEN>' \
node scripts/check-ops-alerts.mjs --dry-run
```

The workflow's live non-dry-run path saves state and then runs
`scripts/ops-alert-issue.mjs --alerts-file /tmp/ilm-live.json --label ops-alert`
with `GITHUB_TOKEN`. A zero-alert run with no open issue does nothing; a
zero-alert run with an open `ops-alert` issue comments `Recovered` and closes it.

Synthetic threshold, state-dedupe, and issue-behavior test without production
credentials:

```bash
gh workflow run ops-alerts.yml \
  -f synthetic_savant_percent=85 \
  -f dry_run=false
```

That dispatch builds a fixture at 85% of the $1 Savant cap, runs the checker
twice with one state file, asserts `savant-spend-50` and `savant-spend-80` on the
first run, and asserts an empty alert list on the second. It then exercises the
issue helper with a run-specific `ops-alert-synthetic-test-<run_id>` label: create on the first fixture,
comment on a new Jev fixture, recover/close on the empty fixture, and clean up
any leftovers. It does not call production or use the `ops-alert` label.

Rules implemented:

1. **Jev provider degraded** — provider-error delta > 0 for two consecutive runs
   (about 10 minutes at a 5-minute cadence); title
   “Jev provider degraded; derived fallback active.”
2. **Daily Jev budget exhausted** — budget-exhaustion delta > 0; title
   “Daily Jev budget exhausted.”
3. **Semaphore saturation** — busy-rejection delta above the normal baseline
   (the checker treats a positive delta as a spike; tune `BUDGET_BASELINE`/busy
   threshold if traffic patterns change); title
   “Semaphore saturation; anonymous traffic being 429'd.”
4. **Daily spend at 50% and 80% of cap** — reads `ledger.percent` from
   `/api/admin/ops`; emits one alert per threshold per UTC day; titles
   “Approaching Jev daily cap.” The state file records which thresholds already
   alerted.
5. **Savant daily spend at 50% and 80% of cap** — reads `savant.today.costUsd`
   and `savant.budget.capUsd` from `/api/admin/ops` (the SQL daily ledger), and
   emits one alert per threshold per UTC day; titles
   “Approaching Savant daily cap.” Savant thresholds use a separate state key so
   they cannot collide with Jev thresholds.

Credentials: a public or internal base URL requires only `OPS_ADMIN_TOKEN`
(`x-admin-token`) for `/api/admin/ops`. An internal `.internal`/localhost base
URL also trusts the hostname, but the checker does not need the internal
exemption because it calls the public host with the admin token. Fixtures
(`--ops-file` alone) need neither. If you later add a `/metrics` checker, it
would need `OPS_METRICS_EDGE_SECRET` plus `OPS_ADMIN_TOKEN` for the public host.

State file: `.ops-alerts-state.json` (gitignored; default
`OPS_STATE_FILE`). It contains counters, a provider streak, and per-day spend
thresholds for Jev and Savant — no secrets. If the state file is lost, thresholds
can repeat until the next successful run.

Environment variables used or documented:

- `OPS_BASE_URL` — API base URL for the checker (default
  `https://ilm-api.fly.dev`).
- `OPS_API_BASE_URL` — legacy alias accepted by the checker; new workflows should
  use `OPS_BASE_URL`.
- `OPS_ADMIN_TOKEN` — `x-admin-token` value for `/api/admin/ops`. The checker
  requires it unless `--ops-file` is supplied.
- `OPS_ALERT_LABEL` — optional Issue label override for manual helper use; the
  workflow uses `ops-alert` and the synthetic test uses a run-specific
  `ops-alert-synthetic-test-<run_id>` label.
- `OPS_STATE_FILE` — state path (default `.ops-alerts-state.json`).
- `OPS_METRICS_EDGE_SECRET` — not used by the checker. Only use it for separate
  `/metrics` monitoring; if set, it is the API `EDGE_AUTH_SECRET` sent as
  `X-Ilm-Edge`.
- `GITHUB_TOKEN` / `GITHUB_REPOSITORY` / `GITHUB_RUN_ID` / `GITHUB_SERVER_URL` —
  provided by the workflow for issue delivery. There is no
  `OPS_ALERT_WEBHOOK_URL`; webhook delivery was removed.
- Optional: `FLY_API_TOKEN` and `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` are
  documented for the optional cache/traffic and machine cards. They are not
  required to run `/ops`; when absent those cards say **not connected**.

Alert JSON input to the issue helper (the workflow passes this from the
checker's `--json` output):

```json
{
  "alerts": [
    {
      "id": "savant-spend-80",
      "severity": "critical",
      "title": "Approaching Savant daily cap.",
      "message": "$0.81 of $1.00 used today."
    }
  ],
  "counters": {
    "jev": { "providerErrors": 0, "budgetExhausted": 0, "busyRejections": 0, "calls": 1 },
    "savant": { "today": { "costUsd": 0.81, "budget": { "capUsd": 1 } } }
  }
}
```

The helper turns this into an issue body with the generation timestamp, run
link, alert list, counters, and a collapsed latest-payload block. It never
includes tokens or webhook URLs.

## 5. Manual steps the owner must do

1. **Cloudflare Access policy** (if using the preferred model): add `/ops/*` and
   `/en/ops/*` to the self-hosted application; allow only the owner email; keep
   the session duration short enough for a shared laptop.
2. **`/metrics` restriction / edge-secret safety**: the current `ilm-api` has
   neither `EDGE_AUTH_SECRET` nor `EDGE_SECRET`, so direct public `/metrics` is
   403 by design. The checker does not need either secret because it reads
   `/api/admin/ops` with the admin token. Do **not** add a public `/metrics`
   route. If you later want external `/metrics`, set the canonical Fly secret
   `EDGE_AUTH_SECRET` and configure a Cloudflare Transform Rule on the
   Cloudflare-proxied API hostname to **Set** static header `X-Ilm-Edge` for
   `/metrics` only; do not broaden it to `/api/*` or `/mcp/*`. Setting
   `EDGE_AUTH_SECRET` restarts the API, so review that separately. It would not
   break the web rewrite or MCP/API-key clients: `.internal` requests are trusted
   by hostname, API-key clients bypass edge auth, and `/mcp` remains public;
   only direct public requests without the header would be affected. Verify
   unauthenticated direct `/metrics` is 403, `/api/admin/ops` is 200 with the
   admin token, and `yadailm.org/api/texts` is 200 after any change. Otherwise
   use a Fly-internal scheduler with only `OPS_ADMIN_TOKEN`.
3. **Alert channel and schedule**: there is no Slack/Discord webhook, and an
   existing `OPS_ALERT_WEBHOOK_URL` secret is unused; delete it if present. Set
   repository secret `OPS_ADMIN_TOKEN` (API `ADMIN_TOKEN`) and optionally
   `OPS_BASE_URL` (default `https://ilm-api.fly.dev`). The workflow supplies
   `GITHUB_TOKEN` and has `issues: write`; it creates/updates one issue labeled
   `ops-alert` and auto-creates that label if needed. Read `OPS_ADMIN_TOKEN`
   from the API process (`/proc/<api pid>/environ` for `apps/api/dist/index.js`),
   not the Fly VM shell: the VM token was 12 chars and returned 401, while the
   API process token is 64 chars. Do **not** set `OPS_METRICS_EDGE_SECRET` for
   the checker. After the secret is set, set repository variable
   `OPS_ALERTS_ENABLED=true` to enable the 5-minute schedule. Run
   `gh workflow run ops-alerts.yml -f synthetic_savant_percent=85` first; it
   should pass with `savant-spend-50`/`savant-spend-80` on the first run and an
   empty alert list on the second, and its synthetic issue step should show
   create/comment/recover on the run-specific
   `ops-alert-synthetic-test-<run_id>` label. A separate real-label check
   creates the `ops-alert` issue, comments on the next run, and recovers/closes
   it on the zero-alert run; the helper retries empty issue lists for
   20×750ms when alerts exist and 10×750ms on recovery so GitHub indexing lag
   does not produce a duplicate. Then dispatch a live
   dry run (`-f dry_run=true`, synthetic 0) against production; it should fetch
   `/api/admin/ops` successfully (no 403) and return `alerts: []` at the current
   1.4% Savant spend. A later live non-dry run with alerts should open/comment
   the `ops-alert` issue, and a zero-alert run should recover/close it.
4. **Optional tokens** (only if you want the Fly/Cloudflare cards populated):
   set `FLY_API_TOKEN` and `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` on the
   web host. These are optional; the dashboard must degrade to **not connected**.
5. **Rollback**: remove `/ops` from the Cloudflare Access application, delete the
   `ADMIN_TOKEN`/session secret or rotate it, revert the `/metrics` gate (or stop
   calling it), disable `OPS_ALERTS_ENABLED` or delete the workflow, and remove
   the `ops-alert` and run-specific
   `ops-alert-synthetic-test-*` labels and any open issues if you are retiring
   the alert path. No webhook secret needs removal; there is no
   `OPS_ALERT_WEBHOOK_URL`. Remove the edge secret if it was only for the
   checker. No production config in this pass was changed.

## 6. Laya HTTP sidecar (yadailm-laya)

Ilm's System-1 judge can run as a private Laya HTTP sidecar instead of in-process
ONNX. Production keeps in-process ONNX disabled (`LOCAL_JUDGE_ENABLED=0`); the
sidecar is a separate Fly app reachable only on the private `.internal` network.

### Topology and constraints

- App `yadailm-laya`, region `iad`, with **no** `[http_service]` and no public or
  Flycast IP. `ilm-api` reaches it at
  `http://yadailm-laya.internal:8000`.
- The sidecar is private but unauthenticated while `LAYA_API_KEY` is unset. That
  is acceptable only because it is not publicly routable. If it is ever exposed
  publicly, set `LAYA_API_KEY` and send `Authorization: Bearer <token>` from the
  API via `LAYA_TOKEN`.
- Machine: `performance-4x` (4 vCPU, 8192 MB) for the CPU-bound 20-question
  weigh; `shared-cpu-1x` caps at 2048 MiB and OOM-killed the old 2 GB machine;
  the multilingual checkpoint peaked near 3 GB RSS. `performance-2x`
  (2 vCPU, 4 GB) is the cost floor; 4 GB is the memory floor, not the speed
  choice. The 4 vCPU/4 torch threads halve the large batch (19.2s vs ~29s).
- Volume `laya_hf_cache` (5 GB) mounted at `/root/.cache/huggingface` (`HF_HOME`),
  so weights survive machine replacement. The first boot downloads; later boots
  reuse the volume.
- `LAYA_PRELOAD=0` so `/health` answers before weights load; the first inference
  warms the model. `LAYA_IDLE_UNLOAD_SECONDS=0` keeps the single checkpoint
  resident, because a cold reload exceeds the API's 2.5 s small-batch budget
  (and adds seconds to a large batch) and would open or limit the circuit
  breaker.
- `LAYA_MODELS=multilingual`, `LAYA_DEFAULT_MODEL=multilingual`,
  `LAYA_MAX_LOADED=1`, `LAYA_MAX_CONCURRENT=4`.

### Verified laya-serve configuration (laya 0.6.0)

Inspected `/usr/local/lib/python3.12/site-packages/laya/serve.py` and the installed
package:

- `LAYA_PRELOAD` (default 1) — `0` builds lazily.
- `LAYA_MODELS` (comma list to preload; default is the routing set) — `multilingual`.
- `LAYA_DEFAULT_MODEL` (fallback when a state carries no language evidence;
  default multilingual) — `multilingual`.
- `LAYA_MAX_LOADED` (default 2) — `1`.
- `LAYA_IDLE_UNLOAD_SECONDS` (default 0/off) — `0`.
- `LAYA_MAX_CONCURRENT` (default 16) — `4`.
- `LAYA_HOST`/`LAYA_PORT` — `0.0.0.0:8000`; `LAYA_DEVICE` — `cpu`.
- There is no separate Laya cache env var; Hugging Face uses `HF_HOME`
  (`/root/.cache/huggingface` in the container).
- Wire protocol: the service exposes `POST /v1/systemone` and
  `POST /v1/systemone/batch`, plus `GET /health`. It does **not** expose
  `/system-one`.

### Wire-protocol fix

`apps/api/src/services/laya-judge.ts` was calling `/system-one`, which 404s
against laya-serve 0.6.0. It now calls `/v1/systemone` (the Jev System One
route) and sends `model: "multilingual"` so the server's language router cannot
swap in its English encoder and reload a second checkpoint. The standalone
adapter `apps/api/scripts/laya-server.ts` serves the same `/v1/systemone` path.
Tests cover the URL/path, request body, timeout, circuit-open fallback, and $0
local-sidecar cost.

### Deploy and verify

```bash
cd laya-sidecar
fly deploy -a yadailm-laya
fly status -a yadailm-laya          # 1/1 passing, performance-2x:4096MB
fly logs -a yadailm-laya            # Uvicorn on 0.0.0.0:8000, no OOM
```

`fly proxy 8000:8000 -a yadailm-laya` is convenient for curl, but restart it
after any machine replacement. An equivalent check that does not depend on the
proxy is `fly ssh console -a yadailm-laya` and calling `localhost:8000` from
inside the machine.

Warm-up request (the first call pays the model load; later calls should be ~100 ms):

```bash
curl -sS -X POST http://127.0.0.1:8000/v1/systemone \
  -H 'Content-Type: application/json' \
  -d '{"state":"The Quran teaches forgiveness of enemies.","model":"multilingual","questions":{"q1":{"type":"score","instructions":"Rate forgiveness support.","criteria":["low","medium","high"]}}}'
```

Expected: HTTP 200, `routing.model: "multilingual"`, a `score` answer, and
`GET /health` showing `loaded: ["multilingual"]`. The verified v9 run warmed in
18.3 s from the volume and served the second call in 151 ms; laya-serve RSS was
2.10 GB with a 3.03 GB high-water mark on the 4 GB machine (no OOM).

### API wiring

Only after `/health` passes and a warm-up succeeds:

```bash
fly secrets set \
  ALLOW_LAYA=1 \
  LAYA_BASE_URL="http://yadailm-laya.internal:8000" \
  LAYA_URL="http://yadailm-laya.internal:8000" \
  LOCAL_JUDGE_ENABLED=0 \
  LAYA_TIMEOUT_MS=2500 \
  LAYA_LARGE_BATCH_TIMEOUT_MS=30000 \
  -a ilm-api
```
The large-batch threshold is the code default (`LAYA_LARGE_BATCH_QUESTION_THRESHOLD=8`); set that secret only if you change it.

Do **not** set `LAYA_COST_PER_CALL_USD`; the local sidecar is $0 and the API
defaults to 0. The API's `LAYA_SIDECAR_MODEL` defaults to `multilingual`; set it
only if the checkpoint changes. Do not enable in-process ONNX.

Verify (final observed state, 2026-12-25 UTC; pre-fix 2026-12-24 numbers are
recorded in the verification record as historical):

- `https://ilm-api.fly.dev/health` reports `laya.enabled: true`,
  `laya.mode: "sidecar"`, `guardFlags.ALLOW_LAYA: "1"`,
  `guardFlags.LOCAL_JUDGE_ENABLED: "0"`, `sidecarConfigured: true`,
  `costUsd: 0`, and `disabledReason: null`.
- `GET /api/admin/ops` with the API process's `ADMIN_TOKEN` shows the Laya card
  with `enabled: true`, `allowed: true`, `configured: true`,
  `mode: "sidecar"`, circuit closed, `consecutiveFailures: 0`, `calls: 4`,
  `success: 4`, `errors: 0`, `costUsd: 0`, `disabledReason: null`,
  `guardFlags` as above, `sidecarConfigured: true`, and
  `callsByOutcome: {success: 4, error: 0, cache_hit: 0}`. API RSS is 491 MB
  (heap 325 MB, limit 3072 MB); Jev is 0.08/2 USD (4%) and Savant 0/1 USD,
  with the caps separate.
- Trigger `POST /api/weigh` and `/api/recommendations`; Laya calls/success
  increment and latency is recorded. The 20-question `/api/weigh` (limit 3)
  returns HTTP 200 with 3 Laya calls / 3 success / 0 errors, 19.2 s
  (18.628 s Laya latency sum) on the performance-4x sidecar (commit `8d23f47`),
  final source `jev` (the hybrid escalated borderline questions to Jev after
  Laya answered the full batch), and the circuit closed with 0 consecutive
  failures. The previous 29.4 s (28.658 s) was the 30 s-budget version on
  performance-2x; the speed fix is the 4 vCPU/8 GB machine. `/api/recommendations`
  returned 200/derived with 0 Laya calls for that passage (no Laya question
  batch on that path; separate from the timeout). Small direct sidecar calls
  are ~100–151 ms. The large batch no longer times out or falls back to
  derived; the circuit is clean at 0.
- Fail-safe: point the API at a bad `LAYA_BASE_URL` (`http://127.0.0.1:9`); the
  circuit opens, one Laya call fails in 12 ms, and `/api/weigh` still returns
  HTTP 200 with `derived` in 308 ms — no 500 or event-loop stall. Restore the
  URL, restart the API, and wait out the 60 s cooldown: the circuit closes and
  the next weigh returns 200 with 3 Laya calls / 3 success / 0 errors
  (cumulative 5 / 4 / 0).
  Stopping the sidecar produces the same open-circuit/fallback path.
- Confirm `ilm-api` RSS stays ~300–500 MB (491 MB observed) and does not load
  local ONNX (`LOCAL_JUDGE_ENABLED=0`, mode `sidecar`), and that the Laya, Jev,
  and Savant caps remain separate (`JEV_DAILY_LIMIT_USD`, `SAVANT_BUDGET_USD`,
  etc. unchanged).

Rollback:

```bash
fly secrets set ALLOW_LAYA=0 -a ilm-api
fly secrets unset LAYA_BASE_URL LAYA_URL -a ilm-api
fly deploy -c apps/api/fly.toml   # or restart the API machines
```

If reverting the Laya concurrency/timeout overrides used for the large batch and
parallel fan-out, also run `fly secrets unset LAYA_MAX_CONCURRENT
LAYA_TIMEOUT_MS LAYA_LARGE_BATCH_TIMEOUT_MS -a ilm-api` and redeploy/restart.
To disable the large-batch budget fix itself, revert commit `86ddbfc`. To
revert the sidecar speed scaling, change `laya-sidecar/fly.toml` back to
`performance-2x`/`4gb`/`2cpus`, commit, deploy, warm the model, and restart
the API.

That returns the judge chain to Jev/derived. The sidecar can stay deployed or be
scaled to zero.

### Verification record (2026-12-25 UTC; pre-fix 2026-12-24 numbers historical)

- Sidecar machine `8d97970a217268`, version 10, image
  `yadailm-laya:deployment-01MANAAT4172XJGKTXXK094R57`, performance-4x
  (4 vCPU/8192 MB; 4 torch threads), 1/1 health checks
  passing, no public/Flycast IP. Logs: `laya-serve` on 0.0.0.0:8000 and
  `laya-proxy` on [::]:8000 -> 127.0.0.1:8000; no OOM. From `ilm-api`,
  `http://yadailm-laya.internal:8000/health` returns 200 with
  `loaded: ["multilingual"]`; the Fly IPv4 health check passes on 0.0.0.0:8000.
  `LAYA_API_KEY` is unset (private `.internal` only), `LAYA_HOST=0.0.0.0`,
  `LAYA_PRELOAD=0`, `LAYA_DEFAULT_MODEL=multilingual`,
  `LAYA_MAX_LOADED=1`, `LAYA_MAX_CONCURRENT=4`.
- Warm-up 18.3 s from the volume, second call 151 ms, `multilingual` loaded,
  laya-serve RSS 2.10 GB / HWM 3.03 GB on the 8 GB machine.
- API `/health` and `/api/admin/ops` Laya card: enabled true, allowed true,
  configured true, mode `sidecar`, circuit closed, consecutiveFailures 0,
  calls 4, success 4, errors 0, costUsd 0, disabledReason null,
  guardFlags `{ALLOW_LAYA:"1", LOCAL_JUDGE_ENABLED:"0"}`,
  sidecarConfigured true, callsByOutcome `{success:4, error:0, cache_hit:0}`,
  latencyMsSum 18933; API RSS 491 MB / heap 325 MB; Jev 0.08/2 USD (4%),
  Savant 0/1 USD.
- Large-batch timeout fix (commit `86ddbfc`, CI run `51693729875` success):
  `/api/weigh` (limit 3) HTTP 200, 3 Laya calls / 3 success / 0 errors, 29.4 s
  (28.658 s Laya latency sum), final source `jev` (hybrid Jev escalation;
  Laya answered the full 20-question batch), circuit closed 0,
  consecutiveFailures 0, on performance-2x. This is historical.
- Speed fix (commit `8d23f47`, CI run `51695814135` success): scaled the
  sidecar to performance-4x (4 vCPU/8192 MB), which lets torch use 4
  intra-op threads and roughly halves the large batch. `/api/weigh` (limit 3)
  now HTTP 200, 3 Laya calls / 3 success / 0 errors, 19.193 s (18.628 s Laya
  latency sum), final source `jev`, circuit closed 0, consecutiveFailures 0.
  The 29.4/28.658 s result is superseded. `/api/recommendations`: HTTP
  200/derived, 0 Laya calls for that passage (no Laya batch on that path;
  separate from the timeout). The earlier 3/2/1/12.9 s/derived residual is
  superseded.
- Fail-safe: bad `LAYA_BASE_URL` -> circuit open, 1 call / 0 success / 1 error
  / 12 ms, endpoint HTTP 200 / fallback derived / 308 ms, no 500/stall.
  Restore + restart + 60 s cooldown -> circuit closed, 3 calls / 3 success /
  0 errors (cumulative 5 / 4 / 0), endpoint 200.
- Tests: API 735 passed / 8 skipped, web 448 passed, ops-alerts 16 passed;
  typecheck, lint, build, and budget green. CI for `8d23f47` (`51695814135`)
  and `86ddbfc` (`51693729875`) is green; the docs commit adds a run.

## 7. Validation

Run from the repository root:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run budget
npm run test:integration
```

Expected: `/ops` at 30.8 KB gzipped route / 161.9 KB total; `/metrics` unauth 403 and
internal/edge/API-key 200; `/api/ops/overview` 401 unauth and 200 with an admin
session; direct `/api/admin/ops` with `OPS_ADMIN_TOKEN` returns 200 without an
edge secret; alert checker dry-run emits the expected Jev fixture alerts and the
Savant 85% fixture emits `savant-spend-50`/`savant-spend-80` once per day, with
the second run in the workflow returning an empty alert list; `/ops` HTML contains
no secret values or raw IPs/query text.

## 8. Known pre-existing Prisma drift (outside migration 29)

Migration 29 was verified against the schema with `prisma migrate deploy` on a
fresh shadow database and `prisma migrate diff`: the four 29 tables
(`jev_daily_feature_usage`, `product_usage_daily`, `laya_daily_usage`, and
`savant_daily_by_scope`) have zero diff. The full diff still reports drift on
older tables. This does not block the current additive deploy, but it makes
future `db:deploy`/schema reconciliation less predictable, so record it here
rather than auto-applying a generated cleanup migration.

Generate the exact drift with a temporary `migration_lock.toml` (the repository
does not ship one):

```bash
tmp=$(mktemp -d)
cp -r apps/api/prisma/migrations "$tmp/migrations"
printf 'provider = "postgresql"\n' > "$tmp/migrations/migration_lock.toml"
npx prisma migrate diff \
  --from-migrations "$tmp/migrations" \
  --to-schema-datamodel apps/api/prisma/schema.prisma \
  --shadow-database-url "$SHADOW_DATABASE_URL" \
  --script
rm -rf "$tmp"
```

Drifted tables observed on 2026-12-24:

| Table | Drift |
|---|---|
| `journey_nodes` | Missing FK `journey_nodes_journey_id_fkey`; `position` default missing (schema wants `0`). |
| `saved_passages` | Missing FK `saved_passages_collection_id_fkey`; indexes `saved_passages_user_created` → `saved_passages_user_id_created_at_idx` and `saved_passages_user_passage_key` → `saved_passages_user_id_passage_key_key`. |
| `passages` | Schema expects `search_vector` and `search_vector_original`; migration history does not contain them. Also `passages_search_vector_idx` and `passages_trgm_idx` are absent from the migration state. |
| `savant_daily_usage` | `updated_at` default/type drift (migration lacks the schema's `timestamp(3)` default behavior). |
| `savant_usage_events` | `created_at` type drift; `savant_usage_events_created_at_idx` absent from migration state. |
| `xlingual_terms` | `id` default, `specificity` double precision, and `created_at` type drift. |
| `free_key_counter` | `updated_at` default drift. |
| `journeys` | `updated_at` default drift. |
| `api_quota_daily` | Index renames: `api_quota_daily_license_day_idx` → `api_quota_daily_license_id_day_idx`, and `api_quota_daily_license_day_key` → `api_quota_daily_license_id_day_key`. |
| `collections` | `collections_user_name` → `collections_user_id_name_key`. |
| `journey_events` | Index renames to `user_id`-prefixed names for `user_day_kind`, `user_dedupe_key`, `user_idempotency_key`, `user_journey_kind`, and `user_passage_key`. |

Recommended handling: open a separate schema-baseline/maintenance task, take a
backup, reconcile the older migrations or introduce a baseline only after
`migrate diff` is understood, and re-run `prisma migrate deploy` on a shadow DB
before touching production. Do not fold this into the additive 29 deploy.

## 9. Alert delivery status and open scheduler check (2026-12-24)

The workflow is GitHub-Issues only and has no `OPS_ALERT_WEBHOOK_URL`
requirement. A scheduled run at `2026-12-23T23:28:48Z` on `5501afb` succeeded
after the `OPS_ADMIN_TOKEN` rotation: the live checker returned `alerts: []`,
and the issue helper printed `ops-alert: none` (no duplicate created).

The synthetic 85% dispatch passed on `fad27f6`: the first checker emitted
`savant-spend-50` and `savant-spend-80`, the second emitted an empty alert list,
and the synthetic issue step created/commented/recovered `#40` on its
run-specific test label, then cleaned it up. A separate real-label check created
`#39`, the second run commented on `#39`, and the zero-alert run recovered/closed
`#39`; no open `ops-alert` issue remained. A live non-dry dispatch on `fad27f6`
returned `alerts: []` and `ops-alert: none` with no 401/403.

Open item: as of `2026-12-24T01:58Z`, GitHub shows only the one schedule run
above and no new schedule runs after re-enabling the workflow, even though the
workflow is `active`, `OPS_ALERTS_ENABLED=true`, and manual `workflow_dispatch`
runs pass. This looks like a GitHub scheduler/enablement gap rather than the
YAML. Check the Actions tab's scheduled-workflow enablement; if it stays silent,
use manual dispatch or fix the scheduler. The workflow itself is ready to run
once scheduling resumes. The full suite remains green after the
dedupe change: API 726 passed / 8 skipped, web 448 passed, ops-alerts 16 passed.