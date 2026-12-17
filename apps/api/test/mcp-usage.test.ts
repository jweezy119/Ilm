import { beforeEach, describe, expect, it, vi } from 'vitest';

const { aggregate, findMany, savantFindUnique } = vi.hoisted(() => ({
  aggregate: vi.fn(),
  findMany: vi.fn(),
  savantFindUnique: vi.fn(),
}));

vi.mock('../src/services/passage', () => ({
  prisma: {
    mcpUsageDaily: { aggregate, findMany },
    savantUsage: { findUnique: savantFindUnique },
  },
}));

import {
  consumeMcpQuota,
  getLicenseUsage,
  quotaAllows,
  resetMcpQuotaCache,
} from '../src/services/mcp-usage';
import { dayKey } from '../src/services/traffic';

describe('quotaAllows', () => {
  it('allows calls below the limit', () => {
    expect(quotaAllows(0, 100)).toBe(true);
    expect(quotaAllows(99, 100)).toBe(true);
  });

  it('stops at the limit', () => {
    expect(quotaAllows(100, 100)).toBe(false);
    expect(quotaAllows(101, 100)).toBe(false);
  });

  it('treats zero (or negative) as unlimited', () => {
    expect(quotaAllows(10_000_000, 0)).toBe(true);
    expect(quotaAllows(10_000_000, -1)).toBe(true);
  });
});

describe('consumeMcpQuota', () => {
  beforeEach(() => {
    resetMcpQuotaCache();
    aggregate.mockReset();
    aggregate.mockResolvedValue({ _sum: { calls: 0 } });
  });

  it('enforces the monthly cap and names the limit', async () => {
    expect(await consumeMcpQuota('lic-month', 1000, 2, 1)).toEqual({ allowed: true });
    expect(await consumeMcpQuota('lic-month', 1000, 2, 1)).toEqual({ allowed: true });
    expect(await consumeMcpQuota('lic-month', 1000, 2, 1)).toEqual({
      allowed: false,
      limit: 'monthly',
    });
  });

  it('enforces the daily cap independently', async () => {
    expect(await consumeMcpQuota('lic-day', 2, 1000, 1)).toEqual({ allowed: true });
    expect(await consumeMcpQuota('lic-day', 2, 1000, 1)).toEqual({ allowed: true });
    expect(await consumeMcpQuota('lic-day', 2, 1000, 1)).toEqual({
      allowed: false,
      limit: 'daily',
    });
  });

  it('treats a zero monthly quota as unlimited', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect(await consumeMcpQuota('lic-unlimited', 1000, 0, 1)).toEqual({ allowed: true });
    }
  });
});

describe('getLicenseUsage', () => {
  beforeEach(() => {
    resetMcpQuotaCache();
    findMany.mockReset();
    savantFindUnique.mockReset();
    findMany.mockResolvedValue([
      { day: dayKey(), tool: 'ilm_search_passages', calls: 3 },
      { day: dayKey(), tool: 'ilm_research', calls: 2 },
    ]);
    savantFindUnique.mockResolvedValue({ used: 5 });
  });

  it('reports read-only and Savant usage in separate buckets', async () => {
    const usage = await getLicenseUsage('lic-1', { tier: 'developer', isFree: false });
    expect(usage.readOnlyUsed).toBe(3);
    expect(usage.savantUsed).toBe(5);
    expect(usage.savantQuota).toBe(50);
    expect(usage.savantRemaining).toBe(45);
    expect(usage.monthlyUsed).toBe(5);
  });

  it('falls back to MCP research counts when the Savant row is missing', async () => {
    savantFindUnique.mockResolvedValue(null);
    const usage = await getLicenseUsage('lic-1', { tier: 'developer', isFree: false });
    expect(usage.savantUsed).toBe(2);
  });
});