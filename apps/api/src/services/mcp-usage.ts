/**
 * Per-key MCP metering and the daily quota.
 *
 * The lifetime `requestsUsed` counter on a license is deliberately throttled,
 * so it is fine for a dashboard and useless for a quota or an invoice. Calls
 * here are counted once each, batched in memory, and flushed to
 * `mcp_usage_daily` on a timer. Anonymous callers have no license and are not
 * metered by key; they remain visible in the aggregate traffic counters.
 */

import { randomUUID } from 'node:crypto';
import { prisma } from './passage';
import { dayKey } from './traffic';
import { savantLimitForLicense } from './savant-quota';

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

/** UTC calendar month, the bucket every monthly allowance shares. */
export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export interface LicenseUsage {
  month: string;
  dailyUsed: number;
  monthlyUsed: number;
  /** Calls to tools other than the Savant-backed research tool. */
  readOnlyUsed: number;
  /** Savant/deep-read calls used this month (MCP research + web deep reads). */
  savantUsed: number;
  savantQuota: number;
  savantRemaining: number;
}

/**
 * Current-day and current-month usage for one key.
 *
 * Read-only and Savant are separate buckets. `SavantUsage` is the source of
 * truth for Savant because it also covers web deep reads; `McpUsageDaily`
 * supplies read-only counts and the all-tools total. The monthly total includes
 * both, for dashboards that still use the old single number.
 */
export async function getLicenseUsage(
  licenseId: string,
  license?: { tier: string; isFree: boolean }
): Promise<LicenseUsage> {
  const month = currentMonth();
  const today = dayKey();
  const rows = await prisma.mcpUsageDaily.findMany({
    where: { licenseId, day: { gte: `${month}-01` } },
    select: { day: true, tool: true, calls: true },
  });
  const quota = prisma.mcpQuota
    ? await prisma.mcpQuota.findUnique({
        where: { licenseId },
        select: { dayUsed: true, monthUsed: true },
      })
    : null;

  let dailyRows = 0;
  let monthlyRows = 0;
  let readOnlyUsed = 0;
  let savantMcpUsed = 0;
  for (const row of rows) {
    monthlyRows += row.calls;
    if (row.day === today) dailyRows += row.calls;
    if (row.tool === 'ilm_research') savantMcpUsed += row.calls;
    else readOnlyUsed += row.calls;
  }

  // mcp_quota is the enforcement path and is updated before a call is admitted;
  // mcp_usage_daily is the audit flush and can trail it by up to the flush
  // interval. Report the max so the dashboard never shows usage below what the
  // quota ledger says was consumed.
  const dailyUsed = quota ? Math.max(quota.dayUsed, dailyRows) : dailyRows;
  const monthlyUsed = quota ? Math.max(quota.monthUsed, monthlyRows) : monthlyRows;

  let savantUsed = savantMcpUsed;
  let savantQuota = license ? savantLimitForLicense(license.tier, license.isFree) : 0;
  if (license) {
    const savantRow = await prisma.savantUsage.findUnique({
      where: { subjectKey_period: { subjectKey: `license:${licenseId}`, period: month } },
      select: { used: true },
    });
    // SavantUsage includes MCP research and web deep reads; do not add the MCP
    // rows again or the same calls would be counted twice. If the row is
    // missing but MCP usage exists, fall back to the MCP count rather than
    // silently reporting zero.
    savantUsed = Math.max(savantMcpUsed, savantRow?.used ?? 0);
  }

  return {
    month,
    dailyUsed,
    monthlyUsed,
    readOnlyUsed,
    savantUsed,
    savantQuota,
    savantRemaining: Math.max(0, savantQuota - savantUsed),
  };
}

export type QuotaResult =
  | { allowed: true }
  | { allowed: false; limit: 'daily' | 'monthly' };

interface QuotaCounterRow {
  id: string;
  day: string;
  month: string;
  dayUsed: number;
  monthUsed: number;
}

