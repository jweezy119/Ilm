/**
 * OpenAPI 3.1.0 specification and plain-text `/llms.txt` manifest for AI agents,
 * Custom GPTs, LangChain, CrewAI, and OpenAI Agents SDK.
 */

import { CORPUS_MANIFEST, TEXT_IDS } from '@ilm/shared';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export const LLMS_TXT = `# Ilm (علم) — Sacred Text Comparison Engine

> Primary-source retrieval, statement weighing, cross-corpus silence verdicts,
> side-by-side alignment, shared figures, and published multi-script lexicons
> across ${passages} passages from ${texts} texts in ${traditions} sacred traditions (Quran, Torah, Talmud/Mishnah,
> Old Testament, New Testament, Book of Enoch, Sahih al-Bukhari, Sahih Muslim,
> Bhagavad Gita, Dhammapada, and Tao Te Ching). Zero generated prose — every score carries explicit provenance
> (jev | laya | local | derived | ngram).

## Machine-Readable Endpoints
- Hosted MCP Server (Streamable HTTP JSON-RPC 2.0 + Batching): https://ilm-api.fly.dev/mcp (also https://yadailm.org/mcp)
- MCP Server Card: https://ilm-api.fly.dev/.well-known/mcp.json (also https://yadailm.org/.well-known/mcp.json)
- Full Agent Documentation (Single Markdown File): https://ilm-api.fly.dev/llms-full.txt (also https://yadailm.org/llms-full.txt)
- OpenAPI 3.1 Spec: https://ilm-api.fly.dev/openapi.json (also https://yadailm.org/openapi.json)
- Central Brain Telemetry (zero-prose memory stats): https://ilm-api.fly.dev/api/brain/stats
- Health & Judge Telemetry: https://ilm-api.fly.dev/health
- Developer Docs, Connect Guides & Live MCP Playground: https://yadailm.org/en/developers
- Pricing & Developer API Keys ($29/mo, 1,200 req/min, 100,000 read-only + 50 Savant/month): https://yadailm.org/en/pricing

## MCP Capabilities (v2.2.0)
- 10 Free Read-Only Annotated Tools (zero account / zero OAuth, 600 req/min): ilm_audit_text (one-shot document/transcript citation auditor supporting verse ranges, Arabic & Hebrew citations), ilm_verify_citation (anti-hallucination fact-checker), ilm_search_passages (with excludeKeys pagination), ilm_cross_examine_corpora, ilm_compare_passages, ilm_get_passage, ilm_lookup_lexicon, ilm_get_figure, ilm_get_chapter_context (±N verse window), ilm_find_related_passages (cross-corpus graph walker)
- 2 Advanced Research Tools (Developer API key, free developer key with 3/month, or per-call x402 payment): ilm_weigh (per-passage stance + strength against chosen traditions), ilm_research (long-context verdict + evidence keys, no prose)
- Direct Resources & Templates: ilm://corpora, ilm://brain/stats, ilm://figures, ilm://passage/{passageKey}, ilm://figure/{slug}, ilm://lexicon/{word}
- 5 Scholarly Prompts: cross_examine_topic, verify_scripture_claims, audit_scripture_draft, trace_semitic_root, compare_shared_figure

## Canonical Passage Key Grammar
Every passage is addressed as \`textId:book:chapter:verse\`:
- Quran: \`quran:2:1:255\` (surah:chapter:verse — chapter is always 1)
- Torah: \`torah:Genesis:1:1\`
- Old Testament: \`ot:Proverbs:3:19\`
- New Testament: \`nt:John:1:1\`
- Talmud (Mishnah): \`talmud:Berakhot:1:1\`
- Book of Enoch: \`enoch:1:1:1\`
- Sahih al-Bukhari: \`bukhari:book:chapter:verse\`
- Sahih Muslim: \`muslim:book:chapter:verse\`
- Bhagavad Gita: \`gita:bhagavad-gita:2:47\`
- Dhammapada: \`dhammapada:dhammapada:1:5\`
- Tao Te Ching: \`tao:tao-te-ching:1:1\`

## Authentication & Rate Limits
- Anonymous (Zero Account / Zero OAuth): 600 req/min (shared IP) for all 10 free read-only tools
- Self-serve free developer key: 500 read-only + 3 Savant deep-reads/month, 600 req/min; no account or email
- Paid developer key ($29/mo): 1,200 req/min, 100,000 read-only + 50 Savant deep-reads/month
- Per-Call Agent Payments (x402): autonomous agents without a key can pay per call for \`ilm_weigh\` and \`ilm_research\` (EVM & Solana, advertised to the Bazaar). Free keys also pay per call for those two tools.
- Institutional API Key: 2,400 req/min

## Core Endpoints
- POST /mcp — Hosted Streamable HTTP MCP v2.2 server (12 tools, resources, prompts)
- POST /api/audit — one-shot document/transcript scripture citation & quote auditor (web UI at /en/verify)
- POST /api/search — unified full-text + cross-lingual + semantic rerank + corpus silence verdict
- GET  /api/cross-examine?q= — per-corpus verdict matrix across all ${traditions} traditions (addressed | partial | unaddressed | unknown)
- POST /api/weigh — weigh a statement or question per tradition with closed-set stance labels
- POST /api/compare — align 2–8 passages side by side in a single batched pass
- GET  /api/passages/by-key/:key — exact primary-source text, original script & translations
- GET  /api/figures and GET /api/figures/:slug — 11 shared figures across Arabic, Hebrew & Greek
- GET  /api/lexicon?word= — published Hebrew/Aramaic, Arabic, Greek & English definitions + Semitic cognates
- GET  /api/license/me — check active API key tier, rate limit & usage
- POST /api/license/dev-free — mint a free developer key (500 read-only + 3 Savant/month)
`;

