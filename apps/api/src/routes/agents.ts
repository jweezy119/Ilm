/**
 * Agent-native discovery and the hosted MCP endpoint.
 *
 * /llms.txt, /openapi.json and the MCP server card are how an agent finds out
 * what this service is; POST /mcp is how it asks. The Savant and audit routes
 * live here too because they are the same audience: a caller that wants a
 * machine-readable answer with no prose.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHash } from 'node:crypto';
import { SavantScopeIdSchema, TextIdSchema } from '@ilm/shared';
import { getManifestFingerprint } from '../lib/corpus-fingerprint';
import { ok, fail, savantSubjectOf } from './shared';
import { LruCache, cached, catalogueCache } from '../lib/corpus-cache';
import { prisma } from '../services/passage';
import { extractApiKey, cleanUserText } from '../lib/security';
import { auditText, MAX_AUDIT_TEXT_CHARS } from '../services/audit';
import { getSavantClient } from '../services/savant';
import { runSavantDeepRead, SAVANT_SCOPES } from '../services/savant-deep-read';
import { getSavantQuota, SavantQuotaError } from '../services/savant-quota';
import { recordSavantObservation } from '../services/observability';
import { buildOpenApiSpec, LLMS_FULL_TXT, LLMS_TXT } from '../services/openapi';
import { buildMcpServerCard, handleMcpPayload } from '../services/mcp';
import { isSavantTool } from '../services/mcp/tools';
import { verifyLicenseKey } from '../services/licenses';
import { consumeMcpQuota } from '../services/mcp-usage';
import { savantLimitForLicense } from '../services/savant-quota';
import { recordTraffic } from '../services/traffic';

export async function registerAgentRoutes(app: FastifyInstance): Promise<void> {
const auditCache = new LruCache<Awaited<ReturnType<typeof auditText>>>({
  ttlMs: 10 * 60_000,
  max: 256,
});

app.post(
  '/api/audit',
  {
    bodyLimit: 64 * 1024,
  },
  async (request: FastifyRequest<{ Body: { text?: string } }>, reply: FastifyReply) => {
    const text = typeof request.body?.text === 'string' ? request.body.text.trim() : '';
    if (!text) {
      return fail(reply, 400, 'VALIDATION_ERROR', 'text is required');
    }
    if (text.length > MAX_AUDIT_TEXT_CHARS) {
      return fail(
        reply,
        400,
        'VALIDATION_ERROR',
        `text must be at most ${MAX_AUDIT_TEXT_CHARS.toLocaleString()} characters`
      );
    }
    reply.header('Cache-Control', 'no-store');
    const cacheKey = `audit:${createHash('sha256').update(text).digest('hex')}`;
    const result = await cached(cacheKey, () => auditText(text), auditCache);
    return ok(result);
  }
);

app.get('/api/savant/scopes', async (_request, reply: FastifyReply) => {
  const savant = getSavantClient().health();
  reply.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  return ok({
    scopes: SAVANT_SCOPES,
    savant: {
      configured: savant.configured,
      model: savant.model,
      budgetExhausted: savant.budget.exhausted,
      circuit: savant.circuit,
    },
  });
});

/**
 * The caller's own Savant allowance, so the UI can show what is left before a
 * reader spends a request finding out. Private: it is keyed to a cookie or key.
 */
app.get('/api/savant/quota', async (request, reply: FastifyReply) => {
  const subject = await savantSubjectOf(request, reply);
  reply.header('Cache-Control', 'private, no-store');
  return ok(await getSavantQuota(subject));
});

