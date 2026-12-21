/**
 * Developer API licenses, portable workspaces, and the Square webhook.
 *
 * Key minting and usage inspection are admin-gated; claiming and activating a
 * key are self-serve. The webhook registers its own scope because its raw-body
 * parser must not apply to every JSON route.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { LicenseTierSchema, WorkspaceBundleSchema, type LicenseInfo } from '@ilm/shared';
import { ok, fail, parse, requireAdmin, identityOf } from './shared';
import { boundedString, extractApiKey } from '../lib/security';
import { prisma } from '../services/passage';
import { LIBRARY_COOKIE, cookieOptions } from '../services/library';
import {
  mintLicense,
  verifyLicenseKey,
  getActiveLicenseForWorkspace,
  activateLicenseForWorkspace,
  listLicenses,
  revokeLicense,
  exportWorkspace,
  importWorkspace,
  withUsage,
} from '../services/licenses';
import {
  applySquareSubscriptionEvent,
  claimSquareLicense,
  subscriptionFromEvent,
  verifySquareSignature,
} from '../services/square';
import { recordTraffic } from '../services/traffic';
import { reserveFreeKeySlot } from '../services/free-key';

export async function registerLicenseRoutes(app: FastifyInstance): Promise<void> {
/* ==========================================================================
   Scholar Sync, Developer API Licenses & Portable Workspace Backup
   ========================================================================== */

app.get('/api/license/me', async (request: FastifyRequest, reply: FastifyReply) => {
  reply.header('Cache-Control', 'private, no-store');
  const apiKey = extractApiKey(request.headers);
  if (apiKey) {
    const info = await verifyLicenseKey(apiKey);
    const license = info ? await withUsage(info) : null;
    return ok({ license, authenticatedVia: info ? 'api_key' : 'none' });
  }
  const userId = identityOf(request, reply);
  const info = await getActiveLicenseForWorkspace(userId);
  const license = info ? await withUsage(info) : null;
  return ok({ license, authenticatedVia: info ? 'workspace' : 'none' });
});

/*
 * Self-serve key for a Square subscription.
 *
 * The buyer supplies the subscription id and the email Square has on the
 * customer. Both are checked against Square before anything is minted, and
 * the subscription can be claimed once.
 */
app.post('/api/license/claim', {
  config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
}, async (request: FastifyRequest<{ Body: { subscriptionId?: string; email?: string } }>, reply: FastifyReply) => {
  const subscriptionId = boundedString(request.body?.subscriptionId, 128);
  const email = boundedString(request.body?.email, 200);
  if (!subscriptionId || !email) {
    return fail(reply, 400, 'INVALID_INPUT', 'Subscription id and email are required');
  }

  const result = await claimSquareLicense({ subscriptionId, email });
  if (result.ok) return ok({ rawKey: result.rawKey, license: result.license });

  const status = result.reason === 'not_configured' ? 503 : result.reason === 'already_claimed' ? 409 : 422;
  const messages: Record<string, string> = {
    not_configured: 'Key claiming is not available right now.',
    unknown_subscription: 'No Square subscription was found with that id.',
    not_active: 'That subscription is not active.',
    email_mismatch: 'That email does not match the subscription.',
    already_claimed: 'A key has already been issued for that subscription.',
    plan_not_entitled: 'This subscription is not eligible for a self-serve key.',
  };
  return fail(reply, status, result.reason.toUpperCase(), messages[result.reason] ?? 'Could not claim a key.');
});

const freeKeyDailyCap = (): number => {
  const configured = Number(process.env.FREE_KEY_DAILY_CAP);
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 500;
};

/*
 * Self-serve free developer key: 500 MCP calls per UTC month, 600 req/min,
 * read-only tools. No Square subscription and no email; the key is minted
 * once and returned once. The per-IP rate limit stops casual farming; the
 * daily cap stops a botnet from minting an unbounded number of cheap keys.
 */
