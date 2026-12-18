# Ilm security model and hardening notes

This is a working threat model and operations checklist for the Ilm app
(`apps/api`, `apps/web`, the MCP server, Square licensing, and the anonymous
library). It is written to be checked, not just read: every row below points at
code or a command that can verify it.

The short version: Ilm has no accounts, no passwords, and no login for readers.
That removes the largest class of account-takeover attacks. It also means a
reader's library is protected by an opaque cookie and by database ownership
checks, not by authentication. The security work is therefore mostly about
keeping that cookie from becoming a portable credential, keeping paid
metering honest, and keeping the public corpus and LLM tools from becoming an
abuse or cost channel.

## Trust boundaries

| Boundary | Who is here | What they can do |
| --- | --- | --- |
| Public web | Anyone | Read the corpus, search, create journeys locally, call read-only APIs |
| Anonymous reader | Anyone with a cookie or IP | Use the library and share links; get a small Savant allowance per device/IP |
| Keyed client | Someone with an API/license key | Use the keyed toolset and quotas; keys are bearer credentials |
| Admin | A human with `ADMIN_TOKEN` | Mint/revoke licenses, run reindex, inspect usage |
| Square webhooks | Square, verified by HMAC | Change license entitlement state |
| LLM providers | SubQ/Typesafe/OpenRouter/OpenAI | Receive prompts and corpus excerpts; return text |

There is no user table, no session table, and no password hash. The anonymous
cookie (`ilm_uid`) is a UUID that selects that reader's rows in Postgres. A
valid cookie is effectively a bearer credential for that reader's library. It
is not tied to a device attestation, and it is not encrypted in the database
beyond normal database access controls.

## Controls that are actually in place

### Identity and tenant isolation

- Library ids are validated as UUIDs before they are used in a query; malformed
  cookies are replaced, not passed through
  (`apps/api/src/services/library.ts`, `resolveIdentity`).
- Saved passages store a passage key, not a copy of the text; the text is still
  owned by the corpus.
- Collections, saved passages, journeys, and weights are scoped by `userId` in
  the query or in an ownership check. A collection id supplied with a save is
  now checked against the caller before the save is attached
  (`savePassage` in `apps/api/src/services/library.ts`; 404 route error in
  `apps/api/src/routes/library.ts`).
- Journey writes go through `ownedJourney`; cross-user ids should not be able to
  modify another reader's graph.
- The anonymous id is issued by the API, not by web middleware; that avoids two
  cookie mechanisms with different cache/rewrite behavior.

### Secrets and transport

- Server secrets are expected in environment/Fly secrets, not in the repository.
  `ADMIN_TOKEN`, `SQUARE_WEBHOOK_*`, `SQUARE_API_SECRET`, LLM keys, and the
  Postgres password are all deployment secrets.
- `SAVANT_QUOTA_SECRET` is now required in practice: the service uses it, or
  `ADMIN_TOKEN`, or an ephemeral per-process random value. The old published
  fallback is gone. If neither secret is configured the process logs a warning;
  quotas can then reset on restart and will not match across instances.
  (`apps/api/src/services/savant-quota.ts`).
- Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production; the path is
  `/` and no domain is pinned.
- Helmet on the API and security headers on the web include HSTS, a restrictive
  frame policy (`/embed` is the deliberate exception), `nosniff`, and a CSP.
  The web also refuses to build without a real site URL and contact email.
- CORS is allowlist-based. `*` with credentials is not allowed; the API returns
  JSON errors without stack traces in production.

### Abuse, metering, and cost

- Global and per-route rate limits apply to reads, audits, saves, claims, and
  MCP calls. Body limits are explicit (for example 64 KiB for audit, 256 KiB
  for MCP, 512 KiB for workspace import).
- Savant deep reads are metered per subject in Postgres, with a global dollar
  budget per process. The allowance is checked before the result cache, and a
  cache hit still consumes the allowance, so replaying an expensive query after
  exhaustion no longer gets a free answer
  (`runSavantDeepRead` in `apps/api/src/services/savant-deep-read.ts`).
- MCP quota is enforced per license/day/month with a short in-process cache. It
  is documented as soft: concurrent requests or a restart can overshoot the
  cap slightly. The DB is the source of truth, but the reservation is not a
  single atomic database operation.
