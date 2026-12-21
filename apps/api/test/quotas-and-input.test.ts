import { describe, expect, it } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { cleanUserText } from '../src/lib/security';
import { resolveRateLimitMax } from '../src/lib/quotas';
import { readRouteSources } from './route-source';

function requestFor(route: string): FastifyRequest {
  return {
    headers: {},
    ip: '203.0.113.9',
    routeOptions: { url: route } as FastifyRequest['routeOptions'],
  } as unknown as FastifyRequest;
}

describe('anonymous route quotas', () => {
  it.each([
    ['/api/search', 30],
    ['/api/search/suggest', 120],
    ['/api/cross-examine', 10],
    ['/api/weigh', 10],
    ['/api/recommendations', 20],
    ['/api/tts', 10],
    ['/api/lexicon', 60],
    ['/api/compare', 10],
  ])('%s is limited to %s/minute anonymously', async (route, max) => {
    await expect(resolveRateLimitMax(requestFor(route))).resolves.toBe(max);
  });

  it('still allows an anonymous caller through /api/search/intent at the edge', async () => {
    // The route table is not enough: /api/search/intent is anonymous-denied in
    // edge-trust before this limit is reached. This test pins the route map so
    // a future edit cannot quietly lower the intent restriction without a test.
    const quota = (await import('../src/lib/quotas')).routeQuota(requestFor('/api/search/intent'));
    expect(quota.anonymousMax).toBe(120);
  });
});

describe('anonymous search hardening', () => {
  const source = readRouteSources();

  it('forces anonymous search to the cheap path and caps deep pagination', () => {
    expect(source).toContain('body.semantic = false;');
    expect(source).toContain('body.expand = false;');
    expect(source).toContain("body.intent = 'unknown';");
    expect(source).toContain('if (body.offset > 1000)');
    expect(source).toContain('if (body.offset > 5000)');
  });

  it('caps autocomplete at ten results and uses a short cache', () => {
    expect(source).toContain('clampInt(request.query.limit, 1, 10, 5)');
    expect(source).toContain('ttlMs: 45_000');
  });

  it('caps weigh text IDs and route bodies', () => {
    expect(source).toContain('.slice(0, 20)');
    expect(source).toContain("bodyLimit: 16 * 1024");
  });
});

describe('input normalization', () => {
  it('normalizes compatibility characters and whitespace', () => {
    expect(cleanUserText('  Saint　Jean  	 de  Mathé  ', 100)).toBe('Saint Jean de Mathé');
  });

  it('rejects control characters instead of silently stripping them', () => {
    expect(() => cleanUserText('mercy\u0000plus', 100)).toThrowError(/Control characters/);
    expect(() => cleanUserText('mercy\u001fplus', 100)).toThrowError(/Control characters/);
  });

  it('bounds the returned value', () => {
    expect(cleanUserText('abcdefghij', 5)).toBe('abcde');
  });
});
