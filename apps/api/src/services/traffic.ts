/**
 * Aggregate traffic counters.
 *
 * Counts only: a UTC day, a surface (`mcp` or `api`), a route pattern or tool
 * name, calls, errors and total milliseconds. No prompts, no IPs, no identities.
 *
 * Writes are batched in memory and flushed periodically rather than one UPDATE
 * per request, so metering cannot become a write amplifier under load. Failures
 * are swallowed: telemetry must never break a response.
 */

import { prisma } from './passage';
import { isPackStorageEnabled } from '../lib/pack-store';

const FLUSH_MS = 15_000;

export interface TrafficRow {
  day: string;
  surface: string;
  name: string;
  calls: number;
  errors: number;
  totalMs: number;
}

export interface TrafficStats {
  days: number;
  sinceDay: string;
  totals: { calls: number; errors: number; avgMs: number; mcpCalls: number; apiCalls: number; webEvents: number };
  byDay: Array<{ day: string; calls: number; errors: number; mcpCalls: number; apiCalls: number; webEvents: number }>;
  mcp: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
  api: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
  /** Aggregate product events reported by the web client: names and counts only. */
  web: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
}

type Pending = TrafficRow;

const pending = new Map<string, Pending>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** UTC calendar day, the bucket every counter shares. */
export function dayKey(at: Date = new Date()): string {
  return at.toISOString().slice(0, 10);
}

function scheduleFlush(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushTraffic();
  }, FLUSH_MS);
  // Never hold the process open just to flush telemetry.
  (timer as { unref?: () => void }).unref?.();
}

/**
 * Queue one request, tool call or product event.
 *
 * `web` is the aggregate product-event surface: the web client reports that
 * something happened, with no identifier attached, and it lands in the same
 * daily counter as everything else.
 */
export function recordTraffic(surface: 'mcp' | 'api' | 'web', name: string, ms: number, error = false): void {
  if (isPackStorageEnabled()) return;

  const day = dayKey();
  const label = name.trim() || 'unknown';
  const key = `${day}|${surface}|${label}`;
  const row = pending.get(key) ?? { day, surface, name: label, calls: 0, errors: 0, totalMs: 0 };

  row.calls += 1;
  if (error) row.errors += 1;
  row.totalMs += Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  pending.set(key, row);
  scheduleFlush();
}

/** Persist everything queued. Safe to call at shutdown and from the timer. */
export async function flushTraffic(): Promise<void> {
  if (pending.size === 0) return;

  const rows = [...pending.values()];
  pending.clear();

  try {
    await Promise.all(
      rows.map((row) =>
        prisma.trafficDaily.upsert({
          where: { day_surface_name: { day: row.day, surface: row.surface, name: row.name } },
          create: row,
          update: {
            calls: { increment: row.calls },
            errors: { increment: row.errors },
            totalMs: { increment: row.totalMs },
          },
        })
      )
    );
  } catch {
    // Put the counters back so a brief database outage does not silently lose
    // them, and try again on the next tick.
    for (const row of rows) {
      const key = `${row.day}|${row.surface}|${row.name}`;
      const held = pending.get(key);
      if (held) {
        held.calls += row.calls;
        held.errors += row.errors;
        held.totalMs += row.totalMs;
      } else {
        pending.set(key, row);
      }
    }
    scheduleFlush();
  }
}

/**
 * Fold raw counters into what the dashboard shows.
 *
 * Pure, so the day-filling and grouping can be tested without a database. Days
 * with no traffic are kept as zeroes: a gap in a chart should read as "nothing
 * happened", not as missing data.
 */
