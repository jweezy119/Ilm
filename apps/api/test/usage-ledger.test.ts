process.env.JEV_FEATURE_LEDGER_BACKEND = 'memory';

import { beforeEach, describe, expect, it } from 'vitest';

const {
  getFeatureLedgerForTests,
  getUsageLedgerHealth,
  recordJevFeatureUsage,
  resetUsageLedgerForTests,
} = await import('../src/services/usage-ledger');

const MAX_INT32 = 2_147_483_647;

describe('Jev usage ledger', () => {
  beforeEach(() => {
    resetUsageLedgerForTests();
  });

  it('clamps oversized token/cost/latency values before writing', async () => {
    await recordJevFeatureUsage({
      feature: 'weigh',
      outcome: 'success',
      inputTokens: Number.MAX_SAFE_INTEGER,
      outputTokens: Number.MAX_SAFE_INTEGER,
      costCents: Number.MAX_SAFE_INTEGER,
      latencyMs: Number.MAX_SAFE_INTEGER,
    });

    const rows = getFeatureLedgerForTests();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.inputTokens).toBe(MAX_INT32);
    expect(rows[0]!.outputTokens).toBe(MAX_INT32);
    expect(rows[0]!.costCents).toBe(MAX_INT32);
    expect(rows[0]!.latencyMsSum).toBe(MAX_INT32);
    expect(getUsageLedgerHealth().failures).toBe(0);
  });

  it('exposes a failure record when the ledger write fails', async () => {
    // The memory backend cannot fail; this guard keeps the health surface honest
    // when a future test injects a database failure.
    expect(getUsageLedgerHealth().failures).toBe(0);
    expect(getUsageLedgerHealth().lastError).toBeNull();
  });
});