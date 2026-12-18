import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Admin console session cookie.
 *
 * The operator token is a login secret, not a bearer token that travels with
 * every request. The browser gets an opaque, HttpOnly, SameSite=Strict cookie
 * signed with HMAC; the web route handler verifies it and forwards the request
 * to the API with the server-side ADMIN_TOKEN. The token never enters the
 * browser bundle or localStorage/sessionStorage.
 *
 * ADMIN_SESSION_SECRET is preferred. Falling back to ADMIN_TOKEN keeps existing
 * deployments working, but rotating either secret invalidates sessions.
 */
export const ADMIN_SESSION_COOKIE = 'ilm_admin';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function secret(): string | null {
  return process.env.ADMIN_SESSION_SECRET?.trim() || process.env.ADMIN_TOKEN?.trim() || null;
}

export function adminTokenMatches(token: string): boolean {
  // Login always verifies the operator token. The signing secret may be a
  // different value (ADMIN_SESSION_SECRET); using it here would make a valid
  // ADMIN_TOKEN login fail whenever both are configured.
  const expected = process.env.ADMIN_TOKEN?.trim() || null;
  if (!expected || !token) return false;
  const given = Buffer.from(token, 'utf8');
  const want = Buffer.from(expected, 'utf8');
  return given.length === want.length && timingSafeEqual(given, want);
}

export function createAdminSession(ttlMs = SESSION_TTL_MS): string | null {
  const key = secret();
  if (!key) return null;
  const nonce = randomBytes(24).toString('base64url');
  const expires = Date.now() + ttlMs;
  const payload = `${nonce}.${expires}`;
  const signature = createHmac('sha256', key)
    .update(`admin-session:v1:${payload}`)
    .digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyAdminSession(value?: string): boolean {
  if (!value) return false;
  const key = secret();
  if (!key) return false;

  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expiresText, signature] = parts;
  if (!nonce || !expiresText) return false;

  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires < Date.now()) return false;

  const payload = `${nonce}.${expiresText}`;
  const expected = createHmac('sha256', key)
    .update(`admin-session:v1:${payload}`)
    .digest('base64url');
  const given = Buffer.from(signature, 'utf8');
  const want = Buffer.from(expected, 'utf8');
  return given.length === want.length && timingSafeEqual(given, want);
}

export function adminCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  };
}