export function summarizeTraffic(rows: TrafficRow[], days: number, now: Date = new Date()): TrafficStats {
  const span = Math.min(90, Math.max(1, Math.floor(days)));
  const sinceDay = dayKey(new Date(now.getTime() - (span - 1) * 86_400_000));

  const byDayMap = new Map<string, { calls: number; errors: number; mcpCalls: number; apiCalls: number; webEvents: number }>();
  for (let i = 0; i < span; i += 1) {
    const day = dayKey(new Date(now.getTime() - (span - 1 - i) * 86_400_000));
    byDayMap.set(day, { calls: 0, errors: 0, mcpCalls: 0, apiCalls: 0, webEvents: 0 });
  }

  type Surface = 'mcp' | 'api' | 'web';
  const byName: Record<Surface, Map<string, { calls: number; errors: number; totalMs: number }>> = {
    mcp: new Map(),
    api: new Map(),
    web: new Map(),
  };
  const totals = { calls: 0, errors: 0, totalMs: 0, mcpCalls: 0, apiCalls: 0, webEvents: 0 };

  for (const row of rows) {
    if (row.day < sinceDay) continue;
    const day = byDayMap.get(row.day);
    if (day) {
      day.calls += row.calls;
      day.errors += row.errors;
      if (row.surface === 'mcp') day.mcpCalls += row.calls;
      else if (row.surface === 'api') day.apiCalls += row.calls;
      else if (row.surface === 'web') day.webEvents += row.calls;
    }

    totals.calls += row.calls;
    totals.errors += row.errors;
    totals.totalMs += row.totalMs;
    if (row.surface === 'mcp') totals.mcpCalls += row.calls;
    else if (row.surface === 'api') totals.apiCalls += row.calls;
    else if (row.surface === 'web') totals.webEvents += row.calls;

    if (row.surface !== 'mcp' && row.surface !== 'api' && row.surface !== 'web') continue;
    const bucket = byName[row.surface].get(row.name) ?? { calls: 0, errors: 0, totalMs: 0 };
    bucket.calls += row.calls;
    bucket.errors += row.errors;
    bucket.totalMs += row.totalMs;
    byName[row.surface].set(row.name, bucket);
  }

  const toList = (map: Map<string, { calls: number; errors: number; totalMs: number }>) =>
    [...map.entries()]
      .map(([name, value]) => ({
        name,
        calls: value.calls,
        errors: value.errors,
        avgMs: value.calls > 0 ? Math.round(value.totalMs / value.calls) : 0,
      }))
      .sort((a, b) => b.calls - a.calls);

  return {
    days: span,
    sinceDay,
    totals: {
      calls: totals.calls,
      errors: totals.errors,
      avgMs: totals.calls > 0 ? Math.round(totals.totalMs / totals.calls) : 0,
      mcpCalls: totals.mcpCalls,
      apiCalls: totals.apiCalls,
      webEvents: totals.webEvents,
    },
    byDay: [...byDayMap.entries()].map(([day, value]) => ({ day, ...value })),
    mcp: toList(byName.mcp),
    api: toList(byName.api),
    web: toList(byName.web),
  };
}

/** Read the window from Postgres, including counters not yet flushed. */
export async function trafficStats(days = 14): Promise<TrafficStats> {
  const span = Math.min(90, Math.max(1, Math.floor(days)));
  const since = new Date(Date.now() - (span - 1) * 86_400_000);
  const sinceDay = dayKey(since);

  let rows: TrafficRow[] = [];
  if (!isPackStorageEnabled()) {
    try {
      rows = await prisma.trafficDaily.findMany({
        where: { day: { gte: sinceDay } },
        orderBy: [{ day: 'asc' }, { surface: 'asc' }, { name: 'asc' }],
        take: 5000,
        select: { day: true, surface: true, name: true, calls: true, errors: true, totalMs: true },
      });
    } catch {
      rows = [];
    }
  }

  // Show queued counters too, so the dashboard is current between flushes.
  for (const row of pending.values()) {
    if (row.day < sinceDay) continue;
    const existing = rows.find((r) => r.day === row.day && r.surface === row.surface && r.name === row.name);
    if (existing) {
      existing.calls += row.calls;
      existing.errors += row.errors;
      existing.totalMs += row.totalMs;
    } else {
      rows.push({ ...row });
    }
  }

  return summarizeTraffic(rows, span);
}
