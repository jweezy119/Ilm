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

export function resetMcpQuotaCache(): void {
  quotaCache.clear();
}

/**
 * Reserve `cost` calls against today's quota. False means the caller is over it.
 *
 * A JSON-RPC batch can carry several tool calls in one HTTP request, so the
 * unit is the tool call, not the request.
 */
export async function consumeMcpQuota(licenseId: string, limit: number, cost = 1): Promise<boolean> {
  if (!Number.isFinite(limit) || limit <= 0) return true;
  if (cost <= 0) return true;

  const day = dayKey();
  const cached = quotaCache.get(licenseId);
  let used: number;

  if (cached?.day === day) {
    used = cached.used;
  } else {
    try {
      const aggregate = await prisma.mcpUsageDaily.aggregate({
        where: { licenseId, day },
        _sum: { calls: true },
      });
      used = aggregate._sum.calls ?? 0;
    } catch {
      // A database hiccup must not lock a paying caller out.
      used = 0;
    }
  }

  // used + cost must fit inside the limit.
  if (!quotaAllows(used + cost - 1, limit)) {
    quotaCache.set(licenseId, { day, used });
    return false;
  }

  quotaCache.set(licenseId, { day, used: used + cost });
  return true;
}
