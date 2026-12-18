import { describe, expect, it } from 'vitest';
import { consumeMcpQuota } from '../src/services/mcp-usage';
import { prisma } from '../src/services/passage';

// Real-Postgres concurrency test. Run with:
//   DATABASE_URL=... INTEGRATION=1 npx vitest run apps/api/test/mcp-usage.integration.test.ts
// The unit suite keeps mocks; this file is skipped unless both variables are set.
const enabled = process.env.INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)('MCP quota against Postgres', () => {
  it('allows exactly the daily cap under 50 concurrent reservations', async () => {
    const licenseId = `test-conc-daily-${Date.now()}`;
    const results = await Promise.all(
      Array.from({ length: 50 }, () => consumeMcpQuota(licenseId, 10, 1000, 1))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
    expect(results.filter((r) => !r.allowed && r.limit === 'daily')).toHaveLength(40);
  });

  it('allows exactly the monthly cap under 50 concurrent reservations', async () => {
    const licenseId = `test-conc-monthly-${Date.now()}`;
    const results = await Promise.all(
      Array.from({ length: 50 }, () => consumeMcpQuota(licenseId, 1000, 7, 1))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(7);
    expect(results.filter((r) => !r.allowed && r.limit === 'monthly')).toHaveLength(43);
  });

  it('resets an expired row before admitting the first call', async () => {
    const licenseId = `test-conc-rollout-${Date.now()}`;
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await prisma.mcpQuota.create({
      data: {
        licenseId,
        day: yesterday,
        month: yesterday.slice(0, 7),
        dayUsed: 10,
        monthUsed: 10,
      },
    });

    await expect(consumeMcpQuota(licenseId, 10, 10, 1)).resolves.toEqual({ allowed: true });
    const row = await prisma.mcpQuota.findUnique({ where: { licenseId } });
    expect(row?.day).toBe(new Date().toISOString().slice(0, 10));
    expect(row?.dayUsed).toBe(1);
  });
});
