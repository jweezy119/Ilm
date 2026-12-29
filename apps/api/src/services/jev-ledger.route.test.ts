import { beforeEach, describe, expect, it } from 'vitest';

// These constants are read when the ledger module is imported, so set the
// backend/caps before the dynamic import and use an isolated memory ledger.
process.env.JEV_LEDGER_BACKEND = 'memory';
process.env.JEV_DAILY_LIMIT_USD = '1';
process.env.JEV_ROUTE_CAP_USD = '0.01';

const ledger = await import('./jev-ledger');

describe('per-route Jev cap behavior', () => {
  beforeEach(() => ledger.resetJudgeBudget());

  it('refuses a route at its sub-cap without charging or touching the global cap', async () => {
    // The default route cap is $0.50; use 1-cent estimates to reach it quickly.
    let allowed = 0;
    for (let i = 0; i < 60; i += 1) {
      if (await ledger.reserveJevCall(100_000, 'recommendations')) allowed += 1;
    }
    expect(allowed).toBeGreaterThan(0);

    const snapshot = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(snapshot.routes?.recommendations?.refused).toBeGreaterThan(0);
    expect(snapshot.spentCents).toBe(allowed);
  });

  it('leaves other routes available under their own caps', async () => {
    expect(await ledger.reserveJevCall(100_000, 'recommendations')).not.toBeNull();
    expect(await ledger.reserveJevCall(100_000, 'cross_examine')).not.toBeNull();
  });

  it('applies the sub-cap to cross_examine and weigh too', async () => {
    for (const route of ['cross_examine', 'weigh'] as const) {
      let allowed = 0;
      for (let i = 0; i < 20; i += 1) {
        if (await ledger.reserveJevCall(100_000, route)) allowed += 1;
      }
      expect(allowed).toBeGreaterThan(0);
      const snapshot = await ledger.getJevBudgetSnapshot({ forceFresh: true });
      expect(snapshot.routes?.[route]?.refused).toBeGreaterThan(0);
    }
  });
});
