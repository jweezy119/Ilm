/**
 * Route quotas: anonymous vs licensed, plus a per-key daily cap.
 *
 * fastify-rate-limit already gives a fixed-window per-key/per-IP counter. This
 * module supplies the limit for each route and optionally consumes a daily
 * counter before the handler runs. Anonymous and API-key buckets are separate
 * by construction: a key never shares an IP bucket, and an anonymous caller
 * never inherits a key's headroom.
 *
 * The defaults here are the abuse-plan values, not universal law. They are
 * deliberately low for model-heavy routes and high for literal reads; the web
 * app's normal reader traffic (a handful of searches per session) stays well
 * below them. If a legitimate cohort needs more, raise the route or add a
 * tier; do not raise the global 600 to cover a single expensive route.
 */

import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { extractApiKey } from './security';
import { verifyLicenseKey } from '../services/licenses';
import { requestIdentity } from './edge-trust';
import { prisma } from '../services/passage';

export interface RouteQuota {
  /** Anonymous requests per the global window (default 60s). */
  anonymousMax?: number;
  /** Licensed requests per the global window; defaults to the license rate. */
  keyMax?: number;
  /** Consume licenses.apiDailyQuota before the handler when > 0. */
  apiDailyQuota?: boolean;
}

const routeQuotas: Record<string, RouteQuota> = {
  '/api/search': { anonymousMax: 30, keyMax: 600, apiDailyQuota: true },
  '/api/search/intent': { anonymousMax: 120, keyMax: 600, apiDailyQuota: true },
  '/api/search/suggest': { anonymousMax: 120, keyMax: 600 },
  '/api/cross-examine': { anonymousMax: 10, keyMax: 600, apiDailyQuota: true },
  '/api/weigh': { anonymousMax: 10, keyMax: 600, apiDailyQuota: true },
  '/api/recommendations': { anonymousMax: 20, keyMax: 600, apiDailyQuota: true },
  '/api/tts': { anonymousMax: 10, keyMax: 600, apiDailyQuota: true },
  '/api/lexicon': { anonymousMax: 60, keyMax: 600 },
  '/api/compare': { anonymousMax: 10, keyMax: 600, apiDailyQuota: true },
  '/api/audit': { anonymousMax: 30, keyMax: 600 },
  '/api/savant/deep-read': { anonymousMax: 3, keyMax: 30, apiDailyQuota: true },
  '/api/events': { anonymousMax: 120, keyMax: 600 },
};

export function routeQuota(request: FastifyRequest): RouteQuota {
  return routeQuotas[request.routeOptions?.url ?? ''] ?? {};
}

/** The per-minute limit fastify-rate-limit should use for this request. */
export async function resolveRateLimitMax(request: FastifyRequest): Promise<number> {
  const quota = routeQuota(request);
  const identity = await requestIdentity(request);
  if (identity.kind === 'key') {
    const rawKey = extractApiKey(request.headers);
    const license = rawKey ? await verifyLicenseKey(rawKey) : null;
    const licenseLimit = license && license.status === 'active' ? license.rateLimitPerMin : 600;
    return quota.keyMax ?? licenseLimit;
  }
  return quota.anonymousMax ?? Number(process.env.RATE_LIMIT_MAX ?? 600);
}

/**
 * Consume one unit against a key's daily cap. A limit of zero is unlimited.
 * The increment is a conditional INSERT/UPDATE, so concurrent requests cannot
 * both spend the last unit.
 */
export async function consumeApiDailyQuota(
  licenseId: string,
  limit: number
): Promise<{ allowed: true; used: number } | { allowed: false; used: number }> {
  if (limit <= 0) return { allowed: true, used: 0 };
  const day = new Date().toISOString().slice(0, 10);
  const id = randomUUID();

  // Insert-if-missing first, then a single conditional update. The insert is
  // harmless when the row exists; the update's WHERE is the cap.
  await prisma.$executeRaw`
    INSERT INTO api_quota_daily (id, license_id, day, used, updated_at)
    VALUES (${id}, ${licenseId}, ${day}, 0, now())
    ON CONFLICT (license_id, day) DO NOTHING
  `;

  const rows = await prisma.$queryRaw<Array<{ used: number }>>`
    UPDATE api_quota_daily
    SET used = used + 1, updated_at = now()
    WHERE license_id = ${licenseId} AND day = ${day} AND used < ${limit}
    RETURNING used
  `;
  if (rows.length === 0) {
    const existing = await prisma.apiQuotaDaily.findUnique({
      where: { licenseId_day: { licenseId, day } },
      select: { used: true },
    });
    return { allowed: false, used: existing?.used ?? limit };
  }
  return { allowed: true, used: Number(rows[0]!.used) };
}

/** Pre-handler for licensed expensive routes: enforce the optional daily cap. */
export async function apiDailyQuotaPreHandler(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const identity = await requestIdentity(request);
  if (identity.kind !== 'key' || !identity.licenseId) return;

  const rawKey = extractApiKey(request.headers);
  const license = rawKey ? await verifyLicenseKey(rawKey) : null;
  const limit = license?.apiDailyQuota ?? 0;
  if (limit <= 0) return;

  const result = await consumeApiDailyQuota(identity.licenseId, limit);
  if (!result.allowed) {
    const resetMs = new Date(`${new Date().toISOString().slice(0, 10)}T23:59:59.999Z`).getTime() - Date.now();
    reply.header('Retry-After', String(Math.max(1, Math.ceil(resetMs / 1000))));
    return reply.code(429).send({
      success: false,
      error: {
        code: 'API_DAILY_QUOTA_EXCEEDED',
        message: `This API key has reached its daily limit of ${limit} expensive requests.`,
        details: { limit, used: result.used, resetUtc: new Date().toISOString().slice(0, 10) },
      },
    });
  }
}
