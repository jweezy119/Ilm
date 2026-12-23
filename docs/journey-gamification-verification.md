# Journey gamification + passage-of-day verification

## Migration

Additive migration: `apps/api/prisma/migrations/27_journey_gamification/migration.sql`.

- `journey_events`: unique `(user_id, dedupe_key)` and `(user_id, idempotency_key)`;
  indexes on `(user_id, day, kind)`, `(user_id, journey_id, kind)`,
  `(user_id, passage_key)`.
- `journey_shares`: unique `token_hash`, index on `journey_id`, `revoked_at`.
- Existing journeys, nodes, entitlements, and workspace exports are untouched.

Apply with:

```bash
npm run db:deploy -w @ilm/api
```

or `DATABASE_URL=... prisma migrate deploy`. For a local dev database,
`npm run db:migrate -w @ilm/api` creates/reverts the dev migration.

Fresh and existing-DB checks: run `prisma migrate deploy` against a fresh
database and against a database that already has the `journeys`/`journey_nodes`
tables, then exercise one stop, one check, one takeaway, and a retry with a new
idempotency key. The ledger must show one row per natural act and no second XP.

Verified on 2026-12-22: migration 27 applied cleanly to a fresh database and to
a database that had already applied migrations 1-26. Both databases contain
`journey_events`, `journey_nodes`, and `journey_shares`, with the expected
unique constraints and indexes. The ledger tests cover stop, check, takeaway,
and journey-complete dedupe with both a new idempotency key and a retry.

## Origin / CSRF

- Journey writes require `Content-Type: application/json` (415 otherwise);
  form-encoded and `text/plain` writes are rejected.
- `Origin` must be in `ALLOWED_ORIGINS`. Production defaults are the canonical
  origins only (`https://yadailm.org`, `https://www.yadailm.org`); localhost is
  a development default and is not allowed in production. An explicit empty
  allow list denies every origin rather than falling back to localhost.
- `Origin: null` and untrusted origins return 403. A cookie-authenticated
  state-changing request without `Origin` returns 403; cookie-less non-browser
  clients (curl/MCP) remain allowed.
- Missing `Origin` is allowed only for non-browser clients without a cookie.
- Library cookies are `HttpOnly`, `SameSite=Lax`, `Secure` in production.

## No-store

Root hook covers `/api/journeys*`, `/api/gamification*`, `/api/users/*/weights`,
`/api/license/me`, `/api/workspace/export`, `/api/savant/quota`, `/api/library`,
and `/api/saved`. Verify with `curl -D -` and Cloudflare `cf-cache-status: DYNAMIC`.

## Landing HTML

`/en`, `/ar`, and `/he` are ISR with `revalidate = 60`. The response must carry
`Cache-Control: public, s-maxage=60, stale-while-revalidate=60`; a
multi-year `stale-while-revalidate` would let an edge serve yesterday's passage
past UTC midnight. `next.config.js` sets `expireTime: 60` so Next's default
one-year window is clamped. The middleware also stamps the header explicitly.
Do not add an edge Cache Rule with an Edge TTL longer than 60 seconds for these
paths; if the edge must use a longer TTL, purge `/en`, `/ar`, and `/he` at UTC
midnight instead. Verify with `curl -sI` and check `cf-cache-status` after
midnight: a fresh `MISS`/`STALE` is expected, while a `HIT` after the UTC day
boundary means the edge TTL is too long.

## Live API regression (2026-12-23)

The advisory-lock query in `recordJourneyEvent` interpolated the user, day and
kind as three template expressions, which Prisma rendered as `$1:$2:$3`.
Postgres rejects that colon (`42601`), so every journey stop returned 500.
The lock key is now built as one string and bound once. A unit assertion
checks that the lock query has exactly one bind parameter.

Live smoke against the running API: created a journey, added
`quran:1:1:1` and `torah:Genesis:1:1`, recorded a quran stop (10 XP), answered
the quran tradition-link check as `ot` correctly (15 XP, total 25), resent the
same check idempotency key (duplicate, 0 XP), and deleted the journey. The API
default heap is 512 MB (the Fly production value); the former 320 default OOMs
during tsx startup. Final gates: 23/23 Playwright, 702 API, 430 web unit tests.