app.post(
  '/api/license/dev-free',
  { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
  async (_request, reply) => {
    const cap = freeKeyDailyCap();
    const result = await reserveFreeKeySlot(cap);
    if (!result.allowed) {
      return fail(reply, 429, 'FREE_KEY_CAP', 'Free key issuance reached its daily cap. Try again tomorrow.');
    }
    recordTraffic('api', 'license_free_issued', 0);
    return ok({ rawKey: result.rawKey, license: result.license });
  }
);

app.post('/api/license/activate', {
  config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
}, async (request: FastifyRequest<{ Body: { key?: string } }>, reply: FastifyReply) => {
  const key = boundedString(request.body?.key, 200);
  if (!key) return fail(reply, 400, 'INVALID_INPUT', 'License key is required');

  const currentUserId = identityOf(request, reply);
  const activated = await activateLicenseForWorkspace(key, currentUserId);
  if (!activated) {
    return fail(reply, 401, 'INVALID_LICENSE', 'License key is invalid, expired, or revoked');
  }

  reply.setCookie(LIBRARY_COOKIE, activated.workspaceUserId, cookieOptions());
  return ok({ license: await withUsage(activated.license), synced: true });
});

app.get('/api/workspace/export', async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok(await exportWorkspace(userId));
});

app.post('/api/workspace/import', {
  bodyLimit: 512 * 1024,
  config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const bundle = parse(WorkspaceBundleSchema, request.body);
  return ok(await importWorkspace(userId, bundle));
});

app.post('/api/admin/licenses', async (request: FastifyRequest<{ Body: { tier?: string; email?: string; expiresInDays?: number; dailyQuota?: number; apiDailyQuota?: number; monthlyQuota?: number; isFree?: boolean; rateLimitPerMin?: number; squareSubscriptionId?: string } }>, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;
  const tier = parse(LicenseTierSchema, request.body?.tier ?? 'scholar');
  const days = Number(request.body?.expiresInDays);
  const expiresAt = Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * 86_400_000) : null;
  const dailyQuota = Number(request.body?.dailyQuota);
  const monthlyQuota = Number(request.body?.monthlyQuota);
  const rateLimitPerMin = Number(request.body?.rateLimitPerMin);
  const minted = await mintLicense({
    tier,
    email: request.body?.email ?? null,
    expiresAt,
    ...(Number.isFinite(dailyQuota) && dailyQuota >= 0 ? { dailyQuota } : {}),
    ...(Number.isFinite(Number(request.body?.apiDailyQuota)) && Number(request.body?.apiDailyQuota) >= 0
      ? { apiDailyQuota: Number(request.body?.apiDailyQuota) }
      : {}),
    ...(Number.isFinite(monthlyQuota) && monthlyQuota >= 0 ? { monthlyQuota } : {}),
    ...(typeof request.body?.isFree === 'boolean' ? { isFree: request.body.isFree } : {}),
    ...(Number.isFinite(rateLimitPerMin) && rateLimitPerMin > 0 ? { rateLimitPerMin } : {}),
    ...(request.body?.squareSubscriptionId?.trim()
      ? { squareSubscriptionId: request.body.squareSubscriptionId.trim() }
      : {}),
  });
  return ok(minted);
});

/**
 * Mint a batch of reader keys for a class pass (up to the 30-seat cap).
 *
 * The keys are not linked to the class subscription id, so the class renewal
 * re-mints them at the next quarter; the batch endpoint is intentionally
 * explicit about quotas and expiry so an operator cannot create a silent
 * unlimited key. Raw keys are returned once, like every other mint.
 */
