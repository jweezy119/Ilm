/**
 * Origin and client-IP trust.
 *
 * Two different problems live here, and they must not share a fix:
 *
 *   1. The public Fly hostname is reachable directly. A Cloudflare/WAF rule on
 *      yadailm.org does not apply to a request that never touches Cloudflare.
 *      Expensive routes therefore require either a trusted internal hop or a
 *      valid license key; anonymous direct-public requests are refused before
 *      any model work.
 *   2. A caller can forge X-Forwarded-For / CF-Connecting-IP. Those headers are
 *      read only when the socket peer is a hop we control (the web app's Fly
 *      6PN name) or an edge Transform Rule supplied the edge secret. Otherwise
 *      the socket address is used and client headers are ignored.
 *
 * Nothing here hardcodes a secret. With no EDGE_SECRET configured, only the
 * internal host is trusted; the public Fly hostname fails closed for anonymous
 * expensive traffic.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { extractApiKey } from './security';
import { verifyLicenseKey } from '../services/licenses';

const DEFAULT_TRUSTED_SUFFIXES = ['.internal'];
/**
 * Canonical edge credentials are `EDGE_AUTH_SECRET`/`X-Ilm-Edge`.
 * `EDGE_SECRET`/`x-ilm-edge-secret` is a cutover fallback used only when the
 * canonical secret is absent. Supporting both avoids a failed cutover, but the
 * canonical pair wins when both are configured.
 */

export interface RequestIdentity {
  /** 'key' for a valid license, 'anon' otherwise. */
  kind: 'key' | 'anon';
  licenseId?: string;
}

/** Expensive routes that must not be reachable anonymously on the public Fly host. */
const GATED_ROUTES = new Set([
  '/api/search',
  '/api/search/intent',
  '/api/recommendations',
  '/api/cross-examine',
  '/api/weigh',
  '/api/compare',
  '/api/tts',
  '/api/savant/deep-read',
  // Prometheus text can reveal routes, latency, and budget state. It is
  // operational data, not a public corpus endpoint; trusted internal hops and
  // API keys remain allowed.
  '/metrics',
]);

/** Routes that are public reads or the MCP endpoint; they do not need the edge. */
const PUBLIC_ROUTES = new Set([
  '/health',
  '/ready',
  '/llms.txt',
  '/llms-full.txt',
  '/openapi.json',
  '/.well-known/mcp.json',
  '/.well-known/mcp/server-card.json',
  '/mcp',
]);

function trustedSuffixes(): string[] {
  const raw = process.env.TRUSTED_PROXY_HOST_SUFFIXES ?? '';
  const suffixes = raw
    .split(',')
    .map((suffix) => suffix.trim())
    .filter(Boolean);
  return suffixes.length > 0 ? suffixes : DEFAULT_TRUSTED_SUFFIXES;
}

function hostIsTrusted(hostname: string | undefined): boolean {
  if (!hostname) return false;
  const host = hostname.toLowerCase();
  return trustedSuffixes().some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function edgeSecretMatches(request: FastifyRequest): boolean {
  // Canonical pair wins outright when it is configured. The legacy pair is a
  // cutover fallback only when EDGE_AUTH_SECRET is absent; a request carrying
  // the legacy header cannot smuggle past a configured canonical secret.
  const canonical = process.env.EDGE_AUTH_SECRET?.trim();
  if (canonical) {
    const supplied = request.headers['x-ilm-edge'];
    return Boolean(typeof supplied === 'string' && safeEqual(supplied, canonical));
  }

  const legacy = process.env.EDGE_SECRET?.trim();
  if (!legacy) return false;
  const supplied = request.headers['x-ilm-edge-secret'];
  return Boolean(typeof supplied === 'string' && safeEqual(supplied, legacy));
}

export function isTrustedProxyRequest(request: FastifyRequest): boolean {
  return hostIsTrusted(request.hostname) || edgeSecretMatches(request);
}

/**
 * Rate-limit bucket address. IPv6 is keyed by /64 so rotating addresses inside
 * one subscriber prefix cannot mint unlimited buckets. IPv4-mapped IPv6 is
 * treated as the IPv4 client. Returns the original value if it is not a valid
 * literal (the caller's socket address should already be literal).
 */
export function rateLimitIp(request: FastifyRequest): string {
  const ip = clientIp(request);
  if (isIP(ip) !== 6) return ip;

  const zoned = ip.split('%')[0]!;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(zoned);
  if (mapped) return mapped[1]!;

  const halves = zoned.split('::');
  if (halves.length > 2) return ip; // ambiguous multiple '::'; do not guess
  const left = halves[0] ? halves[0]!.split(':') : [];
  const right = halves[1] ? halves[1]!.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0) return ip;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return ip;

  // Expand an embedded IPv4 tail into the last two 16-bit groups.
  if (groups[7]!.includes('.')) {
    const octets = groups[7]!.split('.').map(Number);
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return ip;
    const high = ((octets[0]! * 256) + octets[1]!).toString(16);
    const low = ((octets[2]! * 256) + octets[3]!).toString(16);
    groups[6] = high;
    groups[7] = low;
  }

  const normalized = groups.map((group) => group.replace(/^0+/, '') || '0');
  return `${normalized.slice(0, 4).join(':')}::/64`;
}

/** Normalize a candidate IP; return null when it is not a literal IPv4/IPv6 address. */
function parseIp(value: string | undefined): string | null {
  if (!value) return null;
  const candidate = value.trim();
  return isIP(candidate) > 0 ? candidate : null;
}

/**
 * The address to bucket a request by.
 *
 * `CF-Connecting-IP` is authoritative when Cloudflare is the controlled edge.
 * Otherwise take the leftmost address in X-Forwarded-For, which is the client
 * as the trusted proxy observed it. With no trusted hop, neither header is
 * consulted: a direct client cannot choose its own rate-limit bucket.
 */
export function clientIp(request: FastifyRequest): string {
  const trusted = isTrustedProxyRequest(request);
  if (trusted) {
    const cloudflare = parseIp(request.headers['cf-connecting-ip'] as string | undefined);
    if (cloudflare) return cloudflare;

    const forwarded = request.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      const parsed = parseIp(forwarded.split(',')[0]);
      if (parsed) return parsed;
    }
  }
  return request.ip || 'unknown';
}

export async function requestIdentity(request: FastifyRequest): Promise<{ kind: 'key' | 'anon'; licenseId?: string }> {
  const rawKey = extractApiKey(request.headers);
  if (!rawKey) return { kind: 'anon' };
  const license = await verifyLicenseKey(rawKey);
  if (!license || license.status !== 'active') return { kind: 'anon' };
  return { kind: 'key', licenseId: license.id };
}

/** Reject an anonymous expensive request that did not arrive through a trusted hop. */
export async function enforceEdgeAccess(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const route = request.routeOptions?.url ?? '';
  if (PUBLIC_ROUTES.has(route)) return;

  const identity = await requestIdentity(request);
  if (identity.kind === 'key') return;

  if (route === '/api/search/intent') {
    return reply.code(403).send({
      success: false,
      error: {
        code: 'API_KEY_REQUIRED',
        message: '/api/search/intent is restricted to licensed API clients.',
      },
    });
  }

  if (GATED_ROUTES.has(route) && !isTrustedProxyRequest(request)) {
    return reply.code(403).send({
      success: false,
      error: {
        code: 'EDGE_ORIGIN_REQUIRED',
        message:
          'This route must be reached through the canonical site proxy or with a valid API key.',
      },
    });
  }
}
