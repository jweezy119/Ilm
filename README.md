<div align="center">

# Ilm (علم) — Sacred Text Comparison Engine

**Read the texts. Draw your own conclusion.**

*Search, cross-examine, and compare 46,464 passages across six sacred corpora — with calibrated System-1 AI scoring, published multi-script lexicons, and **zero generated prose**.*

[![Live App](https://img.shields.io/badge/Live%20App-ilm--web.fly.dev-065f46?style=flat-square)](https://ilm-web.fly.dev)
[![API Health](https://img.shields.io/badge/API%20Health-ilm--api.fly.dev-0f766e?style=flat-square)](https://ilm-api.fly.dev/health)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square)](./LICENSE)
[![Tests](https://img.shields.io/badge/Tests-690%20passing-16a34a?style=flat-square)](#scripts)
[![Support Hosting](https://img.shields.io/badge/Support-Keep%20Ilm%20Ad--Free-ea580c?style=flat-square)](https://ilm-web.fly.dev/en/support)

[Try Live App](https://ilm-web.fly.dev) · [Cross-Examine All Corpora](https://ilm-web.fly.dev/en/ask?q=forgiveness%20of%20enemies) · [Figures Across Traditions](https://ilm-web.fly.dev/en/figures) · [Journeys](https://ilm-web.fly.dev/en/journeys) · [Support Hosting](https://ilm-web.fly.dev/en/support)

</div>

---

## Why Ilm Exists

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
| **Accounts & Ads** | Login walls, tracking, ad networks | Zero accounts, zero ads, open-source (**AGPL-3.0**) |

---

## Try It Live

Click any link to see Ilm's primary-source workflows in action:

- **Cross-Examine Verdict Matrix:** [Ask all six corpora about *"forgiveness of enemies"*](https://ilm-web.fly.dev/en/ask?q=forgiveness%20of%20enemies)
- **Figures Across Scripts:** [Abraham (`إبراهيم · אַבְרָהָם · Ἀβραάμ`)](https://ilm-web.fly.dev/en/figure/abraham) · [Moses](https://ilm-web.fly.dev/en/figure/moses) · [Jesus](https://ilm-web.fly.dev/en/figure/jesus) · [All 11 Figures](https://ilm-web.fly.dev/en/figures)
- **Deep Passage Reading + Lexicon:** [Ayat al-Kursi (`quran:2:1:255`)](https://ilm-web.fly.dev/en/passage/quran/2/1/255) · [Genesis 1:1 (`torah:Genesis:1:1`)](https://ilm-web.fly.dev/en/passage/torah/Genesis/1/1)
- **Guided Multi-Tradition Walks:** [Explore Concept Starter Journeys](https://ilm-web.fly.dev/en/journeys)

---

## Feature Tour

### 1. Cross-Examine All Corpora (`/ask`)
Ask a single question across the Quran, Torah, Talmud, Old Testament, New Testament, and Enoch simultaneously. Ilm returns a **per-corpus Verdict Strip** (`addressed`, `partial`, `unaddressed`, `unknown`), ranked primary-source hits, one-click **Compare top passages**, **Add to Journey**, **Markdown**, and **Print / PDF** study-guide export. Cached in-memory (LRU) + HTTP `Cache-Control` so shared links serve in `<5 ms`.

### 2. Side-by-Side Comparison (`/compare`)
Compare 2–8 passages side by side with all pairs aligned in a single batched pass. Highlights verbatim shared phrases, supports synchronized scrolling, dynamic OpenGraph cards, shareable `?keys=...` URLs, **Save as Journey**, **Markdown**, and **Print / PDF** export.

### 3. Figures Across Traditions (`/figures` & `/figure/[slug]`)
Track **11 major shared figures** (*Abraham, Adam, David, Enoch, Gabriel, Jesus, Joseph, Mary, Moses, Noah, Solomon*) across corpora — showing their exact surface forms in Arabic, Hebrew, and Greek, per-corpus mention counts with explicit units (`surah` vs. `verse`), primary-source `basis` citations establishing the identification, and honest explanations where homographs or coverage gaps apply (e.g., why Hebrew *Yeshu* in the OT is Joshua son of Jozadak, not Jesus of Nazareth).

### 4. Symmetric 4-Script + English Lexicon & Semitic Cognates
Tap any word in a passage to open published reference definitions — cached across two tiers (in-process LRU `<1 ms` → permanent Postgres `lexicon_entries` `<5 ms`):
- **Hebrew & Aramaic:** BDB, Jastrow, Klein, and Strong's via Sefaria.
- **Arabic & Greek:** Wiktionary definitions with diacritic/tashkeel and polytonic normalization.
- **English:** Published Wiktionary definitions paired with a `0 ms` bundled **1611 KJV / Classical Scripture Glossary** (*suffer*, *charity*, *quick*, *conversation*, *prevent*, *strait*, etc.).
- **Semitic Cognate Root Bridges:** `0 ms` curated philological cross-links between attested Arabic and Hebrew/Aramaic trilateral roots (e.g., `س-ل-م ↔ ש-ל-ם`, `ر-ح-م ↔ ר-ח-ם`, `ك-ت-ب ↔ כ-ת-ב`, `ق-د-س ↔ ק-ד-ש`) linking directly into search across the sibling tradition.

### 5. Journeys & Gamified Study (`/journeys`)
Build or launch one-click **Concept Starter Journeys** (*Creation, Truth, Giving, Marriage, Neighbour, Prayer, Patience, Law, Death*). Switch between step-by-step **Walk** mode (keyboard navigation, inline audio, fact-based discovery checks, personal notes) and interactive **Graph** view (typed edges with `jev`/`laya`/`derived` provenance). Share via offline QR code, portable URL, or Markdown study guide.

### 6. Library, Collections & Trilingual Audio (`/library`, `/read`)
- **Zero-account Library & Collections:** Save passages, organize them into named Postgres-backed Collections, copy formatted citations, and export to Markdown or Print/PDF.
- **Trilingual UI & Audio:** Full English, Arabic (RTL), and Hebrew (RTL) interface, Quranic reciter audio, and cached bilingual TTS playback.
- **Dynamic Shareability:** Server-rendered `generateMetadata`, dynamic `/og/passage?key=...` OpenGraph cards, and full multilingual `sitemap.xml`.

---

## Architecture & Zero-Cost System-1 AI Engine

Ilm is a clean TypeScript monorepo backed solely by **PostgreSQL** — no Meilisearch, Qdrant, or Redis required.

```
apps/web         Next.js 16 App Router (EN / AR RTL / HE RTL, PWA, Dynamic OG)
apps/api         Fastify API (Postgres FTS + cross-lingual search, Laya/Jev/MiniLM judge chain)
packages/shared  Shared Zod schemas, citation parser, and TypeScript types
deploy/hf-laya   Free 16 GB RAM Hugging Face Space Docker package for the Laya sidecar
```

```mermaid
flowchart LR
  Web["Next.js 16 Web\n(EN / AR / HE + Dynamic OG)"] --> API["Fastify API\n(LRU + HTTP Cache)"]
  API --> PG[("PostgreSQL 16\n46,464 Passages · FTS\nLexicon · Figures · Journeys")]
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

### Zero-Cost Production Safety (`JUDGE_MODE`)
Ilm is engineered to run reliably at **$0/month AI spend** even on a 1 GB RAM server:

| `JUDGE_MODE` | Chain Order | Best For |
| --- | --- | --- |
| **`laya-only`** | `Laya → MiniLM (23 MB) → derived` | **Guaranteed $0 hosted spend** — never instantiates `SdkJudge` even if `TYPESAFE_API_KEY` is present |
| **`laya-first`** | `Laya (+ Jev escalation on uncertain IDs) → MiniLM → derived` | Stretches a small Jev budget 5–10× by escalating only borderline verdicts (`0.35 ≤ noul ≤ 0.65`) |
| **`jev-first`** | `Jev → Laya → MiniLM → derived` | Hosted Jev primary with Laya as calibrated local fallback |

Built-in guards on `LayaJudge`:
- **RAM Safety Guard:** Automatically refuses in-process ONNX on `< 3.5 GiB` machines (such as a 1 GB Fly.io VM) so it can never OOM-kill the API; use `LAYA_URL` for a free remote sidecar instead.
- **Circuit Breaker:** Opens for 60s after 2 consecutive failures/timeouts, failing fast in `0 ms` to `LocalNeuralJudge` / `derived` if a free sidecar sleeps.
- **SHA-256 LRU Cache + Concurrency Cap (`LAYA_MAX_CONCURRENT=2`) + `LAYA_TOKEN` Bearer Auth.**
- **Live Telemetry:** `GET /health` reports `judges`, `laya` (circuit, cache hit rate, mode), `budget`, and `cache` stats.

---

## Corpus

| Text | Language | Structure | Passages | Source |
| --- | --- | --- | --- | --- |
| **Quran** | Arabic + English | 114 surahs | 6,236 | [api.quran.com](https://api.quran.com) (Sahih International, Pickthall, Yusuf Ali) |
| **Old Testament** | English (KJV) + optional Hebrew | 39 books | 23,145 | [thiagobodruk/bible](https://github.com/thiagobodruk/bible) + Sefaria/OSHB |
| **New Testament** | English (KJV) + optional Greek | 27 books | 7,957 | [thiagobodruk/bible](https://github.com/thiagobodruk/bible) + USFM |
| **Torah** | Hebrew + English | 5 books | 5,846 | [Sefaria](https://www.sefaria.org) |
| **Talmud** | Aramaic + Hebrew + English | 38 tractates (Mishnah) | 2,269 | [Sefaria](https://www.sefaria.org) |
| **Book of Enoch** | English (R.H. Charles) | 108 chapters | 1,011 | `apps/api/data/enoch.json` |
| **Total** | | | **46,464** | |

**Two honest limitations, by design:**
- **OT and NT ship KJV-only by default** unless you run `ingest-ot-original.ts` / `ingest-nt-original.ts`; `originalText` is left empty rather than fabricated.
- **The Talmud corpus is the Mishnah only** (Gemara is organized by folio rather than chapter-and-verse; tractate Kerisos is skipped with a warning).

**Passage keys** follow `textId:book:chapter:verse` (e.g., `quran:2:1:255`, `torah:Genesis:1:1`, `nt:John:1:1`, `talmud:Berakhot:1:1`).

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

# 4. Ingest & index corpus (~46,000 passages)
npm run ingest               # Quran, OT, NT, Torah, Talmud
npm run ingest-enoch         # Book of Enoch
npm run index-original-text  # Arabic, Hebrew & Greek search vectors (required!)
npm run index                # Theme scoring + search index
npx tsx --env-file=apps/api/.env apps/api/scripts/record-figures.ts  # 11 shared figures

# 5. Run web (localhost:3000) + api (localhost:4000)
npm run dev
```

### Optional: Run Laya Locally or on a Free Hugging Face Space ($0/mo)
- **Locally (≥ 4 GB RAM):** Set `LAYA_ENABLED=1` and `JUDGE_MODE=laya-only` in `apps/api/.env`, or run the standalone sidecar with `npm run laya:serve -w @ilm/api`.
- **Free 16 GB RAM Hugging Face Space:** See [deploy/hf-laya/README.md](./deploy/hf-laya/README.md) for the 3-step Docker Space setup and Fly.io `LAYA_URL` wiring.

---

## API Reference

All routes return `{ success: true, data }` or `{ success: false, error: { code, message } }`.

```
GET    /health                                    liveness, judge chain, Laya circuit/cache, budget

POST   /api/search                                unified search (Postgres FTS + semantic rerank + silence verdict)
GET    /api/search/suggest?q=                     autocomplete
POST   /api/search/intent                         classify query intent
GET    /api/cross-examine?q=                      cached cross-corpus verdict matrix (also POST /api/cross-examine)

GET    /api/passages/:id                          passage by internal id
GET    /api/passages/by-key/:key                  passage by key (e.g. quran:2:1:255)
POST   /api/passages/batch                        hydrate up to 50 passage keys
GET    /api/passages/:id/related                  ranked cross-corpus relations

POST   /api/compare                               compare 2–8 passages, all pairs aligned in one pass
GET    /api/compare/translations/:text/:book/:ch/:v  parallel translations

GET    /api/figures                               all 11 shared figures with per-corpus counts & script forms
GET    /api/figures/:slug                         single figure detail, textual basis & exclusions

GET    /api/lexicon?word=                         published dictionary lookup (HE/ARC/AR/EL/EN + Semitic cognates)
GET    /api/topics                                curated topics with live corpus coverage
GET    /api/themes                                themes present in the index
GET    /api/themes/:theme/compare                 multi-corpus theme comparison columns
GET    /api/themes/:theme/journey                 balanced multi-tradition starter journey

GET    /api/journeys                              list / create / manage reader journeys
GET    /api/journeys/:id                          hydrated journey graph, typed edges & notes

GET    /api/library                               saved passages (anonymous cookie identity)
POST   /api/library                               save passage / assign collection
GET    /api/library/collections                   list / create / delete named collections

GET    /api/texts                                 corpus summary, books & chapters
GET    /api/tts?text=&lang=                       cached text-to-speech audio
```

---

## Scripts

```bash
npm run dev                  # web + api with file watching
npm run build:shared         # compile @ilm/shared to dist/
npm run typecheck            # tsc --noEmit across shared, api, web
npm test                     # vitest across api (433 tests) & web (257 tests)
npm run build                # full production build (shared -> api -> web)
npm run laya:serve -w @ilm/api  # standalone Laya System-1 HTTP sidecar
```

---

## Deployment, Streaming & Launch Docs

- **Production Deployment (Fly.io):** [DEPLOY.md](./DEPLOY.md)
- **Free 16 GB Laya Sidecar (Hugging Face Spaces):** [deploy/hf-laya/README.md](./deploy/hf-laya/README.md)
- **Local Docker + Free Cloudflare Tunnel:** [deploy/README.md](./deploy/README.md#local-docker--a-free-cloudflare-tunnel)
- **Streaming Playbook:** [STREAMING.md](./STREAMING.md)
- **Launch & Distribution Kit (Show HN, Reddit, Shorts):** [LAUNCH.md](./LAUNCH.md)

---

## Support & Licensing

- **Keep Ilm Free & Ad-Free:** Ilm has no ads, no accounts, and no investors. Support server hosting via [ilm-web.fly.dev/en/support](https://ilm-web.fly.dev/en/support) or GitHub Sponsors (`jweezy119`).
- **License:** Source code is licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](./LICENSE)**. Underlying scripture texts and translations retain their original respective licenses (Public Domain, Creative Commons, Sefaria, etc.).
- **Commercial / Institutional Licensing:** Organizations wishing to embed Ilm's comparison engine or API in closed-source products, or sponsor custom classroom/syllabus hosting, can reach out via [ilm-web.fly.dev/en/contact](https://ilm-web.fly.dev/en/contact).

### Acknowledgments
Scripture texts and reference dictionaries come from [api.quran.com](https://api.quran.com), [thiagobodruk/bible](https://github.com/thiagobodruk/bible), [Sefaria](https://www.sefaria.org), and [Wiktionary](https://en.wiktionary.org). Non-autoregressive System-1 decision models are powered by [Laya (`@receptron/laya`)](https://github.com/receptron/laya) and [TypeSafe](https://typesafe.ai).