- The MCP `ilm_weigh` tool has judge budgets and the search path has a bounded
  judge budget. The Savant global budget is a per-process circuit breaker.
- `/api/mcp` and `/api/savant/deep-read` cap input size and output complexity;
  the deep read also validates every passage key against the loaded canon and
  drops hallucinated keys.

### Payments and webhooks

- License keys are hashed at rest; only a prefix is shown in the UI. A key is
  looked up by its hash (so a database leak does not hand over the keys) and
  checked for expiry/status.
- Claims require both a Square subscription id and the customer email. The
  webhook signature is verified with the Square webhook URL and secret; malformed
  or unsigned events are rejected before any write.
- License state changes are idempotent enough for repeated webhook delivery:
  entitlement is derived from the subscription status and dates. A revocation
  clears the in-process key cache so the next request rejects the key.
- The admin console no longer puts `ADMIN_TOKEN` in the browser. `/api/admin/login`
  verifies the token server-side and sets an HttpOnly, SameSite=Strict, signed
  8-hour cookie; `/api/admin/*` is handled by web route handlers that verify the
  cookie and add the token server-side. The token stays in the web/server
  environment.
- Read-only MCP calls reserve against an atomic `mcp_quota` row with a
  conditional increment and UTC rollover reset, so concurrent calls cannot both
  take the last slot. `mcp_usage_daily` remains the audit/reporting rows.

### Availability and data

- The API refuses to start if migrations fail; schema changes ship with the code
  that needs them.
- `/health` is liveness; `/health` plus a DB watchdog is configured in Fly so a
  hung database can restart the machine.
- `deploy/backup.sh` dumps the local Compose database and keeps 14 days. For a
  hosted/managed database, use the provider's automated backups and point-in-time
  recovery; keep copies off the host and test a restore.
- Deployments are gated on a green CI run for the pushed SHA
  (`.github/workflows/ci.yml`), which runs typecheck, lint, tests, build, budget
  checks, and Playwright smoke.

## Findings fixed in this pass

1. **Cross-tenant save via collection id.** `savePassage` accepted any collection
   id and attached the caller's saved passage to it. It now loads the collection
   and requires `collection.userId === userId`; a foreign id returns 404. Added
   a static regression test in `apps/api/test/library.test.ts`.
2. **Savant cache quota bypass.** A cached deep read was returned before the
   allowance check, so an exhausted reader could replay a query and get the
   expensive answer for free. The check now runs before the cache, and a cache
   hit consumes the allowance; a failed consumption is treated as exhausted.
   `apps/api/test/savant-deep-read.test.ts` covers both the cache-hit charge and
   the pre-cache refusal.
3. **Notes in share links by default.** Journey share links included every
   reader's notes. They now omit notes unless `includeNotes: true` is passed;
   the UI hint still says notes are omitted. Markdown export still includes
   notes locally. `apps/web/src/lib/journey-export.test.ts` covers the default,
   the opt-in, long notes, and QR-safe fallback.
4. **Silent 240-character note truncation in share tokens.** The share encoder
   capped notes at 240 characters even though the journey limit is 2000. It now
   caps at `JOURNEY_LIMITS.noteLength`; the URL length check decides whether to
   drop notes.
5. **Math.random id fallback.** Library ids could fall back to `Math.random`.
   They now use `randomUUID` from Node's crypto. Added a static test.
6. **Published Savant quota secret fallback.** Removed `ilm-savant-quota-v1`.
   A missing secret now uses an ephemeral random value and warns; set
   `SAVANT_QUOTA_SECRET` in production.
7. **Basic-auth timing side channel and fail-open misconfiguration.** The web
   middleware now uses a constant-time byte loop (Edge-runtime safe), and setting
   only one of `ILM_BASIC_USER`/`ILM_BASIC_PASS` returns 401 instead of silently
   disabling the gate. `apps/web/src/lib/basic-auth.test.ts` covers the source
   wiring.
