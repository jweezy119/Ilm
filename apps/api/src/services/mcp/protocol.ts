/**
 * Model Context Protocol (MCP) JSON-RPC 2.0 Dispatcher & Server Card
 *
 * Supports:
 *   - `initialize`, `notifications/initialized`, `ping`
 *   - `tools/list`, `tools/call` (11 annotated primary-source tools)
 *   - `resources/list`, `resources/templates/list`, `resources/read` (`ilm://...`)
 *   - `prompts/list`, `prompts/get` (4 scholarly zero-hallucination prompts)
 *   - JSON-RPC 2.0 single requests and batch arrays
 */

import { CORPUS_MANIFEST } from '@ilm/shared';
import { MCP_TOOLS, executeTool } from './tools';
import { MCP_RESOURCES, MCP_RESOURCE_TEMPLATES, readResource } from './resources';
import { MCP_PROMPTS, renderPrompt } from './prompts';
import { recordTraffic } from '../traffic';
import { recordMcpCallKind } from '../observability';
import { recordMcpUsage } from '../mcp-usage';
import { getSavantQuota, savantLimitForLicense, SavantQuotaError } from '../savant-quota';
import { isSavantTool } from '../mcp/tools';
import { getPaidToolWrapper, isPaymentRequiredError, PAID_TOOLS } from '../x402';

/**
 * Protocol versions this server can speak, newest first.
 *
 * 2025-06-18 is the one that added structured tool output (`outputSchema` and
 * `structuredContent`), which this server emits. The older versions are still
 * accepted: the request shapes this server relies on are compatible, and
 * refusing them would drop working clients for no gain.
 *
 * The spec's negotiation rule is followed in `initialize`: echo the client's
 * version when it is supported, otherwise answer with the newest one and let
 * the client decide whether it can proceed.
 */
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

/** The newest supported version, advertised when a client asks for an unknown one. */
export const MCP_PROTOCOL_VERSION = MCP_SUPPORTED_PROTOCOL_VERSIONS[0];

/**
 * The Ilm MCP release, stated once.
 *
 * `initialize` and the server card report the same server, and they used to
 * carry separate literals that drifted: agents were told 2.0.0 while the card
 * and the README said 2.2.0. One constant means they cannot disagree again.
 */
export const MCP_SERVER_VERSION = '2.2.0';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export const MCP_SERVER_INSTRUCTIONS = [
  `Ilm (علم) is a zero-prose primary-source sacred text comparison engine covering ${passages} passages across ${texts} texts in ${traditions} traditions: Quran, Torah, Talmud (Mishnah), Old Testament, New Testament, Book of Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching.`,
  'Always preserve exact canonical passageKeys (e.g. quran:2:1:255, nt:John:3:16, gita:bhagavad-gita:2:47), clickable Ilm passage URLs returned by tools, and explicit provenance (jev | laya | local | derived).',
  'When a corpus verdict is `unaddressed`, report that silence honestly instead of forcing a weak match.',
  'Use `ilm_verify_citation` to verify any quoted scripture before presenting it, `ilm_get_chapter_context` to check surrounding verses before quoting, and `excludeKeys` on `ilm_search_passages` to page past passages you already read.',
].join(' ');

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

/** Handle one MCP JSON-RPC 2.0 request. Returns `null` for notifications (HTTP 202). */
/** Identity carried from the HTTP layer, when the caller presented a key. */
export interface McpContext {
  licenseId?: string;
  /** Free keys may use read-only tools but not the paid research tools. */
  licenseIsFree?: boolean;
  /** Per-key Savant/deep-read monthly cap, when the caller has a license. */
  savantQuota?: number;
}

