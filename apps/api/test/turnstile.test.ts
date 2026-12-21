import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';

type Turnstile = typeof import('../src/lib/turnstile');

function request(overrides: Partial<FastifyRequest> = {}): FastifyRequest {
  return {
    hostname: 'ilm-api.fly.dev',
    ip: '203.0.113.9',
    headers: {},
    routeOptions: { url: '/api/search' } as FastifyRequest['routeOptions'],
    ...overrides,
  } as unknown as FastifyRequest;
}

function reply() {
  const sent: { statusCode?: number; body?: unknown; headers: Record<string, string> } = { headers: {} };
  const res = {
    sent: false,
    code(status: number) {
      sent.statusCode = status;
      return res;
    },
    header(name: string, value: string) {
      sent.headers[name.toLowerCase()] = value;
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

async function loadTurnstile(enabled: boolean, threshold = 2): Promise<Turnstile> {
  vi.resetModules();
  process.env.TURNSTILE_ENABLED = enabled ? '1' : '0';
  process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  process.env.TURNSTILE_THRESHOLD = String(threshold);
  return import('../src/lib/turnstile');
}

describe('selective Turnstile', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    process.env.TURNSTILE_ENABLED = '0';
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
    process.env.TURNSTILE_THRESHOLD = '2';
  });

  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
  });

  it('leaves behavior unchanged when disabled', async () => {
    const mod = await loadTurnstile(false);
    const { res, sent } = reply();
    await mod.turnstilePreHandler(request(), res);
    expect(sent.statusCode).toBeUndefined();
    expect(sent.body).toBeUndefined();
  });

  it('allows the first requests per IP and challenges after the threshold', async () => {
    const mod = await loadTurnstile(true, 2);
    for (let i = 0; i < 2; i += 1) {
      const { res, sent } = reply();
      await mod.turnstilePreHandler(request(), res);
      expect(sent.statusCode).toBeUndefined();
    }

    const { res, sent } = reply();
    await mod.turnstilePreHandler(request(), res);
    expect(sent.statusCode).toBe(428);
    expect(sent.body).toMatchObject({
      success: false,
      error: { code: 'TURNSTILE_REQUIRED' },
    });
    expect(sent.headers['retry-after']).toBe('60');
  });

  it('verifies a token after the threshold and rejects an invalid one with 403', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const mod = await loadTurnstile(true, 2);

    for (let i = 0; i < 2; i += 1) {
      const { res } = reply();
      await mod.turnstilePreHandler(request(), res);
    }

    const { res, sent } = reply();
    await mod.turnstilePreHandler(
      request({ headers: { 'x-cloudflare-turnstile-token': 'bad-token' } }),
      res
    );

    expect(sent.statusCode).toBe(403);
    expect(sent.body).toMatchObject({ success: false, error: { code: 'TURNSTILE_INVALID' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('accepts a valid token after the threshold', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const mod = await loadTurnstile(true, 1);

    for (let i = 0; i < 1; i += 1) {
      const { res } = reply();
      await mod.turnstilePreHandler(request(), res);
    }

    const { res, sent } = reply();
    await mod.turnstilePreHandler(
      request({ headers: { 'x-cloudflare-turnstile-token': 'good-token' } }),
      res
    );

    expect(sent.statusCode).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