8. **Activation dropped collections and journeys.** The license activation path
   copied only saved passages, so a reader activating a key on a new device
   could lose collections/journeys that existed only under the old anonymous
   id. It now exports the full local workspace and imports it into the license
   workspace through the same importer used by JSON backup/restore.
   `apps/api/test/licenses.test.ts` guards the merge. Export/import now share
   one limit contract (200 collections, 5,000 passages, 200 journeys, 1,000
   nodes per journey); import reports any overflow in `truncated` and the UI
   surfaces it instead of dropping items silently.
9. **Admin token was in browser storage.** The console now has a dedicated
   `/api/admin/login` that verifies `ADMIN_TOKEN` server-side and sets an
   HttpOnly, SameSite=Strict, signed 8-hour cookie; `/api/admin/*` is handled by
   web route handlers that add the token server-side. The token is no longer in
   sessionStorage or request headers. `apps/web/src/lib/admin-session.test.ts`
   and the login route test cover signing, tampering, expiry, and cookie flags.
10. **Free key issuance was only per-IP rate limited.** A global per-UTC-day
   cap (`FREE_KEY_DAILY_CAP`, default 500) now bounds botnet key farming in
   addition to the per-IP limit. The counter is incremented in the same
   transaction as the license insert, with a conditional UPDATE, so concurrent
   requests cannot both pass the last slot and a failed mint does not leak a
   slot. Verified against PostgreSQL: 20 concurrent requests with a cap of 3
   produced exactly 3 keys and 17 `FREE_KEY_CAP` rejections.

## Re-running the concurrency checks

The unit suite uses mocks. The atomicity guarantees are backed by two
integration tests that need a real PostgreSQL database (the Docker container
used during this pass was `postgres:16-alpine` on port 5435):

```bash
docker run -d --name ilm-security-test \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=ilm_test \
  -p 5435:5432 postgres:16-alpine

cd apps/api
DATABASE_URL='postgresql://test:test@localhost:5435/ilm_test' INTEGRATION=1 \
  npx vitest run test/mcp-usage.integration.test.ts test/free-key.integration.test.ts
```

The MCP test asserts 10/50 allowed for a 10/day cap and 7/50 for a 7/month cap,
plus rollover reset. The free-key test asserts 3/20 allowed for a cap of 3.
Point `DATABASE_URL` at a disposable database; the free-key test truncates
`free_key_counter`.

## Residual risks and environment checks

These are the things a real deployment should decide explicitly. None of them
are hypothetical; several are consequences of the product choice (no accounts,
anonymous cookie, LLM costs, single-machine Fly setup).

1. **MCP quota store availability.** Read-only MCP calls now reserve against
   an atomic `mcp_quota` row with a conditional increment and rollover reset,
   so concurrent calls cannot both take the last slot. Verified against a real
   PostgreSQL 16 instance: 50 concurrent calls against a 10/day cap produced
   exactly 10 allowed and 40 daily rejections; a 7/month cap produced exactly
   7 allowed. If the quota database is unavailable the caller fails open (the
   documented availability preference); a missing quota table is treated as a
   migration fault and fails closed. Alert on quota-store errors. Savant still
   has a separate meter and per-process budget backstop.
2. **License key cache is per process.** `revokeLicense` clears the cache on the
   instance that handled the request. With multiple API instances, other
   instances can keep using a revoked key until their cache entry expires (the
   TTL is short, but it is not instant). Use one API instance or add a shared
   revocation version/Redis entry if that window matters.
3. **Savant and judge budgets are per process.** `SAVANT_BUDGET_USD` and the
   judge budget reset on restart and multiply if you run multiple API
   instances. Set per-instance budgets to the global limit divided by the
   expected instance count, or move budget tracking to the database. The
   documented Fly config uses one API machine. `/health` includes an `ha`
   readiness report; `EXPECTED_API_INSTANCES > 1` lists these blockers rather
   than reporting HA-ready.
4. **Admin cookie theft / session revocation.** The console now uses an
   HttpOnly, SameSite=Strict, 8-hour signed cookie; the browser never holds
   `ADMIN_TOKEN`. A stolen cookie is still admin until it expires, and logout
   only clears that browser. Rotating `ADMIN_SESSION_SECRET` (or deploying with
   a new secret) invalidates all sessions immediately. Keep the admin route
   off public indexes, use a strict CSP, and avoid third-party scripts there.
   The optional `ADMIN_ALLOWED_IPS` allowlist adds a source-IP gate; leave it
   unset if no trustworthy proxy overwrites `X-Forwarded-For`, and remember
   malformed values fail closed. The login attempt limiter is in-memory per
   web instance; behind multiple web instances, put login brute-force
   protection at the edge or in shared storage.
