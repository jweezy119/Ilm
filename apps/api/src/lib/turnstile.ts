/**
 * Optional Cloudflare Turnstile for anonymous expensive routes.
 *
 * Disabled by default: setting TURNSTILE_ENABLED=0 (or leaving it unset) leaves
 * behavior exactly as before. When enabled, the first 25 expensive requests per
 * IP per hour pass without a token; beyond that the route requires a token.
 * API keys are never challenged, and /api/search/suggest is deliberately
 * excluded because it is a cheap literal lookup, not a model call.
 *
 * The token is verified server-side with Cloudflare's siteverify endpoint. If
 * verification is misconfigured (enabled but no secret) the route fails closed
 * with 503 rather than silently allowing traffic. A failed verification is 403;
 * a missing token after the threshold is 428, which a client can branch on.
 *
 * Web UI follow-up: the client should render a Turnstile widget and retry the
 * original request with the token when it sees 428/TURNSTILE_REQUIRED. This PR
 * intentionally does not change browser copy; the API contract is explicit.
 */

import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { clientIp, requestIdentity, rateLimitIp } from './edge-trust';

const ENABLED = process.env.TURNSTILE_ENABLED === '1';
const SECRET = process.env.TURNSTILE_SECRET_KEY?.trim() ?? '';
const THRESHOLD = Math.max(1, Number(process.env.TURNSTILE_THRESHOLD ?? 25) || 25);
const WINDOW_MS = 60 * 60 * 1000;

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function bucketKey(request: FastifyRequest): string {
  // /64 for IPv6: address rotation inside a subscriber prefix must not reset
  // the anonymous challenge threshold.
  const ip = rateLimitIp(request);
  const route = request.routeOptions?.url ?? 'unknown';
  return `${route}:${createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
}

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function tokenFrom(request: FastifyRequest): string {
  const header = request.headers['x-cloudflare-turnstile-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const body = request.body as { 'cf-turnstile-response'?: unknown } | undefined;
  if (body && typeof body['cf-turnstile-response'] === 'string') return body['cf-turnstile-response'];
  return '';
}

async function verify(token: string, remoteip: string): Promise<boolean> {
  const body = new URLSearchParams({ secret: SECRET, response: token });
  if (remoteip) body.set('remoteip', remoteip);
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return false;
    const payload = (await response.json()) as { success?: boolean };
    return payload.success === true;
  } catch {
    return false;
  }
}

/** Pre-handler: challenge anonymous expensive traffic only after the threshold. */
export async function turnstilePreHandler(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!ENABLED) return;
  if (!SECRET) {
    reply.code(503).send({
      success: false,
      error: { code: 'TURNSTILE_NOT_CONFIGURED', message: 'Turnstile is enabled but TURNSTILE_SECRET_KEY is missing' },
    });
    return;
  }

  const identity = await requestIdentity(request);
  if (identity.kind === 'key') return;

  const now = Date.now();
  prune(now);
  const key = bucketKey(request);
  const bucket = buckets.get(key) ?? { count: 0, resetAt: now + WINDOW_MS };
  if (bucket.count < THRESHOLD) {
    bucket.count += 1;
    buckets.set(key, bucket);
    return;
  }

  const token = tokenFrom(request);
  if (!token) {
    reply.header('Retry-After', '60');
    return reply.code(428).send({
      success: false,
      error: {
        code: 'TURNSTILE_REQUIRED',
        message: 'A verification token is required for further searches from this address.',
        details: { retryAfterSeconds: 60 },
      },
    });
  }
  if (!(await verify(token, clientIp(request)))) {
    reply.code(403).send({
      success: false,
      error: { code: 'TURNSTILE_INVALID', message: 'The verification token is invalid or expired' },
    });
    return;
  }
}
