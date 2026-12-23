# `ilm-mcp` — Zero-Prose Sacred Text Grounding MCP Server

Connect Claude Desktop, Cursor, Windsurf, Cline, or any MCP client to **Ilm (علم)** — 62,154 primary-source passages across **11 texts in 6 traditions** (**Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, Book of Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching**) with **zero generated commentary** and explicit provenance (`jev | laya | local | derived`).

## Option A — Remote Streamable HTTP (Recommended, No Install)

```json
{
  "mcpServers": {
    "ilm": {
      "url": "https://ilm-api.fly.dev/mcp"
    }
  }
}
```

## Option B — Local `stdio` Bridge (`npx ilm-mcp`)

For MCP clients that require a `stdio` command:

```json
{
  "mcpServers": {
    "ilm": {
      "command": "npx",
      "args": ["-y", "ilm-mcp"],
      "env": {
        "ILM_API_KEY": ""
      }
    }
  }
}
```

Free anonymous tier includes **600 req/min** for the 10 read-only lookup tools (no API key required). A self-serve free developer key includes **500 MCP calls/month** and 600 req/min for the same read-only tools. Paid Developer keys ($29/mo) include **100,000 calls/month**, 1,200 req/min, and included access to `ilm_weigh` and `ilm_research`; keys are available at [yadailm.org/en/pricing](https://yadailm.org/en/pricing), or agents without a paid key can pay per call for `ilm_weigh` and `ilm_research` via **x402**.

## Capabilities (v2.2.0)
- **10 Free Read-Only Annotated Tools:** `ilm_audit_text` (one-shot document/transcript citation auditor with verse ranges and Arabic/Hebrew extraction), `ilm_verify_citation` (anti-hallucination fact-checker), `ilm_get_chapter_context` (±N verse window), `ilm_find_related_passages`, `ilm_search_passages`, `ilm_cross_examine_corpora`, `ilm_compare_passages`, `ilm_get_passage`, `ilm_lookup_lexicon`, `ilm_get_figure`
- **2 Advanced Research Tools (API key or x402 per-call):** `ilm_weigh` (weigh a claim or question against chosen traditions — backward-compatible superset of v2.2.0 that may also return optional `scoring`, `figureBreakdown`, and `reasoning` including `traditionAlignmentScore` and `counterSearchTerms`), `ilm_research` (long-context corpus research via SubQ Savant with ranked-search fallback)
- **Resources & URI Templates:** `ilm://corpora`, `ilm://brain/stats`, `ilm://figures`, `ilm://passage/{passageKey}`, `ilm://figure/{slug}`, `ilm://lexicon/{word}`
- **5 Scholarly Prompts:** `cross_examine_topic`, `verify_scripture_claims`, `audit_scripture_draft`, `trace_semitic_root`, `compare_shared_figure`
- **Server Card:** `https://ilm-api.fly.dev/.well-known/mcp/server-card.json`
