# Launching & Growing Yada Ilm ($0 Marketing Budget)

Ready-to-paste posts, video scripts, and sponsorship copy built around Ilm's live shareable URLs. Every link below uses real primary-source comparisons and dynamic OpenGraph cards.

---

## 1. Show HN (Hacker News)

**Title:**
> Show HN: Ilm – Compare sacred texts side by side with System-1 models and zero generated prose

**Body:**
> I built Ilm (علم, "knowledge") to search, weigh, compare, and trace themes across 62,154 passages from 11 sacred traditions — the Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, Book of Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching — without generating a single sentence of AI commentary.
>
> Live app: https://yadailm.org
> Source (AGPL-3.0): https://github.com/jweezy119/Ilm
>
> A few technical choices that were fun to build:
> - **Zero generated prose:** Instead of asking an LLM to summarize scripture (and hallucinate theology), Ilm uses non-autoregressive System-1 decision models (Laya / Jev / local ONNX cross-encoder) that return calibrated `choice`, `score`, and `noul` probabilities. Every score is labeled with its provenance (`jev`, `laya`, `local`, or `derived`).
> - **Corpus-level silence verdicts & statement weighing:** Standard vector/BM25 search always returns a "top 5" even when a corpus doesn't discuss your question. Ilm asks a corpus-level `noul` question so `/en/ask` and `/en/weigh` can honestly say a corpus is unaddressed rather than forcing a weak match.
> - **Cross-lingual & 4-script + English lexicon:** Postgres full-text search handles folded Arabic, Hebrew, and Greek (with Snowball Greek stemming alongside surface forms), and tapping words opens cached published dictionary entries (Sefaria BDB/Jastrow/Klein, Wiktionary, archaic KJV senses, plus attested Semitic trilateral root cognates).
> - **MCP v2.2 + Citation Auditor + Teacher Embeds:** 12 MCP tools (`ilm_audit_text`, `ilm_verify_citation`, `ilm_weigh`, `ilm_research`, etc.) with a live `/en/verify` Citation Auditor (verse ranges, Arabic/Hebrew citations, inline lexical diff), optional x402 per-call agent payments, plus frame-scoped `/embed/*` widgets for syllabi and study guides.
> - **Frugal by design:** Runs on a 1 GB Fly.io API + Postgres with LRU/HTTP caching, a circuit-breaker-protected Laya sidecar option, and full deterministic fallbacks with zero API keys.
>
> Example live links to try:
> - Cross-examine all 11 traditions on "forgiveness of enemies": https://yadailm.org/en/ask?q=forgiveness%20of%20enemies
> - Weigh a claim across traditions: https://yadailm.org/en/weigh
> - Shared figures across scripts (Abraham, Moses, Jesus, Mary, Noah…): https://yadailm.org/en/figures
> - Ayat al-Kursi with lexicon & cross-references: https://yadailm.org/en/passage/quran/2/1/255
>
> Would love feedback on the search ranking, lexicon coverage, and architecture!

---

## 2. Reddit Posts

### r/SideProject & r/opensource
**Title:**
> I built an open-source comparative scripture engine (62,154 passages, 11 traditions) that uses calibrated System-1 AI scoring instead of generated prose

**Body:**
> Most AI tools around religious texts generate summaries that quietly inject bias or hallucinate citations. I wanted the opposite: a fast, trilingual (EN/AR/HE) research tool that shows **only primary sources, weighted scores, and provenance** so readers draw their own conclusions.
>
> - **Ask or weigh across all 11 traditions at once** (`/en/ask?q=charity+to+the+poor`, `/en/weigh`) with per-corpus verdicts and one-click side-by-side comparison
> - **Figures across traditions** (`/en/figures`): see how Abraham, Moses, Jesus, Mary, Noah, David, Joseph, Solomon, Gabriel, and Enoch appear across Arabic, Hebrew, and Greek
> - **Tap any word** in Hebrew, Aramaic, Arabic, Greek, or English for published dictionary definitions + Semitic cognate roots
> - **Journeys & Teacher Embeds** (`/en/journeys`, `/embed/*`): build shareable study paths with QR codes, vertical story cards, and Markdown exports
> - **MCP Server v2.2 & Citation Auditor** (`/en/developers`, `/en/verify`): 12 tools so AI agents and readers can verify citations and audit entire drafts instead of hallucinating verses
> - **100% open-source (AGPL-3.0)** and runs locally without any paid API keys using ONNX / Laya.
>
> Live: https://yadailm.org | Code: https://github.com/jweezy119/Ilm

