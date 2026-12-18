import { beforeEach, describe, expect, it, vi } from 'vitest';

const { aggregate, findMany, savantFindUnique, mcpQuota, $queryRaw } = vi.hoisted(() => ({
  aggregate: vi.fn(),
  findMany: vi.fn(),
  savantFindUnique: vi.fn(),
  mcpQuota: { upsert: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock('../src/services/passage', () => ({
  prisma: {
    mcpUsageDaily: { aggregate, findMany },
    savantUsage: { findUnique: savantFindUnique },
    mcpQuota,
    $queryRaw,
  },
}));

import {
  consumeMcpQuota,
  getLicenseUsage,
  quotaAllows,
} from '../src/services/mcp-usage';
import { dayKey } from '../src/services/traffic';

interface QuotaRow {
  id: string;
  licenseId: string;
  day: string;
  month: string;
  dayUsed: number;
  monthUsed: number;
}

/**
 * In-memory stand-in for mcp_quota that mirrors the two conditional writes the
 * service uses: upsert, reset-on-rollover, and a conditional increment whose
 * WHERE includes the remaining budget. This is what makes the cap test meaningful;
 * a mock that only counts calls would pass even when the WHERE is wrong.
 */
function installQuotaStore() {
  const rows = new Map<string, QuotaRow>();

  // The service inserts with INSERT ... ON CONFLICT DO NOTHING, then selects.
  $queryRaw.mockImplementation(async (strings: unknown, ...params: unknown[]) => {
    const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
    if (!sql.includes('ON CONFLICT')) throw new Error(`Unexpected query: ${sql}`);
    const [id, licenseId, day, month] = params as [string, string, string, string];
    if (rows.has(licenseId)) return [];
    const row: QuotaRow = { id, licenseId, day, month, dayUsed: 0, monthUsed: 0 };
    rows.set(licenseId, row);
    return [row];
  });

  mcpQuota.upsert.mockImplementation(async ({ where, create, update }: any) => {
    const existing = rows.get(where.licenseId);
    if (existing) return { ...existing, ...(update ?? {}) };
    const row: QuotaRow = { id: `q_${where.licenseId}`, ...create };
    rows.set(where.licenseId, row);
    return row;
  });

  mcpQuota.updateMany.mockImplementation(async ({ where, data }: any) => {
    const row = [...rows.values()].find((candidate) => candidate.id === where.id);
    if (!row) return { count: 0 };
    if (where.day && row.day !== where.day) return { count: 0 };
    if (where.month && row.month !== where.month) return { count: 0 };
    if (where.dayUsed && row.dayUsed > where.dayUsed.lte) return { count: 0 };
    if (where.monthUsed && row.monthUsed > where.monthUsed.lte) return { count: 0 };

    if (data.day !== undefined) row.day = data.day;
    if (data.month !== undefined) row.month = data.month;
    row.dayUsed += typeof data.dayUsed === 'number' ? data.dayUsed - row.dayUsed : data.dayUsed.increment;
    row.monthUsed += typeof data.monthUsed === 'number' ? data.monthUsed - row.monthUsed : data.monthUsed.increment;
    return { count: 1 };
  });

  mcpQuota.findUnique.mockImplementation(async ({ where }: any) => rows.get(where.licenseId) ?? null);

  return rows;
}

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

describe('getLicenseUsage', () => {
  const month = new Date().toISOString().slice(0, 7);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
    savantFindUnique.mockReset().mockResolvedValue(null);
    mcpQuota.findUnique.mockReset().mockResolvedValue(null);
  });

  it('prefers the atomic quota counters over the flushed audit rows', async () => {
    findMany.mockResolvedValue([
      { day: dayKey(), tool: 'ilm_research', calls: 2 },
      { day: dayKey(), tool: 'search', calls: 1 },
      { day: `${month}-01`, tool: 'search', calls: 4 },
    ]);
    mcpQuota.findUnique.mockResolvedValue({ dayUsed: 8, monthUsed: 12 });
    savantFindUnique.mockResolvedValue({ used: 5 });

    const usage = await getLicenseUsage('lic-quota', {
      tier: 'scholar',
      isFree: false,
    });

    expect(usage.dailyUsed).toBe(8);
    expect(usage.monthlyUsed).toBe(12);
    expect(usage.savantUsed).toBe(5);
  });

  it('falls back to the audit rows when no quota row exists', async () => {
    findMany.mockResolvedValue([
      { day: dayKey(), tool: 'search', calls: 3 },
      { day: `${month}-01`, tool: 'search', calls: 9 },
    ]);

    const usage = await getLicenseUsage('lic-rows', {
      tier: 'scholar',
      isFree: false,
    });

    expect(usage.dailyUsed).toBe(3);
    expect(usage.monthlyUsed).toBe(12);
  });
});

describe('consumeMcpQuota', () => {
  beforeEach(() => {
    aggregate.mockReset();
    aggregate.mockResolvedValue({ _sum: { calls: 0 } });
    installQuotaStore();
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

  it('reserves the whole batch cost and blocks at the boundary', async () => {
    expect(await consumeMcpQuota('lic-batch', 2, 1000, 2)).toEqual({ allowed: true });
    expect(await consumeMcpQuota('lic-batch', 2, 1000, 1)).toEqual({
      allowed: false,
      limit: 'daily',
    });
  });

  it('treats a zero monthly quota as unlimited', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect(await consumeMcpQuota('lic-unlimited', 1000, 0, 1)).toEqual({ allowed: true });
    }
  });

  it('resets the counters when the UTC day rolls over', async () => {
    const rows = installQuotaStore();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const lastMonth = new Date(Date.now() - 32 * 86_400_000).toISOString().slice(0, 7);
    rows.set('lic-roll', {
      id: 'q_lic-roll',
      licenseId: 'lic-roll',
      day: yesterday,
      month: lastMonth,
      dayUsed: 999,
      monthUsed: 999,
    });

    expect(await consumeMcpQuota('lic-roll', 10, 10, 1)).toEqual({ allowed: true });
    const row = rows.get('lic-roll');
    expect(row?.day).toBe(dayKey());
    expect(row?.dayUsed).toBe(1);
  });
});