// Compact canon bundle (~12,200 passages) for the opt-in OPFS Dedicated Worker
// local search index. Schema-versioned with weak ETag + 304 Not Modified so
// mobile revalidations transfer 0 bytes.
app.get('/api/corpus/compact', async (request: FastifyRequest<{ Querystring: { texts?: string } }>, reply: FastifyReply) => {
  // Opt-in expanded scopes (Phase 2.2): ?texts=quran,torah serves exactly those
  // texts; absent, the original compact canon. Validated against the schema.
  const rawTexts = typeof request.query?.texts === 'string' ? request.query.texts : '';
  const requestedTexts = rawTexts
    ? rawTexts.split(',').map((t) => t.trim()).filter((t) => TextIdSchema.safeParse(t).success)
    : [];
  const scopeKey = requestedTexts.length ? [...requestedTexts].sort().join(',') : 'all-compact';
  const cachedEntry = await cached(
    `corpus:compact:v1:${scopeKey}`,
    async () => {
      const rows = await prisma.passage.findMany({
        where: requestedTexts.length
          ? { textId: { in: requestedTexts } }
          : {
              OR: [
                { textId: { in: ['quran', 'gita', 'dhammapada', 'tao', 'enoch'] } },
                { textId: 'nt', bookSlug: { in: ['Matthew', 'Mark', 'Luke', 'John'] } },
              ],
            },
        select: {
          passageKey: true,
          textId: true,
          bookSlug: true,
          chapterNum: true,
          verseNum: true,
          primaryTranslation: true,
        },
        orderBy: [{ textId: 'asc' }, { verseOrder: 'asc' }],
      });
      const payload = {
        schemaVersion: 1 as const,
        scope: scopeKey,
        fingerprint: getManifestFingerprint(),
        count: rows.length,
        passages: rows.map((r) => [
          r.passageKey,
          r.textId,
          r.bookSlug,
          r.chapterNum,
          r.verseNum,
          r.primaryTranslation,
        ]),
      };
      const digest = createHash('sha256')
        .update(`${payload.schemaVersion}:${scopeKey}:${payload.count}:${rows[0]?.passageKey ?? ''}:${rows[rows.length - 1]?.passageKey ?? ''}`)
        .digest('hex')
        .slice(0, 12);
      return { payload, etag: `W/"compact-v1-${payload.count}-${digest}"` };
    },
    catalogueCache
  );

  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  reply.header('ETag', cachedEntry.etag);
  reply.header('X-Compact-Count', String(cachedEntry.payload.count));

  const ifNoneMatch = request.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === cachedEntry.etag) {
    return reply.code(304).send();
  }

  return ok(cachedEntry.payload);
});

app.post(
  '/api/savant/deep-read',
  {
    // 3/min anonymous and 30/min licensed are in lib/quotas; a tiny body
    // because the route is model-heavy and should not accept a large prompt.
    bodyLimit: 16 * 1024,
  },
  async (
    request: FastifyRequest<{ Body: { scope?: string; query?: string } }>,
    reply: FastifyReply
  ) => {
    const parsedScope = SavantScopeIdSchema.safeParse(request.body?.scope);
    if (!parsedScope.success) {
      return fail(reply, 400, 'VALIDATION_ERROR', 'Valid scope is required');
    }
    const query = cleanUserText(request.body?.query, 400);
    if (query.length < 3 || query.length > 400) {
      return fail(reply, 400, 'VALIDATION_ERROR', 'query must be between 3 and 400 characters');
    }
    reply.header('Cache-Control', 'no-store');
    const started = performance.now();
    const subject = await savantSubjectOf(request, reply);
    let result;
    try {
      result = await runSavantDeepRead(parsedScope.data, query, { quotaSubject: subject });
    } catch (error) {
      if (error instanceof SavantQuotaError) {
        // The allowance, not the rate limit: the body says what a client would
        // have to change, and the quota is carried so the UI can offer an upgrade.
        return fail(reply, 429, 'SAVANT_QUOTA_EXHAUSTED', 'Savant deep-read allowance exhausted', {
          quota: error.quota,
        });
      }
      throw error;
    }
    const durationMs = performance.now() - started;
    const telemetry = result.telemetry;
    const cached = telemetry.cached;
    const obs = recordSavantObservation({
      scope: parsedScope.data,
      source: result.source,
      fallbackReason: result.fallbackReason,
      cached,
      inputTokens: cached ? 0 : telemetry.inputTokens,
      cachedInputTokens: cached ? 0 : telemetry.cachedInputTokens,
      estimatedCostUsd: cached ? 0 : telemetry.estimatedCostUsd,
      durationMs: cached ? 1 : durationMs,
      passagesRead: cached ? 0 : telemetry.passagesRead,
      findingsCount: cached ? 0 : result.findings.length,
    });
    request.log.info(
      {
        event: 'savant.deep_read',
        ...obs,
      },
      'savant deep-read completed'
    );
    return ok(result);
  }
);