async function ensureQuotaRow(
  licenseId: string,
  day: string,
  month: string
): Promise<QuotaCounterRow> {
  // INSERT ... ON CONFLICT DO NOTHING avoids the P2002 exception and noisy
  // retry log that a Prisma upsert produces when many requests race to create
  // the first quota row for a license.
  const id = randomUUID();
  const inserted = await prisma.$queryRaw<QuotaCounterRow[]>`
    INSERT INTO mcp_quota (id, license_id, day, month, day_used, month_used, updated_at)
    VALUES (${id}, ${licenseId}, ${day}, ${month}, 0, 0, now())
    ON CONFLICT (license_id) DO NOTHING
    RETURNING id, day, month, day_used AS "dayUsed", month_used AS "monthUsed"
  `;
  if (inserted.length === 1) return inserted[0];

  const existing = await prisma.mcpQuota.findUnique({
    where: { licenseId },
    select: { id: true, day: true, month: true, dayUsed: true, monthUsed: true },
  });
  if (!existing) throw new Error('MCP_QUOTA_ROW_MISSING');
  return existing;
}

function isMissingQuotaTable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, message } = error as { code?: string; message?: string };
  return code === 'P2021' || /does not exist|relation .* does not exist/i.test(message ?? '');
}

/**
 * Reserve `cost` calls against today's daily quota and this UTC month's
 * monthly quota. Resolves to the limit that blocked the call, or allowed.
 *
 * A JSON-RPC batch can carry several tool calls in one HTTP request, so the
 * unit is the tool call, not the request. The `mcp_quota` row is the authority:
 * the increment is a conditional UPDATE whose WHERE includes the remaining
 * budget, so concurrent calls cannot both consume the last slot. The row resets
 * when the UTC day/month changes. Audit rows in mcp_usage_daily remain for
 * reporting; this table prevents the last-slot race.
 *
 * If the quota database is unavailable, this fails open (the documented
 * availability preference) rather than locking a paying caller out. Keep an
 * alert on quota-store errors so a persistent outage does not silently disable
 * the cap.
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

  try {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      let quota = await ensureQuotaRow(licenseId, day, month);

      if (quota.day !== day || quota.month !== month) {
        const reset = await prisma.mcpQuota.updateMany({
          where: { id: quota.id, day: quota.day, month: quota.month },
          data: { day, month, dayUsed: 0, monthUsed: 0 },
        });
        if (reset.count !== 1) continue;
        quota = { ...quota, day, month, dayUsed: 0, monthUsed: 0 };
      }

      const updated = await prisma.mcpQuota.updateMany({
        where: {
          id: quota.id,
          day,
          month,
          ...(dailyLimit > 0 ? { dayUsed: { lte: dailyLimit - cost } } : {}),
          ...(monthlyLimit > 0 ? { monthUsed: { lte: monthlyLimit - cost } } : {}),
        },
        data: { dayUsed: { increment: cost }, monthUsed: { increment: cost } },
      });
      if (updated.count === 1) return { allowed: true };

      const fresh = await prisma.mcpQuota.findUnique({
        where: { licenseId },
        select: { day: true, month: true, dayUsed: true, monthUsed: true },
      });
      if (!fresh) continue;
      if (fresh.day !== day || fresh.month !== month) continue;
      if (dailyLimit > 0 && fresh.dayUsed + cost > dailyLimit) {
        return { allowed: false, limit: 'daily' };
      }
      if (monthlyLimit > 0 && fresh.monthUsed + cost > monthlyLimit) {
        return { allowed: false, limit: 'monthly' };
      }
      // Another request won the race; re-read and retry.
    }

    // Eight lost races is pathological; fail closed rather than exceed the cap.
    return { allowed: false, limit: 'daily' };
  } catch (error) {
    // A missing quota table is a deployment/migration fault, not a transient
    // blip: fail closed rather than silently disabling the cap.
    if (isMissingQuotaTable(error)) throw error;
    // Other database blips must not lock a paying caller out.
    return { allowed: true };
  }
}