export async function handleMcpRequest(body: JsonRpcRequest, context?: McpContext): Promise<JsonRpcResponse | null> {
  if (!body || typeof body !== 'object') {
    return rpcErr(null, -32600, 'Invalid Request');
  }
  const id = body.id !== undefined ? body.id : null;
  const method = body.method;
  const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;

  if (body.jsonrpc !== '2.0' || typeof method !== 'string') {
    return rpcErr(id, -32600, 'Invalid JSON-RPC 2.0 request');
  }

  // Notifications have no id and require no JSON-RPC reply.
  if (method.startsWith('notifications/')) {
    return null;
  }

  if (method === 'initialize') {
    const requestedVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : undefined;
    const protocolVersion =
      requestedVersion && (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
        ? requestedVersion
        : MCP_PROTOCOL_VERSION;

    return rpcOk(id, {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: {
        name: 'ilm-mcp',
        version: MCP_SERVER_VERSION,
      },
      instructions: MCP_SERVER_INSTRUCTIONS,
    });
  }

  if (method === 'ping') {
    return rpcOk(id, {});
  }

  if (method === 'tools/list') {
    return rpcOk(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object'
      ? params.arguments
      : {}) as Record<string, unknown>;

    const startedAt = Date.now();

    const execute = async (callArgs: Record<string, unknown>, allowOverage = false) => {
          const result = await executeTool(toolName, callArgs, {
            licenseId: context?.licenseId,
            savantLimit: context?.savantQuota,
            allowOverage,
          });
          recordTraffic('mcp', toolName, Date.now() - startedAt, !result);
                recordMcpUsage(context?.licenseId, toolName, !result);
                recordMcpCallKind(isSavantTool(toolName) ? 'savant' : 'read_only');
                return result;
        };

        try {
          /*
           * `ilm_weigh` is a read-only tool: keyed free/paid callers get it from
           * their read-only quota; only anonymous callers pay per call.
           * `ilm_research` is Savant-metered. A keyed caller with remaining
           * allowance executes free; an exhausted allowance gets x402 pay-per-call
           * (or a structured quota error when x402 is not configured).
           */
          const paidTool = PAID_TOOLS[toolName];
          const savantLimit = context?.savantQuota ??
            (context?.licenseId ? savantLimitForLicense('developer', Boolean(context.licenseIsFree)) : 0);
          let savantRemaining = 0;
          if (toolName === 'ilm_research' && context?.licenseId) {
            const quota = await getSavantQuota({
              subjectKey: `license:${context.licenseId}`,
              tier: 'developer',
              licenseId: context.licenseId,
              savantLimit,
            });
            savantRemaining = quota.remaining;
          }
          const requiresPayment = Boolean(paidTool) && (
            (toolName === 'ilm_weigh' && !context?.licenseId) ||
            (toolName === 'ilm_research' && (!context?.licenseId || savantRemaining <= 0))
          );
          const paid = requiresPayment ? await getPaidToolWrapper(toolName, paidTool ?? '') : null;

          if (requiresPayment && !paid) {
            if (toolName === 'ilm_research' && context?.licenseId) {
              const quota = await getSavantQuota({
                subjectKey: `license:${context.licenseId}`,
                tier: 'developer',
                licenseId: context.licenseId,
                savantLimit,
              });
              return rpcErr(id, -32002,
                          `Savant deep-read allowance exhausted (${quota.used}/${quota.limit} this month).`,
                          { code: 'SAVANT_QUOTA_EXHAUSTED', quota, hint: 'Enable x402 pay-per-call or upgrade for a larger allowance.' });
            }
            return rpcErr(id, -32002, 'This tool requires a one-time payment.',
              { code: 'PAYMENT_REQUIRED', hint: 'Configure x402 or use an API key with an active allowance.' });
          }

          if (paid) {
            const handler = paid(async (callArgs) => {
                      // The x402 payment is the overage charge; do not also spend an
                      // included allowance for this call.
                      const result = await execute(callArgs, true);
                      if (!result) throw new Error(`Unknown tool: ${toolName}`);
                      return result;
                    });
            const meta = (params._meta && typeof params._meta === 'object' ? params._meta : {}) as Record<string, unknown>;
            return rpcOk(id, await handler(args, { _meta: meta }));
          }

          const result = await execute(args);
          if (!result) {
            return rpcErr(id, -32602, `Unknown tool: ${toolName}`);
          }
          return rpcOk(id, result);
        } catch (error) {
          // A payment challenge is a normal reply, not a failed tool call.
          if (isPaymentRequiredError(error)) {
            return rpcErr(id, error.code, error.message, error.data);
          }
          if (error instanceof SavantQuotaError) {
                    return rpcErr(id, -32002, error.message, {
                      code: 'SAVANT_QUOTA_EXHAUSTED',
                      quota: error.quota,
                      hint: 'Enable x402 pay-per-call or upgrade for a larger allowance.',
                    });
                  }
          recordTraffic('mcp', toolName, Date.now() - startedAt, true);
          recordMcpUsage(context?.licenseId, toolName, true);
          recordMcpCallKind(isSavantTool(toolName) ? 'savant' : 'read_only');
          const message = error instanceof Error ? error.message : 'Tool execution failed';
          return rpcOk(id, {
            content: [{ type: 'text', text: JSON.stringify({ error: message }) }],
            structuredContent: { error: message },
            isError: true,
          });
        }
  }

  if (method === 'resources/list') {
    return rpcOk(id, { resources: MCP_RESOURCES });
  }

  if (method === 'resources/templates/list') {
    return rpcOk(id, { resourceTemplates: MCP_RESOURCE_TEMPLATES });
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    if (!uri) {
      return rpcErr(id, -32602, 'uri parameter is required');
    }
    try {
      const resource = await readResource(uri);
      if (!resource) {
        return rpcErr(id, -32002, `Resource not found: ${uri}`);
      }
      return rpcOk(id, resource);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Resource read failed';
      return rpcErr(id, -32603, message);
    }
  }

  if (method === 'prompts/list') {
    return rpcOk(id, { prompts: MCP_PROMPTS });
  }

  if (method === 'prompts/get') {
    const promptName = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments && typeof params.arguments === 'object'
      ? params.arguments
      : {}) as Record<string, unknown>;
    const rendered = renderPrompt(promptName, args);
    if (!rendered) {
      return rpcErr(id, -32602, `Unknown prompt or missing required arguments: ${promptName}`);
    }
    return rpcOk(id, rendered);
  }

  return rpcErr(id, -32601, `Method not found: ${method}`);
}

