import { beforeEach, describe, expect, it, vi } from 'vitest';

const { aggregate } = vi.hoisted(() => ({ aggregate: vi.fn() }));

vi.mock('../src/services/passage', () => ({
  prisma: { mcpUsageDaily: { aggregate } },
}));

import {
  consumeMcpQuota,
  quotaAllows,
  resetMcpQuotaCache,
} from '../src/services/mcp-usage';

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