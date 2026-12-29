/**
 * Small security primitives shared by the server, the routes and the MCP tools.
 *
 * They live here rather than inline so the behaviour that matters at an attack
 * surface is written once and can be tested: how an API key is found, how a
 * user-supplied string is bounded, how a path parameter is decoded without
 * turning a stray `%` into a 500, and which CORS shape is safe to pair with
 * credentials.
 */

import { createHash } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { HttpError } from './errors';

/** One mebibyte. Generous for every JSON body this API accepts, small enough to bound a request. */
export const DEFAULT_BODY_LIMIT_BYTES = 1_048_576;

/** Longest URL we are willing to route. Keeps a pathological query string from reaching the parser. */
export const MAX_URL_LENGTH = 8_192;

/** Longest path parameter we route. Passage keys and ids are far shorter than this. */
export const MAX_PARAM_LENGTH = 512;

/**
 * The API key a request carries, if any.
 *
 * `x-api-key` is accepted only in the `ilm_` form; the Authorization header only
 * as a `Bearer ilm_` token. Returning null for anything else keeps an arbitrary
 * header from being treated as a license key and hashed into the rate limiter.
 */
export function extractApiKey(headers: IncomingHttpHeaders): string | null {
  const headerKey = String(headers['x-api-key'] ?? '').trim();
  if (headerKey.startsWith('ilm_')) return headerKey;
  const auth = String(headers.authorization ?? '');
  if (auth.startsWith('Bearer ilm_')) return auth.slice(7).trim();
  return null;
}

/**
 * Rate-limit bucket for a request.
 *
 * A license holder is limited per key rather than per IP, so a whole office
 * behind one NAT does not share a single bucket and one abusive key cannot spend
 * everyone else's. The key is hashed so a raw secret never becomes a map key.
 * Anonymous callers fall back to their address.
 */