/**
 * Handle either a single JSON-RPC request or a JSON-RPC 2.0 batch array.
 * Returns `null` when all items were notifications.
 */
export async function handleMcpPayload(
  payload: unknown,
  context?: McpContext
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return rpcErr(null, -32600, 'Empty JSON-RPC batch');
    }
    const capped = payload.slice(0, 20);
    const results = await Promise.all(
      capped.map((item) => handleMcpRequest(item as JsonRpcRequest, context))
    );
    const responses = results.filter((r): r is JsonRpcResponse => r !== null);
    return responses.length > 0 ? responses : null;
  }
  return handleMcpRequest(payload as JsonRpcRequest, context);
}

/**
 * Machine-readable MCP Server Card served at `GET /.well-known/mcp.json`,
 * `GET /.well-known/mcp/server-card.json`, and `GET /mcp`.
 */
export function buildMcpServerCard(baseUrl = 'https://ilm-api.fly.dev') {
  const origin = baseUrl.replace(/\/$/, '');
  const siteOrigin = (process.env.PUBLIC_SITE_URL || 'https://yadailm.org').replace(/\/$/, '');
  return {
    name: 'ilm-mcp',
    version: MCP_SERVER_VERSION,
    title: 'Ilm (علم) — Zero-Prose Sacred Text Grounding MCP Server',
    description:
      `Primary-source search, one-shot document citation auditing (with verse ranges and Arabic/Hebrew parsing), anti-hallucination citation verification, statement weighing (with optional structured reasoning, counter-term checks, traditionAlignmentScore, and verified figure counts), cross-corpus silence verdicts, chapter context windows, relation graph walking, 11 shared figures, and 6-script + English published lexicons across ${passages} passages in ${texts} texts and ${traditions} traditions. Zero generated commentary.`,
    protocolVersion: MCP_PROTOCOL_VERSION,
    supportedProtocolVersions: MCP_SUPPORTED_PROTOCOL_VERSIONS,
    transport: {
      type: 'streamable-http',
      endpoint: `${origin}/mcp`,
    },
    authentication: {
      optional: true,
      schemes: ['X-API-Key', 'Bearer', 'x402'],
      anonymousRateLimitPerMin: 600,
      developerRateLimitPerMin: 1200,
      docsUrl: `${siteOrigin}/en/developers`,
    },
    capabilities: {
      tools: MCP_TOOLS.map((t) => ({
        name: t.name,
        title: t.annotations.title,
        readOnly: t.annotations.readOnlyHint,
      })),
      resources: MCP_RESOURCES.map((r) => r.uri),
      resourceTemplates: MCP_RESOURCE_TEMPLATES.map((t) => t.uriTemplate),
      prompts: MCP_PROMPTS.map((p) => p.name),
    },
    zeroProse: true,
    license: 'AGPL-3.0',
    repository: 'https://github.com/jweezy119/Ilm',
  };
}
