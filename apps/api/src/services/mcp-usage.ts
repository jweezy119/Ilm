/**
 * Per-key MCP metering and the daily quota.
 *
 * The lifetime `requestsUsed` counter on a license is deliberately throttled,
 * so it is fine for a dashboard and useless for a quota or an invoice. Calls
 * here are counted once each, batched in memory, and flushed to
 * `mcp_usage_daily` on a timer. Anonymous callers have no license and are not
 * metered by key; they remain visible in the aggregate traffic counters.
 */

import { prisma } from './passage';
import { dayKey } from './traffic';

const FLUSH_MS = 15_000;

interface PendingRow {
  licenseId: string;
  day: string;
  tool: string;
  calls: number;
  errors: number;
}

const pending = new Map<string, PendingRow>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** A limit of zero means unlimited. */
export function quotaAllows(used: number, limit: number): boolean {
  return limit <= 0 || used < limit;
}

function scheduleFlush(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushMcpUsage();
  }, FLUSH_MS);
  (timer as { unref?: () => void }).unref?.();
}

/** Count one tool call for a licensed caller. Anonymous calls are a no-op. */
export function recordMcpUsage(licenseId: string | undefined, tool: string, error = false): void {
  if (!licenseId) return;

  const day = dayKey();
  const label = tool.trim() || 'unknown';
  const key = `${licenseId}|${day}|${label}`;
  const row = pending.get(key) ?? { licenseId, day, tool: label, calls: 0, errors: 0 };

  row.calls += 1;
  if (error) row.errors += 1;
  pending.set(key, row);
  scheduleFlush();
}

export async function flushMcpUsage(): Promise<void> {
  if (pending.size === 0) return;

  const rows = [...pending.values()];
  pending.clear();

  try {
    await Promise.all(
      rows.map((row) =>
        prisma.mcpUsageDaily.upsert({
          where: { licenseId_day_tool: { licenseId: row.licenseId, day: row.day, tool: row.tool } },
          create: row,
          update: { calls: { increment: row.calls }, errors: { increment: row.errors } },
        })
      )
    );
  } catch {
    for (const row of rows) {
      const key = `${row.licenseId}|${row.day}|${row.tool}`;
      const held = pending.get(key);
      if (held) {
        held.calls += row.calls;
        held.errors += row.errors;
      } else {
        pending.set(key, row);
      }
    }
    scheduleFlush();
  }
}

/**
 * In-memory view of today's usage per license.
 *
 * One aggregate read per license per day seeds it; after that the count is
 * incremented here, so a burst of calls does not turn the quota into a database
 * read per request. Slightly racy under concurrency, which is acceptable for a
 * soft quota.
 */
const quotaCache = new Map<string, { day: string; used: number }>();
const monthlyQuotaCache = new Map<string, { month: string; used: number }>();

export function resetMcpQuotaCache(): void {
  quotaCache.clear();
  monthlyQuotaCache.clear();
}

/** UTC calendar month, the bucket every monthly allowance shares. */
export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

function monthStart(month: string): string {
  return `${month}-01`;
}

export interface LicenseUsage {
  month: string;
  dailyUsed: number;
  monthlyUsed: number;
}

/** Current-day and current-month MCP call counts for one key. */
export async function getLicenseUsage(licenseId: string): Promise<LicenseUsage> {
  const month = currentMonth();
  const [daily, monthly] = await Promise.all([
    prisma.mcpUsageDaily.aggregate({
      where: { licenseId, day: dayKey() },
      _sum: { calls: true },
    }),
    prisma.mcpUsageDaily.aggregate({
      where: { licenseId, day: { gte: monthStart(month) } },
      _sum: { calls: true },
    }),
  ]);
  return { month, dailyUsed: daily._sum.calls ?? 0, monthlyUsed: monthly._sum.calls ?? 0 };
}

export type QuotaResult =
  | { allowed: true }
  | { allowed: false; limit: 'daily' | 'monthly' };

/**
 * Reserve `cost` calls against today's daily quota and this UTC month's
 * monthly quota. Resolves to the limit that blocked the call, or allowed.
 *
 * A JSON-RPC batch can carry several tool calls in one HTTP request, so the
 * unit is the tool call, not the request. Both checks use the same soft,
 * in-memory-plus-database pattern as the daily quota: a restart or a database
 * blip may undercount by a few calls, but must not lock a paying caller out.
 */

export async function consumeMcpQuota(
  licenseId: string,
  dailyLimit: number,
  monthlyLimit: number,
  cost = 1
): Promise<QuotaResult> {
  if (cost <= 0) return { allowed: true };

  const day = dayKey();
  const month = currentMonth();

  let dailyUsed: number;
  const dailyCached = quotaCache.get(licenseId);
  if (dailyCached?.day === day) {
    dailyUsed = dailyCached.used;
  } else {
    try {
      const aggregate = await prisma.mcpUsageDaily.aggregate({
        where: { licenseId, day },
        _sum: { calls: true },
      });
      dailyUsed = aggregate._sum.calls ?? 0;
    } catch {
      // A database hiccup must not lock a paying caller out.
      dailyUsed = 0;
    }
  }

  if (!quotaAllows(dailyUsed + cost - 1, dailyLimit)) {
    quotaCache.set(licenseId, { day, used: dailyUsed });
    return { allowed: false, limit: 'daily' };
  }

  let monthlyUsed: number;
  const monthlyCached = monthlyQuotaCache.get(licenseId);
  if (monthlyCached?.month === month) {
    monthlyUsed = monthlyCached.used;
  } else {
    try {
      const aggregate = await prisma.mcpUsageDaily.aggregate({
        where: { licenseId, day: { gte: monthStart(month) } },
        _sum: { calls: true },
      });
      monthlyUsed = aggregate._sum.calls ?? 0;
    } catch {
      monthlyUsed = 0;
    }
  }

  if (!quotaAllows(monthlyUsed + cost - 1, monthlyLimit)) {
    monthlyQuotaCache.set(licenseId, { month, used: monthlyUsed });
    return { allowed: false, limit: 'monthly' };
  }

  quotaCache.set(licenseId, { day, used: dailyUsed + cost });
  monthlyQuotaCache.set(licenseId, { month, used: monthlyUsed + cost });
  return { allowed: true };
}
