import { afterAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/services/passage';

const run = process.env.INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
if (run) {
  process.env.JEV_LEDGER_BACKEND = 'postgres';
  process.env.JEV_DAILY_LIMIT_USD = '10';
  process.env.JEV_ROUTE_CAP_USD = '0.01';
}
const ledger = run ? await import('../src/services/jev-ledger') : null;

describe.skipIf(!run)('Jev UTC day rollover', () => {
  const oldDay = '2020-01-01';
  const newDay = '2026-12-31';
  const oldRoute = 'rollover-old';
  const route = 'rollover-test';

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM jev_route_ledger WHERE day IN (${oldDay}, ${newDay})`;
    await prisma.$executeRaw`DELETE FROM ai_spend_ledger WHERE day IN (${oldDay}, ${newDay})`;
    vi.useRealTimers();
    vi.setSystemTime(new Date());
    await prisma.$disconnect();
  });

  it('starts a fresh day with the env cap and does not leak old route rows', async () => {
    if (!ledger) throw new Error('ledger unavailable');
    await prisma.$executeRaw`DELETE FROM jev_route_ledger WHERE day IN (${oldDay}, ${newDay})`;
    await prisma.$executeRaw`DELETE FROM ai_spend_ledger WHERE day IN (${oldDay}, ${newDay})`;
    await prisma.$executeRaw`INSERT INTO ai_spend_ledger (id, day, currency, spent_cents, limit_cents, created_at, updated_at)
      VALUES ('rollover-old-day', ${oldDay}, 'USD', 200, 200, now(), now())`;
    await prisma.$executeRaw`INSERT INTO jev_route_ledger (id, day, route, spent_cents, refused, created_at, updated_at)
      VALUES ('rollover-old-route', ${oldDay}, ${oldRoute}, 100, 0, now(), now())`;

    vi.setSystemTime(new Date(`${newDay}T00:30:00.000Z`));
    ledger.resetJudgeBudget();

    expect(await ledger.reserveJevCall(100_000, route)).not.toBeNull();
    const snap = await ledger.getJevBudgetSnapshot({ forceFresh: true });
    expect(snap.spentCents).toBe(1);
    expect(snap.limitUsd).toBe(10);
    expect(snap.routes?.[route]?.spentUsd).toBe(0.01);
    expect(snap.routes?.[oldRoute]).toBeUndefined();

    const old = await prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
      SELECT spent_cents, limit_cents FROM ai_spend_ledger WHERE day = ${oldDay}
    `;
    expect(old[0]?.spent_cents).toBe(200);
    expect(old[0]?.limit_cents).toBe(200);
  });
});