app.post('/api/admin/licenses/batch', async (request: FastifyRequest<{ Body: { tier?: string; count?: number; email?: string; expiresInDays?: number; dailyQuota?: number; apiDailyQuota?: number; monthlyQuota?: number; rateLimitPerMin?: number; isFree?: boolean } }>, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;

  const body = request.body ?? {};
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 30) {
    return fail(reply, 400, 'INVALID_INPUT', 'count must be an integer from 1 to 30');
  }
  const tier = parse(LicenseTierSchema, body.tier ?? 'scholar');
  if (tier !== 'scholar' && (body.dailyQuota === undefined || body.monthlyQuota === undefined || body.rateLimitPerMin === undefined)) {
    return fail(reply, 400, 'INVALID_INPUT', 'Non-Scholar batch keys require explicit dailyQuota, monthlyQuota, and rateLimitPerMin');
  }
  const dailyQuota = Number(body.dailyQuota ?? 100);
  const apiDailyQuota = Number(body.apiDailyQuota ?? 0);
  const monthlyQuota = Number(body.monthlyQuota ?? 1_000);
  const rateLimitPerMin = Number(body.rateLimitPerMin ?? 600);
  if (![dailyQuota, apiDailyQuota, monthlyQuota, rateLimitPerMin].every((value) => Number.isFinite(value) && value >= 0)) {
    return fail(reply, 400, 'INVALID_INPUT', 'Quotas must be finite numbers >= 0');
  }
  const days = body.expiresInDays === undefined ? 90 : Number(body.expiresInDays);
  const expiresAt = Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * 86_400_000) : null;
  const isFree = typeof body.isFree === 'boolean' ? body.isFree : false;

  const keys: { key: string; license: LicenseInfo }[] = [];
  for (let index = 0; index < count; index += 1) {
    const minted = await mintLicense({
      tier,
      email: body.email ?? null,
      expiresAt,
      dailyQuota,
      apiDailyQuota,
      monthlyQuota,
      rateLimitPerMin,
      isFree,
    });
    keys.push({ key: minted.rawKey, license: minted.license });
  }
  return ok({ count: keys.length, keys });
});

/** Per-key MCP usage, the number a quota or an invoice should rest on. */
app.get('/api/admin/mcp-usage', async (request: FastifyRequest<{ Querystring: { days?: string } }>, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;

  const days = Math.min(90, Math.max(1, Number(request.query.days ?? 7) || 7));
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const rows = await prisma.mcpUsageDaily.findMany({
    where: { day: { gte: since } },
    orderBy: [{ day: 'desc' }, { calls: 'desc' }],
    take: 2000,
    include: {
      license: {
        select: { keyPrefix: true, tier: true, email: true, dailyQuota: true, monthlyQuota: true, isFree: true },
      },
    },
  });

  return ok({
    days,
    rows: rows.map((row) => ({
      day: row.day,
      tool: row.tool,
      calls: row.calls,
      errors: row.errors,
      keyPrefix: row.license.keyPrefix,
      tier: row.license.tier,
      email: row.license.email,
      dailyQuota: row.license.dailyQuota,
      monthlyQuota: row.license.monthlyQuota,
      isFree: row.license.isFree,
    })),
  });
});

/*
 * Square subscription webhook.
 *
 * Registered in its own scope so the raw-body parser applies here and not to
 * every JSON route: the signature covers the exact bytes Square sent, and
 * re-serialising the parsed object would change them.
 */
app.register(async (scope) => {
  scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
    (request as FastifyRequest & { rawBody?: Buffer }).rawBody = body as Buffer;
    try {
      done(null, JSON.parse((body as Buffer).toString('utf8')));
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  scope.post('/api/webhooks/square', async (request, reply) => {
    const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim();
    const notificationUrl = process.env.SQUARE_WEBHOOK_URL?.trim();
    if (!signatureKey || !notificationUrl) {
      return fail(reply, 503, 'NOT_CONFIGURED', 'Square webhook is not configured');
    }

    const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
    const header = request.headers['x-square-hmacsha256-signature'];
    const signature = Array.isArray(header) ? header[0] : header;

    if (!rawBody || !verifySquareSignature({ rawBody, header: signature, notificationUrl, signatureKey })) {
      return fail(reply, 401, 'INVALID_SIGNATURE', 'Invalid Square signature');
    }

    const state = subscriptionFromEvent(request.body);
    const applied = state ? await applySquareSubscriptionEvent(state) : { matched: false };
    request.log.info(
      { type: (request.body as { type?: string })?.type, ...applied },
      'square webhook'
    );

    // Always 200 once verified: a non-2xx would make Square retry an event
    // that may never match a license.
    return ok({ received: true, ...applied });
  });
});

app.get('/api/admin/licenses', async (request: FastifyRequest, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;
  return ok({ licenses: await listLicenses() });
});

app.delete('/api/admin/licenses/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const denied = requireAdmin(request, reply);
  if (denied) return denied;
  const revoked = await revokeLicense(request.params.id);
  return ok({ revoked });
});
}