### r/AcademicBiblical / Comparative Religion Communities (Check subreddit rules first!)
**Title:**
> Free open-source tool for side-by-side primary-source comparison across 11 traditions (Torah, Mishnah, OT, NT, Quran, 1 Enoch, Bhagavad Gita, Dhammapada, Tao Te Ching)

**Body:**
> Sharing a free, ad-free, open-source tool I built for side-by-side primary-source reading across nine corpora (Torah, Mishnah, OT, NT, Quran, 1 Enoch, Bhagavad Gita, Dhammapada, and Tao Te Ching). It deliberately generates zero commentary — every connection is a scored primary-source link with explicit provenance, and tapping words in Hebrew/Aramaic/Arabic/Greek/English opens published dictionary entries (BDB, Jastrow, Klein, Wiktionary, plus Semitic root cognates).
>
> Example — tracking surface forms of Abraham across scripts: https://yadailm.org/en/figure/abraham
>
> Feedback from scholars and students on missing corpora, verse-mapping edge cases, or lexicon sources is very welcome.

---

## 3. Short-Form Video Scripts (45–60s TikTok / YouTube Shorts / Reels)

### Script A — "One Question, Nine Ancient Texts"
- **0–5s (Hook):** Screen-record `/en/ask`. Type `forgiveness of enemies`. *"What happens when you ask nine ancient sacred texts the exact same question — with zero AI commentary?"*
- **5–25s (Reveal):** Show the Verdict Strip lighting up across corpora. Click **Compare top passages**.
- **25–45s (Depth):** Scroll the side-by-side columns with shared phrases highlighted. Tap one Hebrew or Arabic word to show the published dictionary + Semitic cognate root (`ر-ح-م ↔ ר-ח-ם`).
- **45–55s (CTA):** *"No commentary, no ads, open-source. Read the texts and draw your own conclusion — link in bio."*

### Script B — "One Name, Three Scripts"
- **0–5s (Hook):** Open `/en/figures` → click **Abraham** (or **Moses** / **Mary**). *"Ever notice how one name shifts across Arabic, Hebrew, and Greek?"*
- **5–35s (Walkthrough):** Show `إبراهيم · אַבְרָהָם · Ἀβραάμ`, the exact mention counts per corpus (with surah vs. verse units clearly labeled), and click the primary-source basis verse.
- **35–50s (CTA):** *"Built this free and open-source so anyone can check the sources directly. Drop a topic in the comments for the next video."*

### Script C — "Words That Meant Something Different in 1611"
- **0–5s (Hook):** Open a KJV verse containing *"suffer"* or *"charity"* or *"quick"*. *"When the 1611 Bible says 'suffer the little children', it didn't mean pain."*
- **5–35s (Demo):** Tap the word directly in Ilm's passage view to pop open the published classical/KJV sense right beside the modern dictionary entry.
- **35–45s (CTA):** *"Free to use at yadailm.org — support link in bio if you want to help keep the servers running."*

---

## 4. Institutional / Commercial Licensing Outreach (AGPL-3.0 Dual License)

Ilm's source code is licensed under **GNU AGPL-3.0**. If a seminary, university department, ed-tech platform, or media organization wants:
- **Commercial / Closed-Source Embedding License** (bypassing AGPL-3.0 copyleft)
- **Dedicated API Access** (`/api/search`, `/api/compare`, `/api/cross-examine`, `/api/lexicon`)
- **Custom Syllabus Journeys & Classroom Hosting**

Direct inquiries to the contact email on `/en/contact` or support hosting directly at `/en/support`.


---

## 5. MCP Directory Submissions (Passive Agent & Developer Adoption)

