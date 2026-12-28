# Cloudflare bypass for personalized / state-changing Ilm routes

The API emits `Cache-Control: private, no-store` for these paths at the root
level (`isPersonalizedApiPath` in `apps/api/src/lib/security.ts`). Cloudflare
must also bypass cache and, where required, the challenge/WAF for these routes.

Add exact bypass rules for:

- `/api/journeys/*` — including `/api/journeys/:id/progress`, `/stops`,
  `/checks`, `/share`, `/order`
- `/api/gamification/*`
- `/api/users/*/weights`
- `/api/license/me`
- `/api/workspace/export`
- `/api/savant/quota`
- `/api/library`
- `/api/saved`
- `/api/search/suggest` — autocomplete is served from the API's server-memory
  cache only (`Cache-Control: private, no-store`); it must never be edge-cached
  even though responses are not personalized.

Do not add a broad wildcard bypass for all `/api/*`; public search/passage
routes should keep their normal cache behavior.

## curl verification

```bash
# Should show DYNAMIC or no-store, not HIT, for a logged-in cookie/API key.
curl -sS -D - -o /dev/null \
  -H 'Origin: https://yadailm.org' \
  -H 'Content-Type: application/json' \
  -H 'Cookie: ilm_uid=<uuid>' \
  https://api.yadailm.org/api/journeys/<id>/progress

curl -sS -D - -o /dev/null \
  -H 'Origin: https://yadailm.org' \
  -H 'Content-Type: application/json' \
  -H 'X-API-Key: <license-key>' \
  https://api.yadailm.org/api/license/me
```

Expected headers: `cache-control: private, no-store` and `cf-cache-status:
DYNAMIC` (or no `cf-cache-status` / a bypass HIT from a cache that is not used
for these paths). A `HIT` means the bypass rule is not active.

## Environment

Set `ALLOWED_ORIGINS` on the API to the production web origins, comma-separated,
including any preview origin used by the browser. In production the default is
the two canonical origins only; `http://localhost:3000` is a development default
and must not be present in production. An explicit empty allow list denies every
origin. Example:

```bash
ALLOWED_ORIGINS=https://yadailm.org,https://www.yadailm.org
```

Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production. State-changing
journey writes require `Content-Type: application/json`, a trusted `Origin`, and
reject `Origin: null`. Form-encoded and `text/plain` writes are rejected with
415.

## Landing HTML (`/en`, `/ar`, `/he`)

The landing pages are ISR with `revalidate = 60`; the origin response should be
`Cache-Control: public, s-maxage=60, stale-while-revalidate=60`. Do not let a
Cache Rule give these paths a multi-year Edge TTL: that can serve yesterday's
passage past UTC midnight. Prefer an edge TTL of 60 seconds or shorter; if the
edge must cache longer, purge `/en`, `/ar`, and `/he` at UTC midnight instead.
Check `cf-cache-status` just after the UTC boundary: `MISS`/`STALE` is expected,
while a `HIT` after midnight indicates a stale edge TTL.

Do not add `/en`, `/ar`, or `/he` to the personalized-API bypass list above;
they are public pages. Their freshness requirement is the 60-second ISR/origin
header, not `no-store`.
