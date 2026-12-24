import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getJevJudge, getLayaStatus, resetJevJudge } from '../src/services/typesafe-client';
import { clearLayaCache } from '../src/services/laya-judge';
import { resetLayaMetricsForTests } from '../src/services/laya-metrics';

const question = { id: 'q1', kind: 'score' as const, instructions: 'score', criteria: ['low', 'high'] };

beforeEach(() => {
  clearLayaCache();
  resetLayaMetricsForTests();
  resetJevJudge();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetLayaMetricsForTests();
  resetJevJudge();
});

describe('Laya production guard', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_LAYA', '0');
    vi.stubEnv('LOCAL_JUDGE_ENABLED', '0');
    delete process.env.LAYA_URL;
    delete process.env.LAYA_BASE_URL;
    delete process.env.JUDGE_MODE;
    resetJevJudge();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetJevJudge();
  });

  it('fails closed by default in production', () => {
    getJevJudge();
    const status = getLayaStatus();

    expect(status.enabled).toBe(false);
    expect(status.allowed).toBe(false);
    expect(status.disabledReason).toContain('ALLOW_LAYA');
    expect(status.guardFlags.ALLOW_LAYA).toBe('0');
    expect(status.guardFlags.LOCAL_JUDGE_ENABLED).toBe('0');
    expect(status.calls).toBe(0);
    expect(status.costUsd).toBe(0);
    expect(status.circuit).toBe('closed');
  });

  it('fails closed when ALLOW_LAYA=1 without a sidecar URL', () => {
    vi.stubEnv('ALLOW_LAYA', '1');
    getJevJudge();
    const status = getLayaStatus();

    expect(status.enabled).toBe(false);
    expect(status.allowed).toBe(true);
    expect(status.disabledReason).toContain('ALLOW_LAYA=1');
    expect(status.guardFlags.ALLOW_LAYA).toBe('1');
    expect(status.sidecarConfigured).toBe(false);
    expect(status.costUsd).toBe(0);
  });

  it('reports a configured sidecar as enabled without loading local ONNX', () => {
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('JUDGE_MODE', 'laya-only');
    getJevJudge();
    const status = getLayaStatus();

    expect(status.enabled).toBe(true);
    expect(status.allowed).toBe(true);
    expect(status.mode).toBe('sidecar');
    expect(status.sidecarConfigured).toBe(true);
    expect(status.guardFlags.ALLOW_LAYA).toBe('1');
    expect(status.costUsd).toBe(0);
    expect(status.circuit).toBe('closed');
  });

  it('tracks sidecar success, cost, and opens the circuit after repeated failures', async () => {
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('LAYA_COST_PER_CALL_USD', '0.01');
    vi.stubEnv('JUDGE_MODE', 'laya-only');
    const judge = getJevJudge();
    const questions = [{ id: 'q1', kind: 'score' as const, instructions: 'score', criteria: ['low', 'high'] }];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ answers: { q1: { score: 0.5, confidence: 0.9 } } }), { status: 200 })
      ),
    );

    await expect(judge.ask('state', questions)).resolves.toMatchObject({ source: 'laya' });
    const healthy = getLayaStatus();
    expect(healthy.enabled).toBe(true);
    expect(healthy.calls).toBe(1);
    expect(healthy.success).toBe(1);
    expect(healthy.costUsd).toBeCloseTo(0.01, 10);
    expect(healthy.circuit).toBe('closed');
    expect(healthy.inFlight).toBe(0);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    clearLayaCache();
    await expect(judge.ask('state', questions)).rejects.toThrow('offline');
    await expect(judge.ask('state', questions)).rejects.toThrow('offline');
    const failed = getLayaStatus();
    expect(failed.errors).toBe(2);
    expect(failed.circuit).toBe('open');
    expect(failed.consecutiveFailures).toBe(2);
    expect(failed.inFlight).toBe(0);
  });

  it('opens the circuit when the sidecar exceeds the client timeout', async () => {
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('LAYA_TIMEOUT_MS', '50');
    vi.stubEnv('JUDGE_MODE', 'laya-only');
    // Never settles on its own: reject only when the client's AbortSignal fires.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: string | URL, init?: RequestInit) =>
          new Promise<never>((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) return;
            if (signal.aborted) reject(signal.reason);
            else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          }),
      ),
    );

    const judge = getJevJudge();
    await expect(judge.ask('state', [question])).rejects.toThrow();
    await expect(judge.ask('state', [question])).rejects.toThrow();

    const status = getLayaStatus();
    expect(status.errors).toBe(2);
    expect(status.circuit).toBe('open');
  });

  it('reports $0 cost for a local sidecar without a per-call price', async () => {
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('LAYA_COST_PER_CALL_USD', '0');
    vi.stubEnv('JUDGE_MODE', 'laya-only');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ answers: { q1: { score: 0.5, confidence: 0.9 } } }), { status: 200 }),
      ),
    );

    const judge = getJevJudge();
    await judge.ask('state', [question]);

    expect(getLayaStatus().costUsd).toBe(0);
  });
});
