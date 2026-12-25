import { beforeEach, describe, expect, it, vi } from 'vitest';

const executeRaw = vi.fn();

vi.mock('../src/services/passage', () => ({
  prisma: {
    $executeRaw: (...args: unknown[]) => executeRaw(...args),
  },
}));

process.env.JEV_FEATURE_LEDGER_BACKEND = 'postgres';

const {
  getUsageLedgerHealth,
  recordJevFeatureUsage,
  resetUsageLedgerForTests,
} = await import('../src/services/usage-ledger');

const MAX_INT32 = 2_147_483_647;

describe('Jev usage ledger failure reporting', () => {
  beforeEach(() => {
    executeRaw.mockReset();
    resetUsageLedgerForTests();
  });

  it('records the failed row values and clamped sizes for /ops', async () => {
    executeRaw.mockRejectedValue(
      Object.assign(new Error('Raw query failed. Code: 22003. Message: ERROR: integer out of range'), {
        meta: { code: '22003', message: 'ERROR: integer out of range' },
      })
    );

    await recordJevFeatureUsage({
      feature: 'weigh',
      outcome: 'success',
      inputTokens: Number.MAX_SAFE_INTEGER,
      outputTokens: Number.MAX_SAFE_INTEGER,
      costCents: Number.MAX_SAFE_INTEGER,
      latencyMs: Number.MAX_SAFE_INTEGER,
    });

    const health = getUsageLedgerHealth();
    expect(health.failures).toBe(1);
    expect(health.lastError).toMatchObject({
      code: '22003',
      message: 'ERROR: integer out of range',
      feature: 'weigh',
      outcome: 'success',
      inputTokens: MAX_INT32,
      outputTokens: MAX_INT32,
      costCents: MAX_INT32,
      latencyMsSum: MAX_INT32,
      requestedInputTokens: Number.MAX_SAFE_INTEGER,
      requestedOutputTokens: Number.MAX_SAFE_INTEGER,
      requestedCostCents: Number.MAX_SAFE_INTEGER,
      requestedLatencyMsSum: Number.MAX_SAFE_INTEGER,
    });
  });
});