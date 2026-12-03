# `ilm-mcp` — Zero-Prose Sacred Text Grounding MCP Server

Connect Claude Desktop, Cursor, Windsurf, Cline, or any MCP client to **Ilm (علم)** — 46,464 primary-source passages across **Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, and Book of Enoch** with **zero generated commentary** and explicit provenance (`jev | laya | local | derived`).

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

Free anonymous tier includes **600 req/min** (no API key required). Developer keys (`1,200 req/min`) are available at [ilm-web.fly.dev/en/pricing](https://ilm-web.fly.dev/en/pricing).

## Capabilities (v2.0.0)
- **9 Read-Only Annotated Tools:** `ilm_verify_citation` (anti-hallucination fact-checker), `ilm_get_chapter_context` (±N verse window), `ilm_find_related_passages`, `ilm_search_passages`, `ilm_cross_examine_corpora`, `ilm_compare_passages`, `ilm_get_passage`, `ilm_lookup_lexicon`, `ilm_get_figure`
- **Resources & URI Templates:** `ilm://corpora`, `ilm://brain/stats`, `ilm://figures`, `ilm://passage/{passageKey}`, `ilm://figure/{slug}`, `ilm://lexicon/{word}`
- **4 Scholarly Prompts:** `cross_examine_topic`, `verify_scripture_claims`, `trace_semitic_root`, `compare_shared_figure`
- **Server Card:** `https://ilm-api.fly.dev/.well-known/mcp.json`
