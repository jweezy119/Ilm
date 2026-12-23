<div align="center">

# Yada Ilm (علم) — Sacred Text Comparison Engine

**What the texts actually say.**

*Search, cross-examine, and compare **62,154 passages across 11 texts in 6 traditions** — with calibrated System-1 scoring, Search v2 concept bridging, a Zero-Prose Central Brain, an MCP v2 server, published multi-script lexicons, and **zero generated prose**.*

[![Live App](https://img.shields.io/badge/Live%20App-yadailm.org-1a73e8?style=flat-square)](https://yadailm.org)
[![API Health](https://img.shields.io/badge/API%20Health-ilm--api.fly.dev-0f766e?style=flat-square)](https://ilm-api.fly.dev/health)
[![MCP Server](https://img.shields.io/badge/MCP%20v2-ilm--mcp%402.2.0-7c3aed?style=flat-square)](https://ilm-api.fly.dev/.well-known/mcp/server-card.json)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square)](./LICENSE)
[![Tests](https://img.shields.io/badge/Tests-118%20test%20files%20passing-16a34a?style=flat-square)](#scripts)
[![Support Hosting](https://img.shields.io/badge/Support-Keep%20Ilm%20Ad--Free-ea580c?style=flat-square)](https://yadailm.org/en/support)

[Try Live App](https://yadailm.org) · [Cross-Examine 11 Texts in 6 Traditions](https://yadailm.org/en/ask?q=forgiveness%20of%20enemies) · [Weigh a Statement](https://yadailm.org/en/weigh) · [Citation Auditor](https://yadailm.org/en/verify) · [Figures Across Traditions](https://yadailm.org/en/figures) · [Study Journeys](https://yadailm.org/en/journeys) · [Developers & MCP](https://yadailm.org/en/developers) · [Pricing](https://yadailm.org/en/pricing)

</div>

---

## Security & Operations

Ilm has zero accounts and no reader passwords; security is built around opaque
anonymous cookies, database ownership checks, hashed license keys, audited
quotas, and a small set of server secrets. See
[docs/SECURITY.md](docs/SECURITY.md) for the threat model, the fixes in the
latest hardening pass, residual risks (MCP quota store availability,
per-process budgets, admin cookie theft, single-machine limits), and a
backup/restore/HA checklist.

---

## Why Yada Ilm Exists

**Ilm** (Arabic: علم) means *knowledge, understanding, learning*.

Most AI tools built around religious texts feed verses into a generative LLM and output smooth commentary. That breaks in three ways: it quietly injects sectarian bias, hallucinates citations, and always forces an answer even when a scripture never addresses the question.

Ilm takes the opposite stance: **zero generated prose.** Every connection, verdict, and ranking is expressed strictly as a **calibrated score, primary-source citation, verbatim evidence span, and explicit provenance label**.

| Capability | Typical AI Scripture Apps | Ilm |
| --- | --- | --- |
| **Output** | Generated commentary & summaries | Primary-source passages, weighted scores & evidence spans only |
| **When a text is silent** | Forces a "top 5" of weak matches | Corpus-level `noul` verdict honestly reports **unaddressed** |
| **Provenance** | Opaque black-box answers | Every score tagged `jev` · `laya` · `local` · `derived` · `ngram` |
| **Word definitions** | Model-invented glosses | Published dictionaries (Sefaria BDB/Jastrow/Klein, Wiktionary, 1611 KJV) + Semitic cognates |
| **Running cost** | Expensive LLM tokens per query | Runs at **$0 AI spend** via Laya ONNX / MiniLM / deterministic fallback |
| **Agent Access** | Unverified RAG prompts | Built-in **MCP Server v2.2** (`ilm-mcp@2.2.0`, 12 tools + `ilm://` resources + optional x402 per-call payment) |
| **Accounts & Ads** | Login walls, tracking, ad networks | Zero accounts, zero ads, open-source (**AGPL-3.0**) |

---

## Try It Live

Click any link to see Ilm's primary-source workflows in action:

- **Cross-Examine 11 Texts in 6 Traditions:** [Ask all 11 texts in 6 traditions about *"forgiveness of enemies"*](https://yadailm.org/en/ask?q=forgiveness%20of%20enemies) · [*"grief and suffering"*](https://yadailm.org/en/ask?q=grief%20and%20suffering)
- **Weigh a Statement Against 11 Texts in 6 Traditions:** [Weigh claims or questions (`/weigh`)](https://yadailm.org/en/weigh)
- **Live 11-Text · 6-Tradition Verdict Card (PNG):** [`/og/ask?q=grief+and+suffering`](https://yadailm.org/og/ask?q=grief+and+suffering)
- **Figures Across Scripts:** [Abraham (`إبراهيم · אַבְרָהָם · Ἀβραάμ`)](https://yadailm.org/en/figure/abraham) · [Moses](https://yadailm.org/en/figure/moses) · [Jesus](https://yadailm.org/en/figure/jesus) · [All 11 Figures](https://yadailm.org/en/figures)
- **Deep Passage Reading + Lexicon + Context:** [Ayat al-Kursi (`quran:2:1:255`)](https://yadailm.org/en/passage/quran/2/1/255) · [Bhagavad Gita 2:47 (`gita:bhagavad-gita:2:47`)](https://yadailm.org/en/passage/gita/bhagavad-gita/2/47) · [Dhammapada 1:5 (`dhammapada:dhammapada:1:5`)](https://yadailm.org/en/passage/dhammapada/dhammapada/1/5) · [Tao Te Ching Ch. 1 (`tao:tao-te-ching:1:1`)](https://yadailm.org/en/passage/tao/tao-te-ching/1/1)
- **Guided Multi-Tradition Walks:** [Explore 5 Curated World-Tradition Journeys](https://yadailm.org/en/journeys)

---

## Feature Tour

### 1. Cross-Examine All 11 Texts in 6 Traditions (`/ask`) + Dynamic Verdict Cards (`/og/ask`)
Ask a single question across the **Quran, Torah, Talmud, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching** simultaneously. Ilm returns a **per-corpus Verdict Strip** (`addressed`, `partial`, `unaddressed`, `unknown`), ranked primary-source hits with inline context drawers, one-click **Start a Journey**, **Compare top passages**, **Markdown**, **Print / PDF**, and **Frictionless Share & Save** — launching the native mobile share sheet with a crisp generated **11-Text · 6-Tradition Verdict PNG card** (or 1-click PNG download, Copy Quote, X, and WhatsApp on desktop).

### 2. Search v2 (`concept-bridge.ts`) & Zero-Prose Central Brain (`QueryMemory`)
- **Cross-Tradition Concept Bridge:** Deterministic curated philosophical bridges expand queries across traditions without generating prose (e.g., *forgiveness ↔ non-hatred / detachment / yielding*, *charity ↔ almsgiving / generosity / dana*, *prayer ↔ meditation / stillness*).
- **Zero-Prose Central Brain:** Persistent Postgres `QueryMemory` + `QueryPassageMemory` + anonymized reader signals (`QueryPassageSignal`, `PassagePairSignal`) fuse proven relevance into search and serve pre-warmed cross-examinations in **`<150 ms`** over HTTPS.

### 3. Unified 11-Text · 6-Tradition Knowledge Graph & Side-by-Side Comparison (`/compare`)
- **899 cross-tradition world edges** (`detectedBy: 'derived'`) weave Bhagavad Gita, Dhammapada, and Tao Te Ching passages into Ilm's `CrossReference` graph alongside Abrahamic cross-references.
- Compare **2–8 passages** side by side with batched pair alignment, verbatim phrase highlights, synchronized scrolling, dynamic OpenGraph cards (`/og/passage`), and shareable `?keys=...` URLs.

### 4. Mobile-First Glossy UI & Power Reader Ergonomics
- **Frosted-Glass Quick-Jump Palette (`⌘K` / `Ctrl+K`):** Jump instantly to any verse (`Quran 2:255`, `Gita 2:47`, `Dhammapada 1:5`, `Tao 1`, `John 3:16`), any of the 11 shared figures, curated journeys, `/ask`, or `/`.
- **Persisted Reading Comfort Bar (`A− / A+`):** Smooth `sm | md | lg | xl` font scaling for both original scripts and translations across `/read` and `/passage`.
- **Thumb-Zone Mobile Flow:** 5-tab mobile bottom bar, swipeable corpus rails, swipe left/right gestures in Journey Walk Mode, bottom-sheet lexicon drawer, 1-tap **Copy Clean Quote**, and inline **Passage Context Drawer** + **Concordance**.

### 5. Figures Across Traditions (`/figures` & `/figure/[slug]`)
Track **11 major shared figures** (*Abraham, Adam, David, Enoch, Gabriel, Jesus, Joseph, Mary, Moses, Noah, Solomon*) across corpora — showing exact surface forms in Arabic, Hebrew, and Greek, per-corpus mention counts with explicit units (`surah` vs. `verse`), primary-source `basis` citations, and honest explanations where homographs or coverage gaps apply.

### 6. Symmetric Multi-Script + English Lexicon & Semitic Cognates
Tap any word in a passage to open published reference definitions — cached across two tiers (in-process LRU `<1 ms` → permanent Postgres `lexicon_entries` `<5 ms`):
- **Hebrew & Aramaic:** BDB, Jastrow, Klein, and Strong's via Sefaria.
- **Arabic & Greek:** Wiktionary definitions with diacritic/tashkeel and polytonic normalization.
- **English:** Published Wiktionary definitions paired with a `0 ms` bundled **1611 KJV / Classical Scripture Glossary**.
- **Semitic Cognate Root Bridges:** `0 ms` curated philological cross-links between attested Arabic and Hebrew/Aramaic trilateral roots (`س-ل-م ↔ ש-ל-ם`, `ر-ح-م ↔ ר-ח-ם`, `ك-ت-ب ↔ כ-ת-ב`, `ق-د-س ↔ ק-ד-ש`).

### 7. Statement Weighing (`/weigh`), Embeddable Widgets (`/embed/*`) & Shared Study Sets (`/shared/*`)
- **Statement Weighing (`/weigh`):** Submit a claim or question and weigh it per tradition with closed-set stance labels (`supports`, `contradicts`, `qualifies`, `unrelated`), corpus-level silence gating, side-by-side comparison cards, and shareable `/og/weigh` cards.
- **Teacher Embeds (`/embed/passage/...`, `/embed/search`, `/embed/weigh`):** Frame-scoped embeddable widgets for syllabi, blogs, and study guides.
- **Public Shared Study Sets & Vertical Clips:** Share read-only study collections (`/shared/*`), vertical story cards (`/og/story`), MP3 audio, QR codes, or render vertical short-form clips locally via `tools/clips/`.

### 8. MCP Server v2.2 (`ilm-mcp@2.2.0`) & x402 Agent Payments
Ilm ships a first-class, zero-prose Model Context Protocol server (`POST /mcp`, `GET /.well-known/mcp/server-card.json`, plus a local stdio bridge in `packages/ilm-mcp/`):
- **10 Free Read-Only Annotated Tools:** `ilm_audit_text` (one-shot document/transcript citation auditor with verse ranges & Arabic/Hebrew parsing), `ilm_verify_citation`, `ilm_search_passages`, `ilm_cross_examine_corpora`, `ilm_get_passage`, `ilm_compare_passages`, `ilm_lookup_lexicon`, `ilm_get_figure`, `ilm_get_chapter_context`, `ilm_find_related_passages`.
- **2 Advanced Research Tools:** `ilm_weigh` (statement weighing) and `ilm_research` (long-context research via SubQ Savant with ranked-search fallback) — included with Developer API keys (`/en/pricing`, with self-serve Square key claiming) or payable per call by autonomous agents via **x402** (EVM & Solana, advertised to the Bazaar).
- **`ilm://` Resources & 5 Research Prompts** with JSON-RPC batching so Claude, Cursor, Windsurf, and custom agents can verify citations and cross-examine all 11 texts in 6 traditions without hallucinating verses.

---

## Architecture & Zero-Cost System-1 AI Engine

Ilm is a clean TypeScript monorepo backed solely by **PostgreSQL** — no Meilisearch, Qdrant, or Redis required.

```
apps/web           Next.js 16 App Router (EN / AR RTL / HE RTL, PWA, Dynamic OG /og/ask & /og/passage)
apps/api           Fastify API (Postgres FTS + Concept Bridge, Central Brain, MCP v2, Laya/Jev/MiniLM chain)
packages/shared    Shared Zod schemas, citation parser, and TypeScript types
packages/ilm-mcp   Stdio MCP bridge for Claude Desktop / Cursor / agent clients
deploy/hf-laya     Free 16 GB RAM Hugging Face Space Docker package for the Laya sidecar
```

```mermaid
flowchart LR
  Web["Next.js 16 Web\n(EN / AR / HE + Dynamic OG)"] --> API["Fastify API\n(Search v2 + Central Brain + MCP v2)"]
  Agents["AI Agents (MCP)"] --> API
  API --> PG[("PostgreSQL 16\n62,154 Passages · 11 Texts · 6 Traditions\nQueryMemory · Lexicon · CrossRefs")]
  API --> Chain{"Judge Chain\n(JUDGE_MODE)"}
  Chain -->|"laya-only / laya-first\n($0, ~40-150ms)"| Laya["LayaJudge\n@receptron/laya ONNX\nor Free HF Space Sidecar"]
  Laya -->|"Uncertain IDs only\n(laya-first + key)"| Jev["SdkJudge\nTypeSafe Jev"]
  Laya -->|"Circuit Open (0ms)\nor RAM < 3.5 GiB"| MiniLM["LocalNeuralJudge\n23 MB int8 MiniLM ONNX"]
  MiniLM -->|"Fallback"| Derived["Deterministic Rules\nLexical + Theme Scoring"]
```

### Non-Autoregressive System-1 Primitives (`choice` · `score` · `noul`)
Instead of generating prose, both **Laya** (`@receptron/laya`) and **Jev** (`@typesafe-ai/sdk`) answer batched structured questions in a single forward pass:

| Primitive | Used For |
| --- | --- |
| **`noul`** | Search re-ranking, corpus-level silence verdicts, cross-reference & alignment gating |
| **`choice`** | Search intent classification, closed-taxonomy query expansion, alignment & cross-reference typing |
| **`score`** | Five affinity dimensions (thematic, linguistic, historical, narrative, theological), alignment strength, semantic density |

---

## Corpus (11 Texts · 6 Traditions)

| Text | Language | Structure | Passages | Source |
| --- | --- | --- | --- | --- |
| **Quran** | Arabic + English | 114 surahs | 6,236 | [api.quran.com](https://api.quran.com) (Sahih International, Pickthall, Yusuf Ali) |
| **Old Testament** | English (KJV) + optional Hebrew | 39 books | 23,145 | [thiagobodruk/bible](https://github.com/thiagobodruk/bible) + Sefaria/OSHB |
| **New Testament** | English (KJV) + optional Greek | 27 books | 7,957 | [thiagobodruk/bible](https://github.com/thiagobodruk/bible) + USFM |
| **Torah** | Hebrew + English | 5 books | 5,846 | [Sefaria](https://www.sefaria.org) |
| **Talmud** | Aramaic + Hebrew + English | 38 tractates (Mishnah) | 2,269 | [Sefaria](https://www.sefaria.org) |
| **Book of Enoch** | English (R.H. Charles) | 108 chapters | 1,011 | `apps/api/data/enoch.json` |
| **Sahih al-Bukhari** | Arabic + English | 97 kitabs | 7,273 | [Sahih al-Bukhari](https://sunnah.com/) |
| **Sahih Muslim** | Arabic + English | 56 kitabs | 7,212 | [Sahih Muslim](https://sunnah.com/) |
| **Bhagavad Gita** | Sanskrit + English | 18 chapters | 701 | Public domain (Swami Sivananda / Shri Purohit Swami) |
| **Dhammapada** | Pali + English | 26 chapters | 423 | Public domain (F. Max Müller) |
| **Tao Te Ching** | Classical Chinese + English | 81 chapters | 81 | Public domain (James Legge) |
| **Total** | | | **62,154** | |

**Passage keys** follow `textId:book:chapter:verse` (e.g., `quran:2:1:255`, `torah:Genesis:1:1`, `nt:John:3:16`, `gita:bhagavad-gita:2:47`, `dhammapada:dhammapada:1:5`, `tao:tao-te-ching:1:1`).

### Corpus manifest

`packages/shared/src/corpus-manifest.ts` is generated from Postgres, not typed by
hand. It exports `passagesCount`, `booksCount`, `textsCount`, `traditionsCount`,
`textIds`, and a `partial` flag that is false only when the row counts reconcile
and every passage has a non-empty English translation. Landing, pricing, MCP
descriptions, OpenAPI/llms.txt, and tests import it rather than carrying a second
copy of the numbers.

```bash
npm run manifest         # regenerate from the live database
npm run manifest:check   # fail if the committed manifest drifts
```

After an ingest or migration, run both; `npm run manifest` refuses to write a
partial manifest.

---

## Quick Start

```bash
npm install

# 1. Start local Postgres on port 5433 (avoids colliding with 5432)
docker run -d --rm --name ilm-postgres \
  -e POSTGRES_DB=ilm -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
  -p 5433:5432 -v ilm_postgres_data:/var/lib/postgresql/data \
  --health-cmd "pg_isready -U postgres -d ilm" --health-interval 5s --health-retries 10 \
  postgres:16-alpine

# 2. Configure environment (all AI keys are optional!)
cp apps/api/.env.example apps/api/.env

# 3. Apply migrations (API also runs migrate deploy automatically on boot)
npm run db:deploy

# 4. Ingest, tag, link & index all 11 corpora (62,154 passages)
npm run ingest                                                                  # Quran, OT, NT, Torah, Talmud
npm run ingest-enoch                                                            # Book of Enoch
npx tsx --env-file=apps/api/.env apps/api/scripts/ingest-world-texts.ts         # Gita, Dhammapada, Tao Te Ching
npx tsx --env-file=apps/api/.env apps/api/scripts/classify-world-themes.ts      # World tradition themes
npx tsx --env-file=apps/api/.env apps/api/scripts/link-world-crossrefs.ts       # World cross-tradition edges
npm run index-original-text                                                     # Arabic, Hebrew & Greek FTS vectors
npm run index                                                                   # Theme scoring + search index
npx tsx --env-file=apps/api/.env apps/api/scripts/record-figures.ts             # 11 shared figures
npx tsx --env-file=apps/api/.env apps/api/scripts/warm-brain.ts --refresh       # Pre-warm Central Brain

# 5. Run web (localhost:3000) + api (localhost:4000)
npm run dev
```

---

## API Reference

All routes return `{ success: true, data }` or `{ success: false, error: { code, message } }`.

```
GET    /health                                    liveness, judge chain, Laya circuit/cache, budget
GET    /.well-known/mcp/server-card.json          MCP Server v2.2 discovery metadata
POST   /api/audit                                 One-shot scripture citation & quote auditor (web UI at /en/verify)
POST   /mcp                                       MCP JSON-RPC endpoint (12 tools, resources, prompts, optional x402)
POST   /api/weigh                                 weigh a statement or question against chosen traditions
POST   /api/license/claim                         self-serve API key claim for Square subscriptions
GET    /api/traffic                               aggregate anonymized daily API & MCP call counts

POST   /api/search                                unified Search v2 (FTS + Concept Bridge + Brain + silence verdict)
GET    /api/search/suggest?q=                     autocomplete
POST   /api/search/intent                         classify query intent
GET    /api/cross-examine?q=                      cached 11-text / 6-tradition verdict matrix (also POST /api/cross-examine)

GET    /api/brain/stats                           Central Brain telemetry (learned queries, passage links, signals)
POST   /api/signals/query                         anonymized query-passage relevance signal
POST   /api/signals/pair                          anonymized passage-pair co-comparison signal

GET    /api/passages/:id                          passage by internal id
GET    /api/passages/by-key/:key                  passage by key (e.g. gita:bhagavad-gita:2:47)
POST   /api/passages/batch                        hydrate up to 50 passage keys
GET    /api/passages/:id/related                  ranked cross-corpus relations

POST   /api/compare                               compare 2–8 passages, all pairs aligned in one pass
GET    /api/compare/translations/:text/:book/:ch/:v  parallel translations
GET    /api/figures                               all 11 shared figures with per-corpus counts & script forms
GET    /api/figures/:slug                         single figure detail, textual basis & exclusions
GET    /api/lexicon?word=                         published dictionary lookup (HE/ARC/AR/EL/EN + Semitic cognates)
GET    /api/topics                                curated topics with live corpus coverage
GET    /api/themes                                themes present in the index
GET    /api/journeys                              list / create / manage reader journeys
GET    /api/library                               saved passages & collections (anonymous cookie identity)
GET    /api/texts                                 corpus summary, books & chapters
GET    /api/tts?text=&lang=                       cached text-to-speech audio

GET    /og/ask?q=                                 dynamic 11-text / 6-tradition verdict OpenGraph PNG card (web)
GET    /og/weigh?q=                               dynamic statement-weighing OpenGraph PNG card (web)
GET    /og/passage?key=                           dynamic passage citation OpenGraph PNG card (web)
GET    /og/compare?keys=                          dynamic comparison OpenGraph PNG card (web)
GET    /og/story?key=                             vertical story card PNG (web)
```

---

## Scripts

```bash
npm run dev                     # web + api with file watching
npm run build:shared            # compile @ilm/shared to dist/
npm run typecheck               # tsc --noEmit across shared, api, web
npm test                        # vitest across api (66 test files) & web (52 test files)
npm run build                   # full production build (shared -> api -> web)
npm run laya:serve -w @ilm/api  # standalone Laya System-1 HTTP sidecar
```

---

## Deployment, Streaming & Launch Docs

- **Production Deployment (Fly.io):** [DEPLOY.md](./DEPLOY.md)
- **Free 16 GB Laya Sidecar (Hugging Face Spaces):** [deploy/hf-laya/README.md](./deploy/hf-laya/README.md)
- **MCP Registry Manifests:** [`server.json`](./server.json) and [`smithery.yaml`](./smithery.yaml)
- **Local Docker + Free Cloudflare Tunnel:** [deploy/README.md](./deploy/README.md#local-docker--a-free-cloudflare-tunnel)
- **Streaming Playbook:** [STREAMING.md](./STREAMING.md)
- **Launch & Distribution Kit (Show HN, Reddit, Shorts):** [LAUNCH.md](./LAUNCH.md)

---

## Support & Licensing

- **Keep Ilm Free & Ad-Free:** Ilm has no ads, no accounts, and no investors. Support server hosting via [yadailm.org/en/support](https://yadailm.org/en/support) or GitHub Sponsors (`jweezy119`).
- **License:** Source code is licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**. Underlying scripture texts and translations retain their original respective licenses (Public Domain, Creative Commons, Sefaria, etc.).
- **Commercial / Institutional Licensing & Developer API:** Organizations wishing to embed Ilm's comparison engine or API in closed-source products, subscribe to a Developer API key, or sponsor custom classroom/syllabus hosting can visit [yadailm.org/en/pricing](https://yadailm.org/en/pricing) or [yadailm.org/en/contact](https://yadailm.org/en/contact).

### Acknowledgments
Scripture texts and reference dictionaries come from [api.quran.com](https://api.quran.com), [thiagobodruk/bible](https://github.com/thiagobodruk/bible), [Sefaria](https://www.sefaria.org), public-domain translations of the Bhagavad Gita, Dhammapada, and Tao Te Ching, and [Wiktionary](https://en.wiktionary.org). Non-autoregressive System-1 decision models are powered by [Laya (`@receptron/laya`)](https://github.com/receptron/laya) and [TypeSafe](https://typesafe.ai).