All manifests (`server.json`, `glama.json`, `smithery.yaml`, `packages/ilm-mcp/package.json` with `mcpName`, and `/.well-known/mcp/server-card.json`) are already in the repo. Run these once after deploying:

### A. Official MCP Registry (`registry.modelcontextprotocol.io`)
1. Publish the updated stdio bridge package (`2.2.0`, includes `"mcpName": "io.github.jweezy119/ilm"`):
   ```bash
   cd packages/ilm-mcp && npm publish
   ```
2. Publish `server.json` from the repo root:
   ```bash
   mcp-publisher login github
   mcp-publisher publish
   ```

### B. Glama (`glama.ai/mcp/servers`)
- Submit `https://github.com/jweezy119/Ilm` at `https://glama.ai/mcp/servers/new`.
- `glama.json` (`"maintainers": ["jweezy119"]`) automatically verifies repo ownership.

### C. Smithery (`smithery.ai`)
- Submit `https://github.com/jweezy119/Ilm` at `https://smithery.ai/new` (auto-reads `smithery.yaml`) or register the hosted Streamable HTTP endpoint `https://ilm-api.fly.dev/mcp`.

### D. PulseMCP & Awesome MCP Servers Blurb
> **Ilm (`io.github.jweezy119/ilm`)** — Zero-prose sacred text grounding MCP server across 62,154 primary-source passages in 11 traditions (Quran, Torah, Talmud/Mishnah, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, Tao Te Ching). Includes 12 read-only tools (`ilm_audit_text`, `ilm_verify_citation`, `ilm_weigh`, `ilm_search_passages`, `ilm_cross_examine_corpora`, `ilm_lookup_lexicon`, etc.), `ilm://` resources, and 5 scholarly prompts. Hosted Streamable HTTP at `https://ilm-api.fly.dev/mcp` (no API key required for anonymous read-only access) or `npx -y ilm-mcp`.

---

## 6. `#BuiltWithSavant` X (Twitter) Competition Kit

### Tweet 1 (Hook — attach 30–45s screen recording of `/en/savant`)
> RAG breaks when you ask a sacred text for indirect metaphors or arcs across an entire book.
>
> So I dropped **6 complete sacred canons (~12,200 passages, ~390K tokens)** directly into SubQ Savant’s 4M-token context window in one pass — **zero chunking, zero vector blind spots, and zero generated prose.**
>
> Try it live: https://ilm-web.fly.dev/en/savant
>
> #BuiltWithSavant

### Tweet 2 (Why Zero Prose + Verified Keys Matters)
> Most AI scripture tools hallucinate verses or inject commentary.
>
> Ilm constrains `subq-savant-1.4` to strict JSON (`verdict`, `passageKey`, `role: direct | metaphor | narrative | counterpoint | allusion`, `matchedSpan`). Every returned key is verified against Postgres before rendering — 0% hallucinated citations, 100% verbatim primary sources.

### Tweet 3 (Prefix Caching & Economics)
> Putting the entire canon in a stable system prefix means repeat queries hit ~99% prefix caching (`$0.01/M` cached input tokens).
>
> Reading the entire Quran (6,236 ayahs, ~190K tokens) or 4 complete Eastern/Enoch canons in one pass costs ~$0.001–$0.004 cached — with live token, cache-hit %, latency, and USD telemetry right in the UI, plus automatic deterministic fallback.
>
> Open-source (AGPL-3.0): https://github.com/jweezy119/Ilm #BuiltWithSavant

### 45-Second Screen-Recording Script
- **0–6s:** Open `/en/savant`. Click **6 Complete Canons Combined (~390K tokens · 12,200 passages)** or **4 Canons (Eastern + 1 Enoch)**.
- **6–18s:** Click the preset *"Metaphors for silence (4 Canons)"* — show Savant reading the whole canon in one pass.
- **18–32s:** Zoom in on the **Live Telemetry Strip** (`passages read`, `input tokens`, `% prefix cached`, `$0.00xx est.`) and the **Canon Distribution Strip** + `Metaphor` / `Allusion` role badges with highlighted spans.
- **32–45s:** Click **Compare top findings** to open them side by side in `/compare`. End on the URL + `#BuiltWithSavant`.