5. **No account recovery and no device binding.** A lost cookie loses the
   library. A shared device shares it. There is no password, MFA, or SSO for
   readers. This is deliberate, but it is not a secure account system.
6. **Free developer keys can still be farmed within the global cap.**
   `/api/license/dev-free` now has a per-IP rate limit and a global per-UTC-day
   cap (`FREE_KEY_DAILY_CAP`, default 500), but a botnet can still mint up to
   that cap and each key is a cheap read-only tier. If abuse appears, add
   CAPTCHA, email/invite gating, or a lower cap; the global cap is the hard
   backstop, not a fraud solution.
7. **Claim enumeration.** The claim endpoint returns different messages for a
   bad subscription id and an email mismatch. It is rate limited per IP/key, but
   a botnet can still probe. A generic error plus a CAPTCHA would reduce
   enumeration at some cost to support clarity.
8. **Single-machine Fly setup.** The current API and web configs run one machine
   each (`min_machines_running = 1`). Fly restarts and health checks handle a
   dead machine, but a single machine is not active-active. The API also mounts
   a volume for caches; scaling to multiple API machines would need shared or
   external cache storage and per-instance budget decisions.
9. **Backups are not automatically restored.** A dump is only useful if a restore
   has been rehearsed. Test the full path: empty database, restore dump, run
   migrations/health, verify a few passage counts and a known journey. Store
   backups encrypted and off the app host.
10. **Network and DNS are part of the security boundary.** Use TLS everywhere,
    keep the database off the public internet, restrict SSH, put the web behind
    Cloudflare/YOUR CDN/WAF if you want bot mitigation, and do not expose the
    API directly unless you intend to. `TRUST_PROXY=1` only when the API is
    reachable solely through a proxy; otherwise `X-Forwarded-For` is spoofable.
11. **Secret rotation.** Rotate `ADMIN_TOKEN`, LLM keys, Square webhook secret,
    and the Postgres password on a schedule or after any exposure. Rotating the
    LLM key may require updating provider-side allowlists; rotating
    `SAVANT_QUOTA_SECRET` changes subject hashes and resets anonymous quota
    history, so plan it with that in mind.

## Recommended operational hardening

Before relying on this for paid use:

- [ ] Set `SAVANT_QUOTA_SECRET` and `ADMIN_TOKEN` to high-entropy values
      (`openssl rand -hex 32`); keep them in Fly secrets, not the repo.
- [ ] Confirm `CORS_ORIGIN` contains only the exact public origins; do not add
      wildcard entries with credentials.
- [ ] Confirm the API is not directly reachable without TLS; set `TRUST_PROXY`
      only behind the proxy.
- [ ] Confirm the database is managed/private, has automated backups and PITR
      if available, and that the app user has only the privileges it needs.
- [ ] Run a restore drill and write down the RTO/RPO you actually achieved.
- [ ] Add alerting for 5xx spikes, 429 spikes, quota exhaustion, unexpected
      license state changes, webhook signature failures, and deploy health
      failures. Keep logs free of secrets and full request bodies where they
      contain personal data.
- [ ] Add dependency scanning (`npm audit`/Dependabot/OSV) and keep CI green;
      review lockfile changes from bots.
- [ ] Put branch protection on `master`, require review for security-sensitive
      changes, and keep the CI deploy gate.
- [ ] Add a synthetic abuse test to staging: free-key farming, quota replay,
      collection-id guessing, share-link leakage, webhook replay, and large
      bodies. Run it against rate limits and quota behavior, not just happy paths.
- [ ] Consider a global cap or CAPTCHA on free-key issuance and license claims
      if you see botnet traffic.
- [ ] Decide the HA shape: one API machine (simplest, current) vs. two API
      machines (needs cache/budget/revocation design) plus two web machines and
      a managed database. Do not scale the API without reading residual risks
      2 and 3 first.

