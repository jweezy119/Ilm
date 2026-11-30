# Ilm (علم) — Sacred Text Comparison

> **Ilm** (Arabic: علم) means *knowledge, understanding, learning*. Ilm searches,
> compares, and traces themes across six sacred corpora, and explains every
> connection it draws as a **weighted score and primary-source citation** rather
> than generated commentary.

**Live app:** <https://ilm-web.fly.dev> (custom domain `ilm.pabandi.com` pending
DNS) · API health: <https://ilm-api.fly.dev/health> · License:
[AGPL-3.0](./LICENSE) · Support the hosting via `/en/support`.

The repository is a small monorepo:

| Package | What it is |
| --- | --- |
| `apps/web` | Next.js 16 App Router frontend (English, Arabic RTL, Hebrew RTL) |
| `apps/api` | Fastify API: search, comparison, journeys, recommendations, theme exploration |
| `packages/shared` | Zod schemas and types shared by both |

Postgres is the only datastore. Full-text search and retrieval run **in the
database**; an in-process Orama index is still available as an alternative, and
the local dev config uses a compact in-process engine. The semantic layer calls
**Jev** (TypeSafe's System One model) over HTTP, with a deterministic fallback
when no key is configured. There is no Meilisearch, Qdrant, or Redis to run.

---

## Quick start

```bash
npm install

# 1. Postgres (mapped to 5433 so it does not collide with a Postgres on 5432)
docker run -d --rm --name ilm-postgres \
  -e POSTGRES_DB=ilm -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
  -p 5433:5432 -v ilm_postgres_data:/var/lib/postgresql/data \
  --health-cmd "pg_isready -U postgres -d ilm" --health-interval 5s --health-retries 10 \
  postgres:16-alpine

# 2. Configure. Optional: every value can come from the environment instead, which
#    is how it works on a host. A .env file is only a local convenience.
cp apps/api/.env.example apps/api/.env

# 3. Schema
npm run db:deploy            # prisma migrate deploy

# 4. Text (~46,000 passages, roughly 40 minutes)
npm run ingest               # the five scriptures
npm run ingest-enoch         # the Book of Enoch
npm run index-original-text  # Arabic, Hebrew and Greek search vectors
npm run index

# 5. Run
npm run dev
```

> **Note:** `index-original-text` is not optional. It fills `search_vector_original`,
> which nothing else fills; until it runs that column is NULL on every row and the
> ranking expression sums with a NULL operand, so every relevance score is 0 and an
> ordinary English search returns nothing. See [DEPLOY.md](./DEPLOY.md).

Then open <http://localhost:3000>. The API is on <http://localhost:4000>; check
<http://localhost:4000/health> for its status.

### AI credentials are optional

The app runs fully without them. Every Jev-backed feature has a deterministic
local fallback, and the UI labels which one produced each number.

| Variable | Unset behaviour |
| --- | --- |
| `TYPESAFE_API_KEY` | Search is not re-ranked by meaning, cross-references are found by keyword overlap, and themes, alignments and search intent fall back to local scoring. `/health` reports `jev.configured: false` and the UI says "literal ranking". |
| `OPENROUTER_API_KEY` / `OPENAI_API_KEY` | Vector similarity is skipped; candidate ranking uses lexical overlap only. |

Add the keys to `apps/api/.env` and restart to switch both on. No code change
and no re-ingestion required.

---

## Corpus

| Text | Language | Structure | Passages | Source |
| --- | --- | --- | --- | --- |
| Quran | Arabic + English | 114 surahs | 6,236 | api.quran.com (Sahih International, Pickthall, Yusuf Ali) |
| Old Testament | English (KJV) | 39 books | 23,145 | thiagobodruk/bible bulk KJV |
| New Testament | English (KJV) | 27 books | 7,957 | thiagobodruk/bible bulk KJV |
| Torah | Hebrew + English | 5 books | 5,846 | Sefaria |
| Talmud | Aramaic + Hebrew + English | 38 tractates (Mishnah) | 2,269 | Sefaria |
| Book of Enoch | English (R.H. Charles) | 108 chapters | 1,011 | `apps/api/data/enoch.json` |
| **Total** | | | **46,464** | |

Two honest limitations, both by design rather than omission:

- **The OT and NT carry no original-language text.** The bulk KJV source is
  English only, so `originalText` is empty rather than fabricated. Reading
  direction and translation for those two are handled correctly regardless.
- **The Talmud is the Mishnah only.** Sefaria's Gemara is organised by folio
  rather than chapter-and-verse, which does not fit this passage model. One
  tractate (Kerisos) has no Mishnah under any title spelling Sefaria accepts and
  is skipped with a warning.

### Passage keys

Every passage has a canonical key, used in URLs and in the `keys` query
parameter for shared comparisons:

```
textId:book:chapter:verse
```

For example `quran:2:1:255` (Ayat al-Kursi), `ot:Proverbs:3:19`,
`torah:Genesis:14:19`, `talmud:Berakhot:1:1`.

---

## Journeys & Gamified Study

Ilm lets readers assemble and walk their own cross-tradition **Journeys** (`/journeys`)
without ever generating commentary:

- **One-click Concept Starter Journeys**: Pick a curated concept (*Creation*,
  *Truth*, *Giving*, *Marriage*, *Neighbour*, *Prayer*, *Patience*, *Law*,
  *Death*, etc.) to launch a balanced multi-tradition walk assembled live from
  scored passages across corpora (`GET /api/topics` + `GET /api/themes/:theme/journey`).
- **Guided Walk & Graph Views**: Switch between a focused step-by-step **Walk**
  mode (with keyboard navigation, inline audio playback, and detected database
  relations) and the interactive **Graph & Map** view (showing typed edges:
  `quotation`, `allusion`, `alignment`, and `shared-theme` with `jev` / `derived`
  provenance).
- **Fact-Based Discovery Checks & Personal Takeaways**: In **Gamified Mode**
  (toggleable to quiet **Scholarly Mode** from `/journeys` or `/settings`), each
  stop offers a deterministic observation check built strictly from database
  facts and provenance, plus a **Your own understanding** note saved to Postgres
  so readers form their own conclusions.
- **Fast Local Progress**: Explorer tiers, XP, daily reading streaks, traditions
  explored, and milestone badges are stored in `localStorage` for instant `<1ms`
  feedback and offline support, while journeys and personal notes persist in
  Postgres.

---

## How scoring works

Recommendations are ranked, never written. Three stages:

1. **Retrieve.** Candidates come from passages sharing the source's scored
   themes, capped per corpus, plus lexical neighbours. Retrieval queries Postgres
   rather than the search index: ranking index hits by verse order systematically
   favours the start of whichever corpus carries the theme.
2. **Prefilter.** A local lexical score (themes, significant terms, proper nouns,
   embeddings when available) ranks the pool. The shortlist is then interleaved
   across corpora, because a lexical measure almost always scores the source's
   own text highest and would otherwise hand the model a list of near-duplicates.
3. **Judge.** Jev scores each shortlisted pair across five dimensions —
   thematic, linguistic, historical, narrative, theological — in a **single**
   request per recommendation call. The composite is a weighted sum computed in
   code, so changing a weight slider re-ranks instantly without new inference.

Each dimension is normalised to 0–1. The response carries `source: 'jev'` or
`source: 'derived'`, and the UI shows which.

### Search

Search is two steps, and both are optional accelerants rather than requirements.

1. **Full-text retrieval.** Orama tokenises and matches, which means a multi-word
   query matches any of its words. A coverage pass then measures what fraction of
   the query's meaningful words each passage actually contains and discounts the
   rest. Without this, `"divine compassion for the humble"` returns 41,247
   passages, because tens of thousands of them contain "humble".
2. **Jev re-ranking.** One request scores every shortlisted passage against the
   query with a Noul, and adds a second corpus-level Noul answering whether the
   passages address the query *at all*. That second question is what lets the app
   say **"these texts do not address this"** instead of returning the five
   least-bad matches — a real answer rather than a failed search.

The two scores are blended (75% semantic, 25% full text) so a passage that
literally contains your words stays reachable. Set `semantic: false` on
`POST /api/search` to skip the extra request.

When literal recall is thin, a **Choice** question names the theme the query
reaches for, and the query is widened with that theme's vocabulary. Jev picks
from the closed taxonomy rather than inventing synonyms, which keeps the answer
usable as code.

### Cross-references

`detectCrossReferences` used to be reachable only from the indexing script, so the
cross-reference section of a passage could never populate. It now runs on the
first request for a passage and is stored, so later reads are a plain query. A
Noul gates each candidate, a Choice types the connection, and a Score grades its
strength — all in one request.

### Semantic density

Scored once per passage at index time and stored on the passage. Search uses it as
a small tie-breaker between passages full-text scored alike: a denser passage is
not automatically the right answer, only the more substantive one.

### Jev primitives in use

| Primitive | Where |
| --- | --- |
| **Score** | Five affinity dimensions, alignment strength, cross-reference strength, semantic density |
| **Choice** | Alignment type, cross-reference type, theme classification, search intent, query expansion |
| **Noul** | Search re-ranking, corpus-level relevance, alignment gate, cross-reference gate |

Independent questions are batched into one `systemOne` request rather than one
request each. Search re-ranking sends one Noul per shortlisted passage *plus* the
corpus-level check as a single request — see
`apps/api/src/services/typesafe-client.ts`.

### Controlling what the judge costs

The hosted judge is billed per input token, output is free. Three controls, in the
order worth reaching for:

| Control | Effect |
| --- | --- |
| `JEV_BUDGET_USD` | Hard ceiling on what one process spends. Checked before every request; at the limit nothing is called and every result falls back to local scoring, labelled as such. `0` disables it. Reset on restart. |
| `RECOMMEND_SHORTLIST` | Candidates scored per relations request, five dimensions each — the largest single request the app makes. Default 12, down from 20. |
| `THEME_CRITERIA=bare` | Drops the per-theme descriptions in classification, which restate the option label. Measured: identical scores, 2.3x fewer tokens. |
| `SEARCH_JUDGE_BUDGET_MS` | Wall-clock allowance for judging one search (default 2500 ms). When it runs out, the remaining steps use local scoring and say so. |
| `SEARCH_RERANK_LIMIT` | Shortlisted passages re-ranked per query (default 24). One request carries all of them, so this is the whole per-search token cost. |

Intent, theme expansion, affinities, comparisons, cross-references and lexicon
lookups are all cached, so a repeated query or a revisited passage costs nothing.
`/health` reports what the process has spent, its ceiling, how many calls were
refused, and the average/last/worst hosted round-trip in milliseconds. The
numbers are per process and reset on restart — they are current state, not
history. The Fly deployment sets a $2 ceiling, a 4 s SDK timeout with no retries,
a 1500 ms per-search judge budget and a 12-passage rerank limit.

### Cost per interaction

| Interaction | Requests | Notes |
| --- | --- | --- |
| Search | 1 + 1 | One for intent, one for re-ranking and the corpus verdict |
| Search with expansion | +1 | Only when literal recall is thin |
| Recommendations | 1 | Every shortlisted pair, all five dimensions, in one request |
| Comparison of 8 passages | 1 | All 28 pairs, typed and graded at once; cached pairs are answered from Postgres instead |
| Passage, first visit | 1 | Cross-reference detection, then cached forever |

---

## API

All responses use the same envelope: `{ success: true, data }` or
`{ success: false, error: { code, message } }`.

```
GET    /health

POST   /api/search                      unified search
GET    /api/search/suggest?q=           autocomplete
POST   /api/search/intent               classify a query's intent
GET    /api/search/stats                index statistics
GET    /api/themes                      themes present in the index
GET    /api/topics                      curated topics with live corpus coverage

GET    /api/journeys                    list / create / manage reader journeys
GET    /api/journeys/:id                hydrated journey graph, edges, and suggestions

GET    /api/passages/:id
GET    /api/passages/by-key/:key        e.g. /api/passages/by-key/quran:2:1:255
POST   /api/passages/batch

GET    /api/texts                       corpus summary
GET    /api/texts/:textId
GET    /api/texts/:textId/books
GET    /api/texts/:textId/books/:bookId
GET    /api/texts/:textId/books/:bookId/passages
GET    /api/texts/:textId/books/:bookId/chapters/:chapter

POST   /api/recommendations
GET    /api/recommendations/explain/:sourceId/:targetId
GET    /api/themes/:theme/journey
GET    /api/themes/:theme/map
GET    /api/themes/:theme/shared?keys=a,b

GET    /api/users/:userId/weights
PUT    /api/users/:userId/weights

POST   /api/compare                     2-8 passages, all pairs in one Jev request
GET    /api/compare/translations/:textId/:book/:chapter/:verse

GET    /api/lexicon?word=               published dictionary entries for a Hebrew or Aramaic word

POST   /api/admin/reindex               rebuild the search index
GET    /api/admin/jobs/:jobId
```

The browser calls `/api/*` on its own origin; `apps/web/next.config.js` rewrites
those to the API, so development needs no CORS preflight and no internal host in
the client bundle. Set `NEXT_INTERNAL_API_URL` if the API is not on
`http://localhost:4000`.

Responses >= 1 KB are compressed (`br`/`gzip`) by `@fastify/compress`, read-only
corpus routes emit `Cache-Control` headers and read through an in-process LRU
cache (`corpusCache`/`catalogueCache`), and the web client deduplicates
concurrent GETs and prefetches journeys on hover/focus.

---

## Scripts

```
npm run dev             web + api, with file watching
npm run build           shared -> api -> web
npm run typecheck       tsc --noEmit across all three packages
npm test                vitest across api and web
npm run db:generate     prisma generate
npm run db:deploy       apply migrations (use this on a host)
npm run db:push         push the schema without a migration history (local only)
npm run db:up           start the Postgres container

npm run ingest          fetch all corpora
npm run ingest-enoch    fetch the Book of Enoch
npm run index-original-text   build the Arabic/Hebrew/Greek search vectors
npm run ingest -- quran --limit 3       one text, first 3 books only
npm run index           score themes, then build the search index
npm run index -- --themes 0             rebuild the search index only
npm run index -- --crossrefs            also detect cross-references

# Spend model budget only where it can change an answer. Skips passages whose
# top theme is clear of the runner-up; on this corpus that is about a third.
npm run index -- --only-uncertain --dry-run     report what it would judge, and the cost
npm run index -- --only-uncertain

# A failed model call leaves the passage's existing themes alone rather than
# overwriting them with keyword guesses. The count is reported as `deferred`.
npm run index

# Embeddings. Runs locally by default: no key, no cost, no data leaving the machine.
# Roughly two hours for the whole corpus on CPU.
EMBEDDING_PROVIDER=local npx tsx --env-file=apps/api/.env apps/api/scripts/embed.ts
npx tsx --env-file=apps/api/.env apps/api/scripts/embed.ts --limit 500   # a sample first

# Original-language text for the OT, which the KJV file does not carry.
# Update-only: it attaches Hebrew to verses that already exist rather than
# creating new ones, because the Masoretic and English verse divisions differ.
npx tsx --env-file=apps/api/.env apps/api/scripts/ingest-ot-original.ts
npx tsx --env-file=apps/api/.env apps/api/scripts/ingest-ot-original.ts --book Genesis
```

Ingestion is idempotent — every write is an upsert keyed on the passage key, so
re-running after a failure is safe.

`scripts/api-daemon.sh` and `scripts/web-daemon.sh` start and stop each service in
the background, which is handy for scripted checks.

---

## Deploying

The production deployment is on Fly.io: `apps/api/fly.toml` and
`apps/web/fly.toml` build from the repository root, with a Managed Postgres
cluster attached to the API. See [DEPLOY.md](./DEPLOY.md) for the exact setup and
one-time ingestion steps. The repository does not use Render.

For a local Docker stack exposed through a free Cloudflare quick tunnel (no
domain and no open ports), see
[deploy/README.md](./deploy/README.md#local-docker--a-free-cloudflare-tunnel)
and run `./deploy/tunnel.sh --bootstrap`.

To fund hosting, the app has a localized support page at `/[locale]/support`
driven by `NEXT_PUBLIC_SUPPORT_URL` (currently a Square payment link). Platform
rules, compliance notes and a streaming playbook are in
[STREAMING.md](./STREAMING.md).

---

## Acknowledgments

Scripture texts come from [api.quran.com](https://api.quran.com),
[thiagobodruk/bible](https://github.com/thiagobodruk/bible), and
[Sefaria](https://www.sefaria.org). Semantic judgments come from
[TypeSafe](https://typesafe.ai).

## License

Source code is licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE). Underlying scripture texts and translations retain their original respective licenses (Public Domain, Creative Commons, Sefaria, etc.).
