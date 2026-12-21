import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { clientIp, enforceEdgeAccess, isTrustedProxyRequest, rateLimitIp } from '../src/lib/edge-trust';

function request(overrides: Partial<FastifyRequest> = {}): FastifyRequest {
  return {
    hostname: 'ilm-api.fly.dev',
    ip: '203.0.113.9',
    headers: {},
    routeOptions: { url: '/api/search' },
    ...overrides,
  } as unknown as FastifyRequest;
}

function reply() {
  const sent: { statusCode?: number; body?: unknown } = {};
  const res = {
    sent: false,
    code(status: number) {
      sent.statusCode = status;
      return res;
    },
    send(body: unknown) {
      sent.body = body;
      res.sent = true;
      return res;
    },
  };
  return { res: res as unknown as FastifyReply, sent };
}

describe('edge trust', () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
    vi.restoreAllMocks();
  });

  it('ignores spoofed forwarding headers on a direct public request', () => {
    const req = request({
      headers: {
        'cf-connecting-ip': '198.51.100.66',
        'x-forwarded-for': '198.51.100.66, 10.0.0.1',
      },
    });
    expect(isTrustedProxyRequest(req)).toBe(false);
    expect(clientIp(req)).toBe('203.0.113.9');
  });

  it('keys IPv6 rate limits by /64 and maps IPv4-mapped addresses to IPv4', () => {
    const a = request({ ip: '2001:db8:1:2:3:4:5:6' });
    const b = request({ ip: '2001:db8:1:2:9:9:9:9' });
    const c = request({ ip: '2001:db8:1:3::1' });
    expect(rateLimitIp(a)).toBe(rateLimitIp(b));
    expect(rateLimitIp(a)).not.toBe(rateLimitIp(c));
    expect(rateLimitIp(request({ ip: '::ffff:192.0.2.1' }))).toBe('192.0.2.1');
    expect(rateLimitIp(request({ ip: '2001:db8::192.0.2.1' }))).toBe('2001:db8:0:0::/64');
  });

  it('trusts CF-Connecting-IP only from the internal proxy hop', () => {
    const req = request({
      hostname: 'ilm-api.internal',
      headers: { 'cf-connecting-ip': '198.51.100.66' },
    });
    expect(isTrustedProxyRequest(req)).toBe(true);
    expect(clientIp(req)).toBe('198.51.100.66');
  });

  it('trusts an edge-injected secret without trusting a public host', () => {
    process.env.EDGE_SECRET = 'edge-test-secret';
    const req = request({
      hostname: 'ilm-api.fly.dev',
      headers: { 'x-ilm-edge-secret': 'edge-test-secret', 'cf-connecting-ip': '198.51.100.77' },
    });
    expect(isTrustedProxyRequest(req)).toBe(true);
    expect(clientIp(req)).toBe('198.51.100.77');
  });

  it('prefers the canonical EDGE_AUTH_SECRET when both edge secrets are set', () => {
    process.env.EDGE_AUTH_SECRET = 'canonical';
    process.env.EDGE_SECRET = 'legacy';
    expect(
      isTrustedProxyRequest(
        request({ hostname: 'ilm-api.fly.dev', headers: { 'x-ilm-edge-secret': 'legacy' } })
      )
    ).toBe(false);
    expect(
      isTrustedProxyRequest(
        request({ hostname: 'ilm-api.fly.dev', headers: { 'x-ilm-edge': 'canonical' } })
      )
    ).toBe(true);
  });

  it('rejects the legacy header when only the canonical secret is configured', () => {
    process.env.EDGE_AUTH_SECRET = 'canonical';
    expect(
      isTrustedProxyRequest(
        request({ hostname: 'ilm-api.fly.dev', headers: { 'x-ilm-edge-secret': 'canonical' } })
      )
    ).toBe(false);
    expect(
      isTrustedProxyRequest(
        request({ hostname: 'ilm-api.fly.dev', headers: { 'x-ilm-edge': 'canonical' } })
      )
    ).toBe(true);
  });

  it('accepts the runbook edge auth alias and header', () => {
    process.env.EDGE_AUTH_SECRET = 'edge-auth-secret';
    const req = request({
      hostname: 'ilm-api.fly.dev',
      headers: { 'x-ilm-edge': 'edge-auth-secret', 'cf-connecting-ip': '198.51.100.88' },
    });
    expect(isTrustedProxyRequest(req)).toBe(true);
    expect(clientIp(req)).toBe('198.51.100.88');
  });

  it('fails closed when the edge secret is wrong or absent', () => {
    process.env.EDGE_SECRET = 'edge-test-secret';
    expect(isTrustedProxyRequest(request({ hostname: 'ilm-api.fly.dev', headers: {} }))).toBe(false);
    expect(
      isTrustedProxyRequest(request({ hostname: 'ilm-api.fly.dev', headers: { 'x-ilm-edge-secret': 'wrong' } }))
    ).toBe(false);
  });

  it('refuses anonymous /api/search/intent even on a trusted internal hop', async () => {
    const { res, sent } = reply();
    const req = request({
      hostname: 'ilm-api.internal',
      headers: {},
      routeOptions: { url: '/api/search/intent' } as FastifyRequest['routeOptions'],
    });

    await enforceEdgeAccess(req, res);

    expect(sent.statusCode).toBe(403);
    expect(sent.body).toMatchObject({ success: false, error: { code: 'API_KEY_REQUIRED' } });
  });

  it('refuses anonymous expensive public traffic before the handler', async () => {
    const { res, sent } = reply();
    const req = request({
      hostname: 'ilm-api.fly.dev',
      headers: {},
      routeOptions: { url: '/api/search' } as FastifyRequest['routeOptions'],
    });

    await enforceEdgeAccess(req, res);

    expect(sent.statusCode).toBe(403);
    expect(sent.body).toMatchObject({ success: false, error: { code: 'EDGE_ORIGIN_REQUIRED' } });
  });

  it('allows anonymous expensive traffic through a trusted internal hop', async () => {
    const { res, sent } = reply();
    const req = request({
      hostname: 'ilm-api.internal',
      headers: {},
      routeOptions: { url: '/api/search' } as FastifyRequest['routeOptions'],
    });

    await enforceEdgeAccess(req, res);

    expect(sent.statusCode).toBeUndefined();
    expect(sent.body).toBeUndefined();
  });
});
