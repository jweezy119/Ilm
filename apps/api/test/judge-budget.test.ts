import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('judge budget', () => {
  const saved = { ...process.env };
  let budget: typeof import('../src/services/judge-budget');

  /**
   * Loaded fresh each time because the limit is read from the environment once, at
   * module load, so a test cannot change it on an already-imported module.
   */
  const load = async () => {
    vi.resetModules();
    // These tests exercise the ledger's arithmetic, not Postgres. The real
    // migration/integration path is covered separately; using memory keeps the
    // unit suite independent of whether a test database has been migrated.
    process.env.JEV_LEDGER_BACKEND = 'memory';
    budget = await import('../src/services/judge-budget');
    budget.resetJudgeBudget();
    return budget;
  };

  beforeEach(async () => {
    delete process.env.JEV_BUDGET_USD;
    await load();
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it('is uncapped by default, so existing behaviour is unchanged', async () => {
    const state = budget.judgeBudget();
    expect(state.limitUsd).toBeNull();
    expect(state.exhausted).toBe(false);
    expect(await budget.reserveJudgeCall()).toBe(true);
  });

  it('accumulates cost from input tokens', async () => {
    const reservation = await budget.reserveJevCall(1_000_000);
    if (!reservation) throw new Error('expected reservation to fit');
    await budget.recordJudgeUsage(1_000_000, 0, reservation);
    const state = budget.judgeBudget();
    // The ledger stores integer cents and rounds each call up, so a 1M-token
    // call costs 5 cents even though the raw rate is $0.042/M.
    expect(state.spentCents).toBe(5);
    expect(state.spentUsd).toBeCloseTo(0.05, 6);
  });

  it('ignores a non-positive or non-finite usage report', async () => {
    await budget.recordJudgeUsage(0);
    await budget.recordJudgeUsage(-5);
    await budget.recordJudgeUsage(Number.NaN);
    expect(budget.judgeBudget().spentCents).toBe(0);
  });

  it('refuses once the cap is reached, and counts the refusals', async () => {
    process.env.JEV_BUDGET_USD = '0.05';
    const capped = await load();

    // One 1M reservation is 5 cents and exactly exhausts a $0.05 cap.
    const first = await capped.reserveJevCall(1_000_000);
    if (!first) throw new Error('expected reservation to fit');
    await capped.recordJudgeUsage(1_000_000, 0, first);

    expect(capped.judgeBudget().exhausted).toBe(true);
    expect(await capped.reserveJudgeCall(1_000_000)).toBe(false);
    expect(await capped.reserveJudgeCall(1_000_000)).toBe(false);
    expect(capped.judgeBudget().refused).toBe(2);
  });

  it('cannot overspend the cap under concurrent reservations', async () => {
    process.env.JEV_BUDGET_USD = '0.05';
    const capped = await load();

    // 1M tokens is 5 cents; a 5-cent cap admits exactly one reservation.
    const reservations = await Promise.all(
      Array.from({ length: 20 }, () => capped.reserveJevCall(1_000_000))
    );
    expect(reservations.filter((reservation) => reservation !== null)).toHaveLength(1);
    expect(capped.judgeBudget().spentCents).toBe(5);
  });

  it('caps reconciliation so actual usage cannot push a hard cap past its limit', async () => {
    process.env.JEV_BUDGET_USD = '0.05';
    const capped = await load();

    const reservation = await capped.reserveJevCall(1_000_000);
    if (!reservation) throw new Error('expected reservation to fit');
    // Actual usage is much larger than the estimate; the ledger must clamp.
    await capped.recordJudgeUsage(10_000_000, 0, reservation);
    expect(capped.judgeBudget().spentCents).toBeLessThanOrEqual(5);
  });

  it('refuses a call whose own estimate would breach the cap', async () => {
    process.env.JEV_BUDGET_USD = '0.01';
    const capped = await load();

    // Nothing spent yet, but 2M tokens is 2 cents, over a $0.01 cap.
    expect(capped.judgeBudget().exhausted).toBe(false);
    expect(await capped.reserveJudgeCall(2_000_000)).toBe(false);
  });

  it('allows a call that fits inside the cap', async () => {
    process.env.JEV_BUDGET_USD = '0.10';
    const capped = await load();

    expect(await capped.reserveJudgeCall(500_000)).toBe(true); // $0.021
    // Reconcile the estimate so the cap reflects real usage.
    await capped.recordJudgeUsage(500_000);
    expect(await capped.reserveJudgeCall(500_000)).toBe(true);
  });
});