export const LLMS_FULL_TXT = `${LLMS_TXT}
---

## Quick Connect (Zero Login Required)

### Claude Code
\`\`\`bash
claude mcp add --transport http ilm https://ilm-api.fly.dev/mcp
\`\`\`

### Codex CLI
\`\`\`bash
codex mcp add ilm --url https://ilm-api.fly.dev/mcp
\`\`\`

### Cursor / Claude Desktop / VS Code (Streamable HTTP)
\`\`\`json
{
  "mcpServers": {
    "ilm": {
      "url": "https://ilm-api.fly.dev/mcp"
    }
  }
}
\`\`\`

### Stdio Bridge (for stdio-only clients)
\`\`\`json
{
  "mcpServers": {
    "ilm": {
      "command": "npx",
      "args": ["-y", "ilm-mcp"]
    }
  }
}
\`\`\`

---

## Complete MCP Tool Reference (11 Tools)

Every tool carries \`readOnlyHint: true\`, returns both \`content\` (JSON text) and \`structuredContent\` (typed JSON), and attaches canonical clickable \`url\` links on returned passages.

Read-only tools are free at 600/min anonymously and 500/month on a free key. The paid key raises this to 100,000/month. \`ilm_weigh\` and \`ilm_research\` require a paid key or an x402 payment; a free key pays per call for those two.

| Tool | Required Args | Optional Args | Access | What It Returns |
| --- | --- | --- | --- | --- |
| \`ilm_search_passages\` | \`query\` (1–500 chars) | \`texts\` (${texts}-text enum across ${traditions} traditions), \`limit\` (1–20, default 8), \`excludeKeys\` (up to 100 keys), \`semantic\` (bool) | Free (600/min) | Ranked passages with \`passageKey\`, \`url\`, \`score\`, \`originalText\`, \`translation\`, plus corpus-level \`verdict\` and \`rerankSource\`. |
| \`ilm_cross_examine_corpora\` | \`query\` (2–500 chars) | — | Free (600/min) | Per-corpus verdict matrix across all ${traditions} traditions (\`addressed\` \\| \`partial\` \\| \`unaddressed\` \\| \`unknown\`) with top passages & \`url\`. |
| \`ilm_compare_passages\` | \`passageKeys\` (2–8 keys) | — | Free (600/min) | Full primary texts, pairwise alignments, verbatim shared phrases, and shared themes. |
| \`ilm_get_passage\` | \`passageKey\` | — | Free (600/min) | Exact primary-source text, original script, alternative translations, themes, and \`url\`. |
| \`ilm_verify_citation\` | \`citation\` | \`claimedQuote\` | Free (600/min) | Anti-hallucination verifier: confirms whether a citation exists and compares any claimed quote against verbatim scripture. |
| \`ilm_get_chapter_context\` | \`passageKey\` | \`window\` (1–5, default 2) | Free (600/min) | Focal passage plus ±N neighboring verses in reading order so quotes stay in context. |
| \`ilm_find_related_passages\` | \`passageKey\` | \`limit\` (1–20, default 8) | Free (600/min) | Cross-corpus quotations, allusions, parallels, and thematic links with strength & provenance. |
| \`ilm_lookup_lexicon\` | \`word\` (1–64 chars) | — | Free (600/min) | Published dictionary definitions (Sefaria BDB/Jastrow/Klein, Wiktionary, 1611 KJV) + attested Semitic cognate roots. |
| \`ilm_get_figure\` | — | \`slug\`, \`limit\` (1–10) | Free (600/min) | Lists all 11 shared figures or returns cross-script forms, mention counts, and textual basis for one figure. |
| \`ilm_weigh\` | \`input\` (2–1000 chars) | \`texts\`, \`limit\` (1–5, default 3) | API key or x402 | Weighs a statement or question per tradition with closed-set stance labels (\`supports\`, \`contradicts\`, \`qualifies\`, \`unrelated\`) and corpus silence gating. |
| \`ilm_research\` | \`query\` (2–500 chars) | \`texts\`, \`limit\` (5–40, default 24) | API key or x402 | Long-context corpus research returning a strict verdict and verified \`passageKey\` evidence (zero generated prose). |

## Grounding Rules for AI Agents
1. Never fabricate a verse or citation — call \`ilm_verify_citation\` before quoting scripture.
2. Check surrounding context with \`ilm_get_chapter_context\` before relying on a single verse.
3. Preserve canonical \`passageKey\`, clickable \`url\`, and provenance (\`jev | laya | local | derived\`).
4. When a corpus verdict is \`unaddressed\`, state honestly that the text is silent on the question.
5. Pass previously returned keys in \`excludeKeys\` on \`ilm_search_passages\` to page deeper without duplicates.
`;

