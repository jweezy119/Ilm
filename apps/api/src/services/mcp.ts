/**
 * Zero-dependency Model Context Protocol (MCP) Streamable HTTP handler (`POST /mcp`).
 *
 * Implements JSON-RPC 2.0 (`initialize`, `notifications/initialized`, `ping`,
 * `tools/list`, `tools/call`) exposing 6 grounded, zero-prose primary-source tools
 * directly to Claude, Cursor, Windsurf, OpenAI Agents, and custom agent workflows.
 *
 * Automatically inherits `@fastify/rate-limit` and `X-API-Key` metering from `index.ts`.
 */

import { TextIdSchema, type TextId } from '@ilm/shared';
import { searchPassages } from './search';
import { crossExamine } from './cross-examine';
import { comparePassages } from './comparison';
import { getPassageByKey } from './passage';
import { lookupWord } from './lexicon';
import { getFigure, listFigures } from './figures';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'ilm_search_passages',
    description:
      'Search 46,464 primary-source passages across Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, and Enoch. Returns ranked passages, a corpus-level silence verdict (whether the texts address the query at all), and explicit provenance (jev | laya | local | derived). Zero generated commentary.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Search phrase or concept (English, Arabic, Hebrew, or Greek)' },
        texts: {
          type: 'array',
          items: { type: 'string', enum: ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch'] },
          description: 'Optional list of corpora to filter by',
        },
        limit: { type: 'integer', minimum: 1, maximum: 20, default: 8 },
        semantic: { type: 'boolean', default: true },
      },
    },
  },
  {
    name: 'ilm_cross_examine_corpora',
    description:
      'Ask a single question across all six sacred corpora simultaneously and receive a per-corpus verdict matrix (addressed | partial | unaddressed | unknown) with top primary-source passages and explicit provenance.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: 'Question or topic to cross-examine across corpora' },
      },
    },
  },
  {
    name: 'ilm_compare_passages',
    description:
      'Compare 2–8 sacred passages side by side using canonical passageKeys (e.g. ["torah:Genesis:1:3", "nt:John:1:4", "quran:24:1:35"]). Returns full primary texts, pairwise alignments, verbatim shared phrases, and provenance.',
    inputSchema: {
      type: 'object',
      required: ['passageKeys'],
      properties: {
        passageKeys: {
          type: 'array',
          minItems: 2,
          maxItems: 8,
          items: { type: 'string' },
          description: 'Canonical keys in textId:book:chapter:verse format',
        },
      },
    },
  },
  {
    name: 'ilm_get_passage',
    description:
      'Fetch an exact primary-source passage by canonical passageKey (e.g. "quran:2:1:255", "torah:Genesis:1:1", "nt:John:1:1", "talmud:Berakhot:1:1") with original script, translations, and scored themes.',
    inputSchema: {
      type: 'object',
      required: ['passageKey'],
      properties: {
        passageKey: { type: 'string', description: 'Canonical passageKey (textId:book:chapter:verse)' },
      },
    },
  },
  {
    name: 'ilm_lookup_lexicon',
    description:
      'Look up published reference dictionary definitions for a word in Hebrew, Aramaic (Sefaria BDB/Jastrow/Klein/Strong), Arabic (Wiktionary), Greek (Wiktionary), or English (Wiktionary + 1611 KJV classical senses), plus attested Semitic trilateral root cognates.',
    inputSchema: {
      type: 'object',
      required: ['word'],
      properties: {
        word: { type: 'string', description: 'Single word in Hebrew, Aramaic, Arabic, Greek, or English' },
      },
    },
  },
  {
    name: 'ilm_get_figure',
    description:
      'Retrieve cross-tradition mentions, original script surface forms, textual basis citations, and homograph exclusion notes for one of the 11 tracked shared figures (abraham, adam, david, enoch, gabriel, jesus, joseph, mary, moses, noah, solomon). Omit slug to list all figures.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Optional figure slug (e.g. "abraham", "moses", "jesus")' },
        limit: { type: 'integer', minimum: 1, maximum: 10, default: 4 },
      },
    },
  },
];

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function rpcOk(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function rpcErr(id: string | number | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

function textResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function executeTool(name: string, args: Record<string, unknown>) {
  switch (name) {
    case 'ilm_search_passages': {
      const query = String(args.query ?? '').trim();
      if (!query) return textResult({ error: 'query is required' }, true);
      const limit = Math.min(20, Math.max(1, Number(args.limit ?? 8) || 8));
      const semantic = args.semantic !== false;
      const texts = Array.isArray(args.texts)
        ? args.texts.filter((t): t is TextId => TextIdSchema.safeParse(t).success)
        : undefined;
      const res = await searchPassages({
        query,
        limit,
        offset: 0,
        includeScores: true,
        semantic,
        expand: true,
        ...(texts && texts.length > 0 ? { filters: { texts } } : {}),
      });
      return textResult({
        query: res.query.query,
        verdict: res.verdict,
        rerankSource: res.rerankSource,
        total: res.total,
        results: res.results.map((r) => ({
          passageKey: r.passage.passageKey,
          textId: r.passage.textId,
          reference: `${r.passage.book} ${r.passage.chapter}:${r.passage.verse}`,
          score: r.score,
          originalText: r.passage.originalText,
          translation: r.passage.translation,
        })),
      });
    }

    case 'ilm_cross_examine_corpora': {
      const query = String(args.query ?? '').trim();
      if (query.length < 2) return textResult({ error: 'query must be at least 2 characters' }, true);
      const res = await crossExamine(query);
      const summary = Object.fromEntries(
        Object.entries(res.resultsByCorpus).map(([textId, c]) => [
          textId,
          {
            verdict: c.verdict,
            topPassages: c.passages.slice(0, 3).map((p) => ({
              passageKey: p.passage.passageKey,
              reference: `${p.passage.book} ${p.passage.chapter}:${p.passage.verse}`,
              score: p.score,
              translation: p.passage.translation,
            })),
          },
        ])
      );
      return textResult({ query: res.query, source: res.source, corpora: summary });
    }

    case 'ilm_compare_passages': {
      const keys = Array.isArray(args.passageKeys)
        ? args.passageKeys.map(String).map((k) => k.trim()).filter(Boolean)
        : [];
      if (keys.length < 2 || keys.length > 8) {
        return textResult({ error: 'passageKeys must contain between 2 and 8 canonical passage keys' }, true);
      }
      const res = await comparePassages({
        passageIds: keys,
        options: {
          includeAlignments: true,
          includeThemes: true,
          includeCrossRefs: false,
          syncScrolling: false,
        },
      });
      return textResult({
        passages: res.passages.map((p) => ({
          passageKey: p.passageKey,
          textId: p.textId,
          reference: `${p.book} ${p.chapter}:${p.verse}`,
          originalText: p.originalText,
          translation: p.translation,
        })),
        alignments: res.alignments,
        sharedThemes: res.sharedThemes,
      });
    }

    case 'ilm_get_passage': {
      const key = String(args.passageKey ?? '').trim();
      if (!key) return textResult({ error: 'passageKey is required' }, true);
      const passage = await getPassageByKey(key);
      if (!passage) return textResult({ error: `Passage not found: ${key}` }, true);
      return textResult(passage);
    }

    case 'ilm_lookup_lexicon': {
      const word = String(args.word ?? '').trim();
      if (!word) return textResult({ error: 'word is required' }, true);
      return textResult(await lookupWord(word));
    }

    case 'ilm_get_figure': {
      const slug = typeof args.slug === 'string' ? args.slug.trim().toLowerCase() : '';
      if (!slug) {
        return textResult({ figures: await listFigures() });
      }
      const limit = Math.min(10, Math.max(1, Number(args.limit ?? 4) || 4));
      const figure = await getFigure(slug, limit);
      if (!figure) return textResult({ error: `Figure not found: ${slug}` }, true);
      return textResult(figure);
    }

    default:
      return null;
  }
}

/** Handle one MCP JSON-RPC 2.0 request. Returns `null` for notifications (HTTP 204/202). */
export async function handleMcpRequest(body: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const id = body.id ?? null;
  const method = body.method;

  if (!method || typeof method !== 'string') {
    return rpcErr(id, -32600, 'Invalid Request: missing method');
  }

  // Notifications carry no id and expect no JSON-RPC response body.
  if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
    return null;
  }

  if (method === 'initialize') {
    return rpcOk(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: {
        name: 'ilm-mcp',
        version: '1.0.0',
      },
    });
  }

  if (method === 'ping') {
    return rpcOk(id, {});
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const params = body.params ?? {};
    const toolName = String(params.name ?? '');
    const toolArgs = (params.arguments && typeof params.arguments === 'object'
      ? params.arguments
      : {}) as Record<string, unknown>;

    const result = await executeTool(toolName, toolArgs);
    if (!result) {
      return rpcErr(id, -32602, `Unknown tool: ${toolName}`);
    }
    return rpcOk(id, result);
  }

  return rpcErr(id, -32601, `Method not found: ${method}`);
}