/* ==========================================================================
   Agent-Native Discovery (/llms.txt, /openapi.json) & Hosted MCP (POST /mcp)
   ========================================================================== */

app.get('/llms.txt', async (_request, reply: FastifyReply) => {
  reply
    .header('Content-Type', 'text/plain; charset=utf-8')
    .header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return LLMS_TXT;
});

app.get('/llms-full.txt', async (_request, reply: FastifyReply) => {
  reply
    .header('Content-Type', 'text/markdown; charset=utf-8')
    .header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return LLMS_FULL_TXT;
});

app.get('/openapi.json', async (_request, reply: FastifyReply) => {
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return buildOpenApiSpec();
});

app.get('/.well-known/mcp.json', async (_request, reply: FastifyReply) => {
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return buildMcpServerCard();
});

app.get('/.well-known/mcp/server-card.json', async (_request, reply: FastifyReply) => {
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return buildMcpServerCard();
});

app.get('/mcp', async (_request, reply: FastifyReply) => {
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return buildMcpServerCard();
});

app.delete('/mcp', async (_request, reply: FastifyReply) => {
  return reply.status(204).send();
});

app.post('/mcp', {
  // A JSON-RPC batch is capped at 20 items in the dispatcher; bounding the body
  // keeps one caller from spending the instance on a single post. MCP v2.2.0
  // compatibility: /mcp stays anonymous by design and keeps its own 60/min
  // bucket rather than the expensive-route gate.
  bodyLimit: 256 * 1024,
  config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
}, async (request: FastifyRequest, reply: FastifyReply) => {
  reply.header('Cache-Control', 'no-store');

  /*
   * A key is optional for discovery but is the only identity an agent has.
   * With one, the caller is metered per tool and held to the license's daily
   * quota; without one it stays anonymous and only the aggregate traffic
   * counters see it.
   */
  const rawKey = extractApiKey(request.headers);
  const license = rawKey ? await verifyLicenseKey(rawKey) : null;
  if (rawKey && (!license || license.status !== 'active')) {
    return fail(reply, 401, 'INVALID_LICENSE', 'API key is invalid, expired, or revoked');
  }

  // Only tool calls cost quota; initialize/list/read are free.
  const payload = request.body;
  const items = Array.isArray(payload) ? payload.slice(0, 20) : [payload];
  const toolCalls = items.filter(
    (item) => (item as { method?: string } | null)?.method === 'tools/call'
  ).length;
  const toolNames = items.map(
    (item) => (item as { params?: { name?: string } } | null)?.params?.name
  );
  const savantCalls = toolNames.filter((name): name is string => typeof name === 'string' && isSavantTool(name)).length;
  const readOnlyCalls = toolCalls - savantCalls;

  if (license && readOnlyCalls > 0) {
    // `monthlyQuota` is the read-only bucket. Savant calls are metered by the
    // research handler so an exhausted allowance can offer x402 instead of
    // failing the whole batch here.
    const quota = await consumeMcpQuota(license.id, license.dailyQuota, license.monthlyQuota, readOnlyCalls);
    if (!quota.allowed) {
      recordTraffic('api', 'quota_exceeded', 0);
      const monthly = quota.limit === 'monthly';
      return fail(
        reply,
        429,
        monthly ? 'MONTHLY_QUOTA_EXCEEDED' : 'QUOTA_EXCEEDED',
        monthly
          ? `Monthly read-only MCP quota reached for this key (${license.monthlyQuota} calls/month).`
          : `Daily read-only MCP quota reached for this key (${license.dailyQuota} calls).`,
        {
          quota: {
            readOnly: { bucket: 'read_only', limit: monthly ? license.monthlyQuota : license.dailyQuota },
            savant: { bucket: 'savant', limit: license.savantQuota ?? savantLimitForLicense(license.tier, license.isFree) },
          },
          hint: 'Upgrade for a larger read-only allowance, or use x402 pay-per-call for model-backed tools.',
        }
      );
    }
  }

  const response = await handleMcpPayload(
    request.body ?? {},
    license
      ? {
          licenseId: license.id,
          licenseIsFree: license.isFree,
          savantQuota: license.savantQuota ?? savantLimitForLicense(license.tier, license.isFree),
        }
      : undefined
  );
  if (response === null) {
    return reply.status(202).send();
  }
  return reply.status(200).send(response);
});
}
