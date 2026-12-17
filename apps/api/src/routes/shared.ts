/**
 * Helpers every route module shares.
 *
 * Responses use one envelope everywhere: { success, data } or
 * { success, error }. Keeping the builders here is what makes that true rather
 * than aspirational.
 */

import { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../lib/errors';
import { resolveIdentity, cookieOptions, LIBRARY_COOKIE } from '../services/library';
import { extractApiKey } from '../lib/security';
import { getActiveLicenseForWorkspace, verifyLicenseKey } from '../services/licenses';
import { deviceSubject, ipSubject, tierForLicense, savantLimitForLicense, type SavantSubject } from '../services/savant-quota';

export const ok = (data: unknown) => ({ success: true as const, data });

export function fail(reply: FastifyReply, status: number, code: string, message: string, details?: unknown) {
  return reply.status(status).send({ success: false, error: { code, message, ...(details ? { details } : {}) } });
}

export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Request body failed validation', result.error.flatten());
  }
  return result.data;
}

function isAdminAuthorized(request: FastifyRequest): boolean {
  const expected = process.env.ADMIN_TOKEN?.trim();
  if (!expected) return false;
  const auth = request.headers.authorization ?? '';
  const raw = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : String(request.headers['x-admin-token'] ?? '').trim();
  if (!raw) return false;
  const a = Buffer.from(raw);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The single admin gate. Returns a reply when unauthorized, null when allowed. */
export function requireAdmin(request: FastifyRequest, reply: FastifyReply): FastifyReply | null {
  if (isAdminAuthorized(request)) return null;
  return fail(reply, 401, 'UNAUTHORIZED', 'Valid ADMIN_TOKEN required');
}

/**
 * The reader's anonymous identity, minted on first use.
 *
 * Every route behind an identity resolves this from a cookie, minting one if it
 * is absent and setting it on the reply. There is no account and no signup. The
 * cost is that clearing cookies loses the library, which is why a saved passage
 * is treated as a staging area for a citation rather than as the artefact.
 */
export function identityOf(request: FastifyRequest, reply: FastifyReply): string {
  // Everything behind an identity is the reader's own data: never let a proxy
  // or browser cache it and hand it to the next person on the connection.
  reply.header('Cache-Control', 'private, no-store');
  const identity = resolveIdentity(request.cookies?.[LIBRARY_COOKIE]);
  if (identity.isNew) reply.setCookie(LIBRARY_COOKIE, identity.userId, cookieOptions());
  return identity.userId;
}

export function headerValue(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Who the Savant allowance belongs to.
 *
 * An API key wins, then a license already bound to this device cookie, then the
 * device itself. A request that arrives with no cookie is keyed by its IP hash
 * for this one call (the cookie is minted on the reply, so the next call is the
 * device). That fallback is what stops a cookie-less client from getting a fresh
 * allowance per request.
 *
 * Not an identity: no email, no account, and the stored key is a HMAC or hash.
 */
export async function savantSubjectOf(request: FastifyRequest, reply: FastifyReply): Promise<SavantSubject> {
  const rawKey = extractApiKey(request.headers);
  if (rawKey) {
    const license = await verifyLicenseKey(rawKey);
    if (license && license.status === 'active') {
      return { subjectKey: `license:${license.id}`, tier: tierForLicense(license.tier), licenseId: license.id, savantLimit: savantLimitForLicense(license.tier, license.isFree) };
    }
  }

  const existing = request.cookies?.[LIBRARY_COOKIE];
  const deviceId = identityOf(request, reply);

  const license = await getActiveLicenseForWorkspace(deviceId);
  if (license) {
    return { subjectKey: `license:${license.id}`, tier: tierForLicense(license.tier), licenseId: license.id, savantLimit: savantLimitForLicense(license.tier, license.isFree) };
  }

  if (existing) return { subjectKey: deviceSubject(existing), tier: 'anonymous' };
  if (request.ip) return { subjectKey: ipSubject(request.ip), tier: 'anonymous' };
  return { subjectKey: deviceSubject(deviceId), tier: 'anonymous' };
}
