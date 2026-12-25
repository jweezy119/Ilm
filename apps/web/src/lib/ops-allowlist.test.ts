import { describe, expect, it } from 'vitest';
import { allowOpsFields } from './ops';

describe('ops payload allowlist', () => {
  it('passes judge routing/telemetry and drops unknown top-level fields', () => {
    const payload = {
      generatedAt: '2026-12-24T00:00:00.000Z',
      judgeRouting: {
        totals: { calls: 2, jev: 1, laya: 1, derived: 0 },
        recent: [{ feature: 'weigh', source: 'jev', questions: 3, latencyMs: 12 }],
      },
      judgeTelemetry: [{ id: 'jev', label: 'Jev', telemetry: { totalCalls: 1 } }],
      unknownFutureField: { secret: 'drop me' },
      extra: 'drop me too',
    };

    const out = allowOpsFields(payload);

    expect(out.judgeRouting).toEqual(payload.judgeRouting);
    expect(out.judgeTelemetry).toEqual(payload.judgeTelemetry);
    expect(out).not.toHaveProperty('unknownFutureField');
    expect(out).not.toHaveProperty('extra');
  });

  it('redacts PII-shaped keys in nested operational objects', () => {
    const payload = {
      process: {
        apiKey: 'sk-live-should-not-leak',
        ip: '203.0.113.9',
        query: 'raw prayer query',
        pid: 42,
      },
      events: [
        {
          at: '2026-12-24T00:00:00.000Z',
          provider: 'jev',
          kind: 'success',
          detail: 'ok',
          q: 'raw query',
        },
      ],
      savant: { today: { calls: 1, inputTokens: 10, cachedInputTokens: 0 } },
    };

    const out = allowOpsFields(payload) as {
      process: Record<string, unknown>;
      events: Array<Record<string, unknown>>;
    };

    expect(out.process.apiKey).toBe('[redacted]');
    expect(out.process.ip).toBe('[redacted]');
    expect(out.process.query).toBe('[redacted]');
    expect(out.process.pid).toBe(42);
    expect(out.events[0]!.q).toBe('[redacted]');
    expect(out.events[0]!.detail).toBe('ok');
  });
});