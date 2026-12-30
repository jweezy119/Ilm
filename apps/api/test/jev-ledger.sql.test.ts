import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/services/passage';

// Integration-only: the ledger's route rows live in Postgres, not process
// memory. Run with DATABASE_URL set (CI service container) or skip locally.
const run = process.env.INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
if (run) {
  process.env.JEV_LEDGER_BACKEND = 'postgres';
  process.env.JEV_DAILY_LIMIT_USD = '10';
  process.env.JEV_ROUTE_CAP_USD = '0.01';
}
const ledger = run ? await import('../src/services/jev-ledger') : null;

describe.skipIf(!run)('Jev route ledger persists across restarts', () => {
  const route = 'route-persistence-test';

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM jev_route_ledger WHERE route = ${route}`;
    await prisma.$disconnect();
  });

  it('hydrates today’s route usage/refusals from SQL and still enforces the cap', async () => {
    if (!ledger) throw new Error('ledger unavailable');
    const today = new Date().toISOString().slice(0, 10);
    await prisma.$executeRaw`DELETE FROM ai_spend_ledger WHERE day = ${today}`;
    await prisma.$executeRaw`DELETE FROM jev_route_ledger WHERE day = ${today}`;
    await prisma.$executeRaw`DELETE FROM jev_route_ledger WHERE route = ${route}`;
    ledger.resetJudgeBudget();

    expect(await ledger.reserveJevCall(100_000, route)).not.toBeNull();
    const before = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(before.routes?.[route]?.spentUsd).toBe(0.01);
    expect(before.routes?.[route]?.refused).toBe(0);

    // Second call crosses the 1-cent route cap; it must be refused, not billed.
    expect(await ledger.reserveJevCall(100_000, route)).toBeNull();
    const refused = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(refused.spentCents).toBe(before.spentCents);
    expect(refused.routes?.[route]?.spentUsd).toBe(0.01);
    expect(refused.routes?.[route]?.refused).toBe(1);

    // Simulate a process restart: memory is gone, SQL remains authoritative.
    ledger.resetJudgeBudget();
    const afterRestart = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(afterRestart.routes?.[route]?.spentUsd).toBe(0.01);
    expect(afterRestart.routes?.[route]?.refused).toBe(1);

    // Cap still enforced after the restart.
    expect(await ledger.reserveJevCall(100_000, route)).toBeNull();
    const final = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(final.routes?.[route]?.spentUsd).toBe(0.01);
    expect(final.routes?.[route]?.refused).toBe(2);
  });
});
