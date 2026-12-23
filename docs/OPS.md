# Ilm operations dashboard and alerts

This page documents the private `/ops` dashboard, its data sources, the `/metrics`
access restriction, and the alert checker. It is written for the owner and for the
next engineer maintaining Ilm.

The dashboard and `/metrics` gate are live: `https://yadailm.org/ops` serves the
English dashboard, and the API is deployed at `https://ilm-api.fly.dev`. The alert
checker is a repository script; it is not scheduled until the owner configures a
webhook and a cron/scheduled workflow. Unsupported `/ar/ops` and `/he/ops` routes
return 404 with `no-store` and `noindex` headers.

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
that curls `/metrics` directly to use one of the headers above.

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

The `/ops` page is intentionally isolated: its client bundle is about 27 KB gzipped,
well below the 80 KB per-route and 200 KB total budgets.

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

## 4. Alert checker

The documented-but-unwired alerts are wired through a small Node script that uses
only the standard library. It fetches `/api/admin/ops` (or the `/ops` API) and
`/metrics` through the authenticated path, computes deltas from a small JSON
state file, and sends alerts to a Slack webhook or logs them in dry-run. It
does not add a Prometheus/Grafana dependency. Spend alerts read the SQL daily
ledger from `/api/admin/ops` for both Jev (`ledger`) and Savant
(`savant.today.costUsd` / `savant.budget.capUsd`), not per-process gauges.

Files:

- `scripts/check-ops-alerts.mjs` — checker.
- `scripts/check-ops-alerts.test.mjs` — parser/evaluator and dry-run CLI tests.

Run a dry run:

```bash
OPS_API_BASE_URL=https://ilm-api.fly.dev \
OPS_METRICS_EDGE_SECRET='<EDGE_AUTH_SECRET>' \
OPS_ADMIN_TOKEN='<ADMIN_TOKEN>' \
node scripts/check-ops-alerts.mjs --dry-run
```

With a webhook (set `OPS_ALERT_WEBHOOK_URL`; never commit it):

```bash
OPS_API_BASE_URL=https://ilm-api.fly.dev \
OPS_METRICS_EDGE_SECRET='<EDGE_AUTH_SECRET>' \
OPS_ADMIN_TOKEN='<ADMIN_TOKEN>' \
OPS_ALERT_WEBHOOK_URL='https://hooks.slack.com/services/...' \
node scripts/check-ops-alerts.mjs
```

Recommended cadence: every 5 minutes from a Fly machine cron, a GitHub Actions
scheduled workflow, or an external cron service. Use the smallest interval that
keeps the provider-error rule's 10-minute sustained window meaningful; 5 minutes
is a good default. If the checker cannot reach the API, log a failure and alert on
that separately if you have a generic heartbeat channel.

Current status: the checker is **not scheduled**. There is no host crontab or
system timer invoking it, and the repository has no workflow that runs it. Treat
it as a manual/dry-run tool until a scheduler is configured; metrics existing is
not the same as alerts firing.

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
4. **Daily spend at 50% and 80% of cap** — reads `ledger.percent` from `/api/admin/ops`;
   emits one alert per threshold per UTC day; titles “Approaching Jev daily cap.”
   The state file records which thresholds already alerted.
5. **Savant daily spend at 50% and 80% of cap** — reads `savant.today.costUsd`
   and `savant.budget.capUsd` from `/api/admin/ops` (the SQL daily ledger), and
   emits one alert per threshold per UTC day; titles
   “Approaching Savant daily cap.” Savant thresholds use a separate state key so
   they cannot collide with Jev thresholds.

Credentials: a public base URL requires both `OPS_METRICS_EDGE_SECRET` and
`OPS_ADMIN_TOKEN`; an internal `.internal`/localhost base URL needs only
`OPS_ADMIN_TOKEN` because the API trusts its internal hostname. Fixtures
(`--metrics-file` plus `--ops-file`) need neither.

State file: `.ops-alerts-state.json` (gitignored; default
`OPS_STATE_FILE`). It contains counters, a provider streak, and per-day spend
thresholds for Jev and Savant — no secrets. If the state file is lost, thresholds
once until the next successful run.

Environment variables added or documented:

- `OPS_API_BASE_URL` — API base URL for the checker (default
  `https://ilm-api.fly.dev`).
- `OPS_METRICS_EDGE_SECRET` / `OPS_ADMIN_TOKEN` — credentials for `/metrics` and
  `/api/admin/ops`; the checker requires one of them unless `--metrics-file` and
  `--ops-file` fixtures are supplied for dry runs.
- `OPS_ALERT_WEBHOOK_URL` — Slack incoming webhook URL.
- `OPS_STATE_FILE` — state path (default `.ops-alerts-state.json`).
- Optional: `FLY_API_TOKEN` and `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` are
  documented for the optional cache/traffic and machine cards. They are not
  required to run `/ops`; when absent those cards say **not connected**.

Alert JSON payload (when webhooks are used):

```json
{
  "text": "Ilm alert: <title> — <message> (<severity>)"
}
```

## 5. Manual steps the owner must do

1. **Cloudflare Access policy** (if using the preferred model): add `/ops/*` and
   `/en/ops/*` to the self-hosted application; allow only the owner email; keep
   the session duration short enough for a shared laptop.
2. **`/metrics` restriction**: if the API is exposed directly, confirm the edge
   Transform Rule sets the edge secret for `/metrics` only, or use the internal
   URL for the dashboard/checker. Verify an unauthenticated request returns 403 and
   a trusted request returns Prometheus text. Do not add a public `/metrics` route.
3. **Alert channel**: create a Slack incoming webhook (or choose an email channel
   and adapt the small payload), set `OPS_ALERT_WEBHOOK_URL`, and schedule the
   checker every 5 minutes. Use a dry run first.
4. **Optional tokens** (only if you want the Fly/Cloudflare cards populated):
   set `FLY_API_TOKEN` and `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ZONE_ID` on the
   web host. These are optional; the dashboard must degrade to **not connected**.
5. **Rollback**: remove `/ops` from the Cloudflare Access application, delete the
   `ADMIN_TOKEN`/session secret or rotate it, revert the `/metrics` gate (or stop
   calling it), and stop/delete the alert checker cron. No production config in
   this pass was changed.

## 6. Validation

Run from the repository root:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run budget
npm run test:integration
```

Expected: `/ops` at 27 KB gzipped route / 158 KB total; `/metrics` unauth 403 and
internal/edge/API-key 200; `/api/ops/overview` 401 unauth and 200 with an admin
session; alert checker dry-run emits the four expected alerts and no duplicate
per-day spend alerts; `/ops` HTML contains no secret values or raw IPs/query text.