export function buildOpenApiSpec(serverUrl = 'https://ilm-api.fly.dev') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Ilm Sacred Text Comparison API',
      // Bumped when the documented surface changes: routes, fields or MCP
      // tools. Kept independent of the package version, which tracks the app.
      version: '1.2.0',
      description:
        `Primary-source search, statement weighing, cross-corpus silence verdicts, side-by-side passage alignments, 11 shared figures, and 4-script + English published lexicons across ${passages} passages in ${texts} texts and ${traditions} traditions. Zero generated commentary; every score reports explicit provenance (jev | laya | local | derived).`,
      license: { name: 'GNU AGPL-3.0', url: 'https://github.com/jweezy119/Ilm/blob/master/LICENSE' },
    },
    servers: [{ url: serverUrl, description: 'Production Ilm API' }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
        BearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    security: [{}, { ApiKeyAuth: [] }, { BearerAuth: [] }],
    paths: {
      '/api/search': {
        post: {
          operationId: 'searchPassages',
          summary: 'Search across sacred corpora with corpus-level silence verdict',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['query'],
                  properties: {
                    query: { type: 'string', minLength: 1, maxLength: 500, example: 'forgiveness of enemies' },
                    limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
                    semantic: { type: 'boolean', default: true },
                    filters: {
                      type: 'object',
                      properties: {
                        texts: {
                          type: 'array',
                          items: {
                            type: 'string',
                            enum: [...TEXT_IDS],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Wrapped in { success: true, data }' } },
        },
      },
      '/api/cross-examine': {
        get: {
          operationId: 'crossExamineCorpora',
          summary: 'Ask one question across all corpora and return per-corpus verdicts',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              schema: { type: 'string', minLength: 2 },
              example: 'charity to the poor',
            },
          ],
          responses: { '200': { description: 'Per-corpus verdict matrix wrapped in { success: true, data }' } },
        },
      },
      '/api/weigh': {
        post: {
          operationId: 'weighStatement',
          summary: 'Weigh a statement or question against chosen sacred traditions',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['input'],
                  properties: {
                    input: { type: 'string', minLength: 2, maxLength: 1000, example: 'Forgiving others is required' },
                    texts: {
                      type: 'array',
                      items: {
                        type: 'string',
                        enum: [...TEXT_IDS],
                      },
                    },
                    limit: { type: 'integer', minimum: 1, maximum: 5, default: 3 },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Per-tradition stance verdicts and passages wrapped in { success: true, data }' } },
        },
      },
      '/api/audit': {
        post: {
          operationId: 'auditScriptureText',
          summary: 'Extract and verify all scripture citations and quotes in a pasted text or transcript (zero prose)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['text'],
                  properties: {
                    text: {
                      type: 'string',
                      minLength: 1,
                      maxLength: 30000,
                      example: 'As Quran 2:255 states, "Allah - there is no deity except Him." Compare with John 3:16.',
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Structured citation & quote audit report wrapped in { success: true, data }' } },
        },
      },
      '/api/compare': {
        post: {
          operationId: 'comparePassages',
          summary: 'Align 2–8 passages side by side with shared phrase highlights',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['passageKeys'],
                  properties: {
                    passageKeys: {
                      type: 'array',
                      minItems: 2,
                      maxItems: 8,
                      items: { type: 'string' },
                      example: ['torah:Genesis:1:3', 'nt:John:1:4', 'quran:24:1:35'],
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'Passages, pairwise alignments & shared themes' } },
        },
      },
      '/api/passages/by-key/{key}': {
        get: {
          operationId: 'getPassageByKey',
          summary: 'Fetch an exact primary-source passage by canonical passageKey',
          parameters: [
            {
              name: 'key',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              example: 'quran:2:1:255',
            },
          ],
          responses: { '200': { description: 'Passage with original script, translations & themes' } },
        },
      },
      '/api/figures': {
        get: {
          operationId: 'listFigures',
          summary: 'List all shared figures tracked across corpora with original script forms',
          responses: { '200': { description: 'Array of figure summaries' } },
        },
      },
      '/api/figures/{slug}': {
        get: {
          operationId: 'getFigure',
          summary: 'Inspect one shared figure across corpora with textual basis and exclusions',
          parameters: [
            { name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'abraham' },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 12, default: 4 } },
          ],
          responses: { '200': { description: 'Figure detail across corpora' } },
        },
      },
      '/api/lexicon': {
        get: {
          operationId: 'lookupLexicon',
          summary: 'Look up published dictionary definitions (Hebrew/Aramaic, Arabic, Greek, English) + Semitic cognates',
          parameters: [
            { name: 'word', in: 'query', required: true, schema: { type: 'string' }, example: 'suffer' },
          ],
          responses: { '200': { description: 'Published dictionary entries and Semitic cognates' } },
        },
      },
      '/api/license/me': {
        get: {
          operationId: 'getLicenseStatus',
          summary: 'Check active API key tier, rate limit, and request usage',
          responses: { '200': { description: 'License status envelope' } },
        },
      },
      '/api/license/dev-free': {
        post: {
          operationId: 'claimFreeDeveloperKey',
          summary: 'Mint a free developer key (500 MCP calls/month)',
          description:
            'Self-serve, no account required. The key is returned once. Read-only tools are free; ilm_weigh and ilm_research require x402 payments from free or anonymous keys. Rate limited to 5 per minute per IP.',
          responses: {
            '200': {
              description: 'A free license key. Treat rawKey as a password; it is shown once.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['data'],
                    properties: {
                      data: {
                        type: 'object',
                        required: ['rawKey', 'license'],
                        properties: {
                          rawKey: { type: 'string', description: 'The full license key; shown once' },
                          license: {
                            type: 'object',
                            required: ['tier', 'monthlyQuota', 'isFree'],
                            properties: {
                              tier: { type: 'string', enum: ['developer'] },
                              monthlyQuota: { type: 'integer', example: 500 },
                              isFree: { type: 'boolean', const: true },
                              rateLimitPerMin: { type: 'integer', example: 600 },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}
