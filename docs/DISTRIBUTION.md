# Distribution checklist: MCP, agents, and packs

The product is the free reading room; distribution is how developers and agents
find it. This is the order to work in, not a schedule.

## Ready to publish

- `ilm-mcp` 2.2.0 packages cleanly (`npm pack --dry-run` passes: README, SKILL,
  bin, package.json). The remote Streamable HTTP endpoint is
  `https://ilm-api.fly.dev/mcp`; the local bridge is `npx ilm-mcp`.
- Root `server.json` describes the MCP Registry entry (name, version, remote,
  npm package, optional `ILM_API_KEY`).
- The developers page has client guides for Claude Code, Cursor, and other MCP
  clients, plus copy-paste curl examples for search, compare, lexicon, figures,
  and weigh.
- The API now has a self-serve free key (500 calls/month) and a paid tier
  (100,000 calls/month). Publish only after the API deploy is healthy so the
  quickstart instructions match the live quotas.

## Needs an account / credential

- npm: `npm login` (or a granular token) in `packages/ilm-mcp`, then
  `npm publish`. The package is not published yet; `npm view ilm-mcp version`
  currently returns 404. Do not publish a version that is already live without
  bumping the patch/minor version.
- Official MCP Registry: publish the `server.json` through the registry's
  publisher flow/CLI. The schema and metadata are in place.
- Glama and Smithery: claim/deploy the server and add the remote URL. Their
  listings are discovery surfaces, not separate code.
- x402 payments: confirm `X402_PAY_TO`, network, facilitator, and price in the
  API environment before advertising paid tools. The free-key path must remain
  read-only and the paid-tool challenge must be live.

## Content to add next

1. A 30-second "verified citations, not prose" example: a claim, the
   `ilm_verify_citation` / `ilm_audit_text` call, and the honest result. Use a
   real example from the corpus; do not invent benchmark numbers.
2. A short benchmark methodology (query set, tools, latency, citation accuracy,
   failure modes) with results filled in after the live deploy. Publish the
   script/query set so others can reproduce it.
3. 2–3 curated study packs (figures/themes/traditions) as PDF + Markdown/
   Obsidian bundles. The $9 checkout exists; the bundles still need curation
   and a fulfillment note. A Class Pass ($149/quarter, recurring, up to 30
   seats/quarter) is the same content with a class code.
4. A one-page "free key vs paid key vs x402" table for developers, linking to
   `/pricing` and `/developers`.

## Metrics after deploy

- `license_free_issued` and free-key activation rate.
- Checkout clicks by tier (scholar monthly/annual, API, pack, class).
- `license_paid_issued`, key → first call → paid upgrade, monthly quota usage.
- `quota_exceeded` by daily/monthly and by read-only vs Savant bucket; 429
  responses by tier and quota kind.
- Savant quota exhaustion, x402 pay-per-call challenges, and Scholar
  upsell/checkout attempts.
- Class Pass inquiries and codes issued; pack orders.
- Workspace export/backup counts and PWA install acceptance/installed counts.
- Anonymous vs keyed MCP calls and paid-tool x402 challenges.

Do not add third-party analytics or identity; the existing counters are
aggregate and identifier-free.