export function rateLimitKey(request: { headers: IncomingHttpHeaders; ip: string }): string {
  const key = extractApiKey(request.headers);
  if (key) return `key:${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
  return `ip:${request.ip}`;
}

/**
 * Decode a path parameter, tolerating malformed escapes.
 *
 * Fastify already decodes route parameters. Callers that decode again do it to
 * accept a doubly-encoded key, and `decodeURIComponent('100%')` throws a
 * URIError, which reached the error handler as an unhandled 500. Falling back to
 * the raw value turns a malformed parameter into an ordinary not-found instead.
 */
export function safeDecodeParam(value: string | undefined): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** A trimmed, length-bounded string from untrusted input. Non-strings become ''. */
export function boundedString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Normalize a user-facing string before it reaches a model or a SQL predicate:
 * NFKC compatibility folding, whitespace collapse, and a hard bound. C0/C1
 * controls and NUL are rejected rather than silently stripped: a control byte
 * in a query is almost always a client bug or an attempt to confuse logs, and
 * a clear 400 is better than a silently altered search.
 */
export function cleanUserText(value: unknown, max: number): string {
  const raw = boundedString(value, max);
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(raw)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Control characters are not allowed in this field');
  }
  // Lone surrogates survive JSON transport in some clients and break index
  // normalization/encoding later. Reject rather than let one bad query 500.
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(raw)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Query contains an unpaired surrogate');
  }
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Search queries are short; cap words as well as characters so a wall of tokens cannot become a giant judge prompt. */
const MAX_QUERY_WORDS = 200;

/**
 * Clean a search query with both length and word-count limits. Keeps
 * diacritics/Indic/CJK marks: NFKC folds compatibility forms but does not strip
 * them, and the whitespace collapse is safe for Arabic/Hebrew/Indic scripts.
 */
export function cleanSearchQuery(value: unknown, max = 500): string {
  const cleaned = cleanUserText(value, max);
  if (cleaned.split(/\s+/).filter(Boolean).length > MAX_QUERY_WORDS) {
    throw new HttpError(400, 'INVALID_INPUT', 'Query has too many words');
  }
  return cleaned;
}

/**
 * CORS configuration that can never pair a wildcard with credentials.
 *
 * Reflecting any origin while allowing cookies would let any site read a
 * reader's library with their cookie attached. If the operator asks for `*`,
 * credentials are dropped rather than silently honoured.
 */
function defaultAllowedOrigins(): string {
  // Production must name its web origins explicitly. Localhost is a development
  // default only; shipping it would let a dev-origin CSRF token from another
  // service be accepted by the production API.
  return process.env.NODE_ENV === 'production'
    ? 'https://yadailm.org,https://www.yadailm.org'
    : 'http://localhost:3000,https://yadailm.org,https://www.yadailm.org';
}

export function parseCorsOrigins(raw: string | undefined): {
  origin: string | string[];
  credentials: boolean;
} {
  const configured = raw
    ?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const origins = configured ?? defaultAllowedOrigins().split(',').map((origin) => origin.trim());
  if (origins.length === 0) {
    // An explicit empty allow list is a denial, not a development fallback.
    // Otherwise a trailing comma in production would silently re-open localhost.
    return { origin: [], credentials: false };
  }
  if (origins.includes('*')) {
    return { origin: '*', credentials: false };
  }
  return { origin: origins, credentials: true };
}

/** Paths whose responses are user-specific and must never be shared caches. */
export function isPersonalizedApiPath(path: string): boolean {
  const clean = path.split('?')[0] ?? '';
  return (
    clean.startsWith('/api/journeys') ||
    clean.startsWith('/api/gamification') ||
    (clean.startsWith('/api/users/') && clean.includes('/weights')) ||
    clean === '/api/license/me' ||
    clean === '/api/workspace/export' ||
    clean === '/api/savant/quota' ||
    clean === '/api/library' ||
    clean === '/api/saved'
  );
}

/**
 * Reject cross-site state-changing requests that declare an untrusted Origin.
 *
 * Browsers send `Origin` on POST/PATCH/DELETE, including same-origin ones, so
 * this catches classic CSRF while leaving non-browser clients (curl, MCP) that
 * omit the header working. A literal `Origin: null` is a sandboxed context and
 * is refused rather than assumed safe.
 */
export function assertTrustedOrigin(request: { headers: IncomingHttpHeaders }): void {
  const origin = request.headers.origin;
  // Browsers send Origin on state-changing requests, including same-origin ones.
  // A request with a cookie but no Origin cannot be attributed to a browser
  // context; allow cookie-less non-browser clients (curl/MCP) to keep working.
  if (!origin) {
    if (request.headers.cookie) {
      throw new HttpError(403, 'FORBIDDEN', 'Missing Origin for a cookie-authenticated state-changing request.');
    }
    return;
  }
  if (origin === 'null') throw new HttpError(403, 'FORBIDDEN', 'Untrusted origin for a state-changing request.');

  const configuredRaw = process.env.ALLOWED_ORIGINS ??
    process.env.CORS_ORIGINS ??
    process.env.PUBLIC_SITE_URL ??
    undefined;
  const configured = configuredRaw
    ?.split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const allowed = new Set(configured ?? defaultAllowedOrigins().split(',').map((value) => value.trim()));
  // Only the development default adds localhost; an explicit allow list is
  // respected exactly, including an empty production list.
  if (process.env.NODE_ENV !== 'production' && !configuredRaw) allowed.add('http://localhost:3000');
  if (!allowed.has(origin)) throw new HttpError(403, 'FORBIDDEN', 'Untrusted origin for a state-changing request.');
}

/**
 * Enforce JSON-only, trusted-origin writes for browser-reachable journey APIs.
 *
 * Form-encoded requests can be sent by a plain HTML form without preflight;
 * JSON requires a preflight for cross-origin requests, so rejecting
 * form-encoded content closes the simple CSRF path in addition to Origin.
 */
export function assertJsonMutationRequest(request: { method: string; headers: IncomingHttpHeaders; url: string }): void {
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) return;
  if (!request.url.startsWith('/api/journeys')) return;
  const contentType = String(request.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json');
  }
  assertTrustedOrigin(request);
}

/** TTS language tags are short BCP-47-ish codes; anything else is refused before it reaches upstream. */
export function isSafeTtsLang(value: unknown): boolean {
  return typeof value === 'string' && /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(value.trim());
}

/**
 * Clamp a query-string number.
 *
 * `Number('abc')` is NaN and `Math.min(max, Math.max(min, NaN))` stays NaN, so a
 * malformed limit used to reach LIMIT as NaN. The fallback makes it the default.
 */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/** Escape hatch for logging: redact secret-bearing headers before they can reach a log line. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-admin-token"]',
];