## AI-assisted security: what to use it for, and what not to

AI can help with the parts of this that are repetitive and pattern-heavy, but
it should not replace deterministic controls or human accountability.

Useful uses:

- **Code and configuration review.** Ask an agent to compare the implementation
  against this document, enumerate new endpoints, check ownership checks, and
  propose tests. Treat its output as a review draft, not a verdict.
- **Dependency and supply-chain triage.** Use SBOM/dependency scanning, then an
  LLM to explain whether a flagged transitive dependency is reachable and what
  the upgrade actually changes. Keep the scanner and lockfile as the source of
  truth.
- **Log and trace review.** Feed structured, redacted events (route, status,
  latency, quota bucket, license tier, error class) to a model looking for
  anomalies: spikes in 429/5xx, claims from many IPs, admin token use, webhook
  failures. Do not feed raw prompts, secrets, or full personal data unless the
  pipeline is explicitly designed for it.
- **Red-teaming the LLM surface.** Test prompt injection through corpus text,
  user queries, journey names/notes, and MCP tool output. Check that model
  output cannot change the tool allowlist, spend limit, or authorization. The
  current design uses fixed tool schemas, validates passage keys, and filters
  model-supplied keys; keep those checks.
- **Synthetic abuse tests.** Use a scripted agent to try the residual-risk cases
  above against staging. This is more valuable than asking a model "is this
  secure?"
- **Drafting runbooks.** Use AI to write the restore/rotate/revoke runbooks, then
  have a human execute them in a drill.

Guardrails:

- Treat model output as untrusted input. It can contain instructions; it must
  not be trusted for authorization, key minting, webhook verification, or
  database writes.
- Never send secrets, credentials, or unnecessary personal data to a model.
  Use per-deployment provider keys and separate environments.
- Keep the model behind the same quotas, rate limits, body limits, and audit
  logs as the rest of the API.
- Prefer structured outputs and deterministic post-validation (schema,
  allowlisted passage keys, provenance, cost caps) over "the model says it is
  safe."
- Use a human for admin actions, key issuance/revocation, restores, and any
  irreversible change. Log who did what, when, and from where.
- Evaluate AI review against false positives/negatives; a reviewer that misses a
  real cross-tenant write is worse than a noisy one that gets fixed.

## Redundant and recoverable setup

Current single-machine shape: one API machine, one web machine, one database
(whatever `DATABASE_URL` points to), plus a cache volume on the API. This gives
restart/health-failover and backups, not active-active redundancy.

A stronger shape, in order of value:

1. **Managed Postgres with automated backups and PITR**, private networking, and
   a tested restore. This is the highest-value redundancy because the corpus and
   all library/license state live there.
2. **Two web machines** behind the same load balancer/DNS. The web app is
   stateless; this is low-risk.
3. **Two API machines** only if you accept/change these: in-process caches and
   budgets are per instance; license key cache and MCP quota cache are per
   instance; the API volume is per machine. Move shared caches/budget state to
   Redis/DB or object storage, and divide per-instance budgets. Otherwise you
   get two quota budgets and slower revocation, not redundancy.
4. **Health checks that check the database**, not just the process. The Fly
   config already has a DB watchdog; keep it and alert on repeated failures.
5. **Backups off the host, encrypted, with a restore drill.** For the Compose
   setup, `deploy/backup.sh` writes dumps locally; schedule it and copy the
   output to object storage with retention. For managed Postgres, use provider
   backups/PITR and test that a point-in-time restore works.
6. **Rollback plan.** Keep the previous image/revision, know the migration
   rollback story (or design forward-only migrations), and test a bad deploy in
   staging. The deploy gate should block on a failing CI run, not just a green
   build.
7. **Failure domains.** Separate API/web/database hosts or managed services; put
   the database in a different failure domain from the app; use DNS/load
   balancing health checks; document what happens when the cache volume is
   unavailable (the API should degrade, not corrupt state).

The current app is designed to work without AI keys (local fallbacks), which is
a resilience feature: a provider outage does not take the whole site down, only
the semantic features degrade. Keep that property when adding AI monitoring;
do not make the monitoring path a hard dependency for the site.
