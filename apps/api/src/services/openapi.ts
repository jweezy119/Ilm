/**
 * OpenAPI 3.1.0 specification and plain-text `/llms.txt` manifest for AI agents,
 * Custom GPTs, LangChain, CrewAI, and OpenAI Agents SDK.
 */

export const LLMS_TXT = `# Ilm (علم) — Sacred Text Comparison Engine

> Primary-source retrieval, cross-corpus silence verdicts, side-by-side alignment,
> shared figures, and published multi-script lexicons across 46,464 passages from
> six sacred corpora (Quran, Torah, Talmud/Mishnah, Old Testament, New Testament,
> and Book of Enoch). Zero generated prose — every score carries explicit provenance
> (jev | laya | local | derived | ngram).

## Machine-Readable Endpoints
- Hosted MCP Server (Streamable HTTP JSON-RPC 2.0 + Batching): https://ilm-api.fly.dev/mcp (also https://ilm-web.fly.dev/mcp)
- MCP Server Card: https://ilm-api.fly.dev/.well-known/mcp.json (also https://ilm-web.fly.dev/.well-known/mcp.json)
- OpenAPI 3.1 Spec: https://ilm-api.fly.dev/openapi.json (also https://ilm-web.fly.dev/openapi.json)
- Central Brain Telemetry (zero-prose memory stats): https://ilm-api.fly.dev/api/brain/stats
- Health & Judge Telemetry: https://ilm-api.fly.dev/health
- Developer Docs & Key Tester: https://ilm-web.fly.dev/en/developers
- Pricing & Developer API Keys ($29/mo, 1,200 req/min): https://ilm-web.fly.dev/en/pricing

## MCP Capabilities (v2.0.0)
- 11 Annotated Tools: ilm_search_passages, ilm_cross_examine_corpora, ilm_compare_passages, ilm_get_passage, ilm_lookup_lexicon, ilm_get_figure, ilm_verify_citation (anti-hallucination fact-checker), ilm_get_chapter_context (±N verse window), ilm_find_related_passages (cross-corpus graph walker), ilm_research (long-context verdict + evidence keys, no prose), ilm_weigh (per-passage stance + strength against chosen traditions)
- Direct Resources & Templates: ilm://corpora, ilm://brain/stats, ilm://figures, ilm://passage/{passageKey}, ilm://figure/{slug}, ilm://lexicon/{word}
- 4 Scholarly Prompts: cross_examine_topic, verify_scripture_claims, trace_semitic_root, compare_shared_figure

## Canonical Passage Key Grammar
Every passage is addressed as \`textId:book:chapter:verse\`:
- Quran: \`quran:2:1:255\` (surah:chapter:verse — chapter is always 1)
- Torah: \`torah:Genesis:1:1\`
- Old Testament: \`ot:Proverbs:3:19\`
- New Testament: \`nt:John:1:1\`
- Talmud (Mishnah): \`talmud:Berakhot:1:1\`
- Book of Enoch: \`enoch:1:1:1\`

## Authentication & Rate Limits
- Anonymous: 600 req/min (shared IP)
- Developer API Key ($29/mo): pass \`X-API-Key: ilm_dev_...\` or \`Authorization: Bearer ilm_dev_...\` for 1,200 req/min
- Institutional API Key: 2,400 req/min

## Core Endpoints
- POST /api/search — unified full-text + cross-lingual + semantic rerank + corpus silence verdict
- GET  /api/cross-examine?q= — per-corpus verdict matrix (addressed | partial | unaddressed | unknown)
- POST /api/compare — align 2–8 passages side by side in a single batched pass
- GET  /api/passages/by-key/:key — exact primary-source text, original script & translations
- GET  /api/figures and GET /api/figures/:slug — 11 shared figures across Arabic, Hebrew & Greek
- GET  /api/lexicon?word= — published Hebrew/Aramaic, Arabic, Greek & English definitions + Semitic cognates
- GET  /api/license/me — check active API key tier, rate limit & usage
`;

export function buildOpenApiSpec(serverUrl = 'https://ilm-api.fly.dev') {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Ilm Sacred Text Comparison API',
      version: '1.0.0',
      description:
        'Primary-source search, cross-corpus silence verdicts, side-by-side passage alignments, 11 shared figures, and 4-script + English published lexicons across 46,464 sacred passages. Zero generated commentary; every score reports explicit provenance (jev | laya | local | derived).',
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
                          items: { type: 'string', enum: ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch'] },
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
    },
  };
}
