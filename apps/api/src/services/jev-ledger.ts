/**
 * Shared, durable Jev spend ledger.
 *
 * The old cap was per process, so it reset on every deploy/restart and was
 * multiplied by the number of instances. This ledger is one Postgres row per
 * UTC day and currency; every Jev call reserves its estimated cost before the
 * provider call and reconciles to actual token usage afterward.
 *
 * Reservation is the important half: a request checks the cap before invoking
 * the provider, so an exhausted budget cannot create a bill and then discover it.
 * The reservation is an estimate, not a promise; actual usage is reconciled
 * after the response. On any error before the provider call the reservation is
 * released; after the provider has been invoked, the estimate stays spent
 * because a timed-out request may still have been billed.
 *
 * The ledger is intentionally fail-closed for spend: if Postgres is
 * unavailable, a Jev call is refused and the caller falls back to derived
 * scoring rather than spending with no cap.
 */

import { randomUUID } from 'node:crypto';
import { prisma } from './passage';
import { recordJevBudgetExhausted } from './jev-metrics';

const USD_PER_MILLION_INPUT_TOKENS = 0.042;
const CURRENCY = 'USD';
const LEDGER_BACKEND = (process.env.JEV_LEDGER_BACKEND ?? (process.env.DATABASE_URL ? 'postgres' : 'memory')).toLowerCase();
const DAILY_LIMIT_USD = Number(process.env.JEV_DAILY_LIMIT_USD ?? process.env.JEV_BUDGET_USD ?? 0);
const LIMIT_CENTS = Number.isFinite(DAILY_LIMIT_USD) && DAILY_LIMIT_USD > 0 ? Math.round(DAILY_LIMIT_USD * 100) : 0;
// Per-route daily sub-cap. Recommendations fan out one request per chunk and
// cross-examine asks a full batch; without a route cap either can consume the
// whole daily ledger and starve weigh/ask. The default is 25% of a $2 cap.
const ROUTE_LIMIT_CENTS = Math.round(
  (Number(process.env.JEV_ROUTE_CAP_USD ?? 0.5) || 0.5) * 100
);

interface LedgerRow {
  spentCents: number;
  limitCents: number;
}

// Process mirror of the shared row, so /health and the sync budget helper are
// cheap. The database remains authoritative; the mirror is updated on every
// reserve/reconcile.
let mirror: LedgerRow = { spentCents: 0, limitCents: LIMIT_CENTS };
const memoryRows = new Map<string, LedgerRow>();
const alertedThresholds = new Set<number>();
let refused = 0;
interface RouteUsage { spentCents: number; refused: number }
interface RouteLedgerRow { route: string; spentCents: number; refused: number }
const routeUsage = new Map<string, RouteUsage>();

function routeDayKey(route: string): string {
  return `${dayKey()}:${route}`;
}

function routeSnapshot(route: string): RouteUsage {
  return routeUsage.get(routeDayKey(route)) ?? { spentCents: 0, refused: 0 };
}

/** Pure route-cap predicate, exported so the sub-cap behavior is testable. */
export function routeBudgetAvailable(
  spentCents: number,
  estimatedCents: number,
  limitCents: number = ROUTE_LIMIT_CENTS
): boolean {
  return limitCents <= 0 || spentCents + estimatedCents <= limitCents;
}

async function recordRouteRefused(route: string): Promise<void> {
  const key = routeDayKey(route);
  const row = routeSnapshot(route);
  if (isMemory()) {
    routeUsage.set(key, { spentCents: row.spentCents, refused: row.refused + 1 });
    return;
  }
  try {
    await prisma.$executeRaw`
      INSERT INTO jev_route_ledger (id, day, route, spent_cents, refused, created_at, updated_at)
      VALUES (${randomUUID()}, ${dayKey()}, ${route}, 0, 1, now(), now())
      ON CONFLICT (day, route) DO UPDATE
      SET refused = jev_route_ledger.refused + 1,
          updated_at = now()
    `;
  } catch (error) {
    console.error('[jev-budget] could not persist route refusal', error);
  }
}

/**
 * Add this call's estimate to the route row, atomically enforcing the route
 * sub-cap. Returns false when the route is over its cap. The global ledger is
 * reserved first; on false the caller releases that reservation so a route
 * refusal cannot bill the global cap.
 */
async function recordRouteSpend(route: string, estimatedCents: number): Promise<boolean> {
  if (isMemory()) return true;
  if (LIMIT_CENTS <= 0 || ROUTE_LIMIT_CENTS <= 0) return true;
  try {
    const rows = await prisma.$queryRaw<Array<{ spent_cents: number }>>`
      INSERT INTO jev_route_ledger (id, day, route, spent_cents, refused, created_at, updated_at)
      VALUES (${randomUUID()}, ${dayKey()}, ${route}, ${estimatedCents}, 0, now(), now())
      ON CONFLICT (day, route) DO UPDATE
      SET spent_cents = jev_route_ledger.spent_cents + EXCLUDED.spent_cents,
          updated_at = now()
      WHERE jev_route_ledger.spent_cents + EXCLUDED.spent_cents <= ${ROUTE_LIMIT_CENTS}
      RETURNING spent_cents
    `;
    return rows.length > 0;
  } catch (error) {
    console.error('[jev-budget] could not persist route spend', error);
    return false;
  }
}

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function centsForTokens(inputTokens: number): number {
  if (!Number.isFinite(inputTokens) || inputTokens <= 0) return 0;
  // 4.2 cents per million input tokens; round up so a small call cannot be
  // recorded for free.
  return Math.max(1, Math.ceil((inputTokens / 1_000_000) * 4.2));
}

function isMemory(): boolean {
  return LEDGER_BACKEND === 'memory';
}

function readRow(day: string): LedgerRow {
  const existing = memoryRows.get(day) ?? (isMemory() ? undefined : undefined);
  if (isMemory()) {
    return existing ?? { spentCents: 0, limitCents: LIMIT_CENTS };
  }
  // Postgres path never calls this synchronously; kept for the memory test seam.
  return existing ?? { spentCents: 0, limitCents: LIMIT_CENTS };
}

function writeRow(day: string, row: LedgerRow): void {
  if (isMemory()) memoryRows.set(day, { ...row });
  mirror = { spentCents: row.spentCents, limitCents: row.limitCents };
}

function checkAlerts(day: string, row: LedgerRow): void {
  if (row.limitCents <= 0) return;
  const ratio = row.spentCents / row.limitCents;
  for (const threshold of [50, 80, 100]) {
    if (ratio * 100 >= threshold && !alertedThresholds.has(threshold)) {
      alertedThresholds.add(threshold);
      const message =
        `[jev-budget] ${threshold}% of daily Jev ledger spent: ${row.spentCents}c / ${row.limitCents}c on ${day}`;
      if (threshold === 100) console.error(message);
      else console.warn(message);
    }
  }
}

export interface JevReservation {
  estimatedCents: number;
  day: string;
  currency: string;
}

/**
 * Reserve estimated spend before a provider call. Returns null when the shared
 * daily cap is exhausted or the ledger is unavailable.
 */
export async function reserveJevCall(estimatedInputTokens = 0, route = 'other'): Promise<JevReservation | null> {
  const day = dayKey();
  const estimatedCents = centsForTokens(estimatedInputTokens);
  const routeKey = routeDayKey(route);
  const routeRow = routeSnapshot(route);
  // An unset global budget means unlimited; the route sub-cap only applies to a
  // finite daily cap, otherwise local development would be limited by a default.
  const routeLimit = LIMIT_CENTS > 0 ? ROUTE_LIMIT_CENTS : 0;
  if (!routeBudgetAvailable(routeRow.spentCents, estimatedCents, routeLimit)) {
    await recordRouteRefused(route);
    refused += 1;
    recordJevBudgetExhausted();
    return null;
  }

  if (isMemory()) {
    const row = readRow(day);
    if (LIMIT_CENTS > 0 && row.spentCents + estimatedCents > row.limitCents) {
      refused += 1;
      recordJevBudgetExhausted();
      return null;
    }
    const next = { spentCents: row.spentCents + estimatedCents, limitCents: row.limitCents };
    writeRow(day, next);
    routeUsage.set(routeKey, { spentCents: routeRow.spentCents + estimatedCents, refused: routeRow.refused });
    checkAlerts(day, next);
    return { estimatedCents, day, currency: CURRENCY };
  }

  try {
    // The conditional UPDATE/INSERT is one statement: the cap check and the
    // reservation cannot interleave with another instance.
    const rows = await prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
      INSERT INTO ai_spend_ledger (id, day, currency, spent_cents, limit_cents, updated_at)
      VALUES (${randomUUID()}, ${day}, ${CURRENCY}, ${estimatedCents}, ${LIMIT_CENTS}, now())
      ON CONFLICT (day, currency) DO UPDATE
      SET spent_cents = ai_spend_ledger.spent_cents + EXCLUDED.spent_cents,
          updated_at = now()
      WHERE ${LIMIT_CENTS} = 0
         OR ai_spend_ledger.spent_cents + EXCLUDED.spent_cents <= ai_spend_ledger.limit_cents
      RETURNING spent_cents, limit_cents
    `;
    if (rows.length === 0) {
      refused += 1;
      recordJevBudgetExhausted();
      return null;
    }
    const row = rows[0]!;
    // Reserve globally first, then atomically enforce the route cap. If the
    // route refuses, release the global reservation so the failed attempt does
    // not spend the daily ledger.
    if (routeLimit > 0) {
      const routeSpend = await recordRouteSpend(route, estimatedCents);
      if (!routeSpend) {
        await releaseJevCall({ estimatedCents, day, currency: CURRENCY });
        await recordRouteRefused(route);
        refused += 1;
        recordJevBudgetExhausted();
        return null;
      }
    }
    writeRow(day, { spentCents: Number(row.spent_cents), limitCents: Number(row.limit_cents) });
    routeUsage.set(routeKey, { spentCents: routeRow.spentCents + estimatedCents, refused: routeRow.refused });
    checkAlerts(day, { spentCents: Number(row.spent_cents), limitCents: Number(row.limit_cents) });
    return { estimatedCents, day, currency: CURRENCY };
  } catch (error) {
    // A ledger outage must not become an open-ended spend. Fail closed to
    // derived scoring; the route/log shows the outage separately.
    console.error('[jev-budget] ledger unavailable; refusing Jev call', error);
    refused += 1;
    return null;
  }
}

/**
 * Reconcile a reservation with actual provider usage. A negative delta refunds
 * the unused estimate; a positive delta charges the difference (the estimate
 * was reserved, so the cap was already checked for that amount).
 */
export async function confirmJevUsage(reservation: JevReservation, actualInputTokens: number): Promise<void> {
  const actualCents = centsForTokens(actualInputTokens);
  const delta = actualCents - reservation.estimatedCents;
  if (delta === 0) return;

  if (isMemory()) {
    const row = readRow(reservation.day);
    const raw = Math.max(0, row.spentCents + delta);
    // Never let reconciliation push a hard-capped day past its limit. The
    // estimate was reserved before the call, so this is a rare reconciliation
    // overage; capping keeps the invariant the cap promises.
    const next = {
      spentCents: row.limitCents > 0 ? Math.min(raw, row.limitCents) : raw,
      limitCents: row.limitCents,
    };
    if (next.spentCents !== raw) {
      console.warn(
        `[jev-budget] provider usage exceeded daily cap: projected ${raw}c / limit ${row.limitCents}c; enforced ${next.spentCents}c`
      );
    }
    writeRow(reservation.day, next);
    checkAlerts(reservation.day, next);
    return;
  }

  try {
    // Lock the day row while projecting actual usage, so an overage can be
    // logged without relying on a post-clamp value that hides how much was
    // billed. The update itself remains a single atomic statement.
    const before = await prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
      SELECT spent_cents, limit_cents
      FROM ai_spend_ledger
      WHERE day = ${reservation.day} AND currency = ${reservation.currency}
      FOR UPDATE
    `;
    const previous = before[0];
    const projected = previous ? Number(previous.spent_cents) + delta : delta;
    if (
      previous &&
      Number(previous.limit_cents) > 0 &&
      projected > Number(previous.limit_cents)
    ) {
      console.warn(
        `[jev-budget] provider usage exceeded daily cap: projected ${projected}c / limit ${Number(previous.limit_cents)}c; enforcing cap`
      );
    }

    const rows = await prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
      UPDATE ai_spend_ledger
      SET spent_cents = CASE
            WHEN limit_cents > 0 THEN LEAST(limit_cents, spent_cents + ${delta})
            ELSE spent_cents + ${delta}
          END,
          updated_at = now()
      WHERE day = ${reservation.day} AND currency = ${reservation.currency}
      RETURNING spent_cents, limit_cents
    `;
    if (rows.length > 0) {
      const row = rows[0]!;
      writeRow(reservation.day, { spentCents: Number(row.spent_cents), limitCents: Number(row.limit_cents) });
      checkAlerts(reservation.day, { spentCents: Number(row.spent_cents), limitCents: Number(row.limit_cents) });
    }
  } catch (error) {
    console.error('[jev-budget] could not reconcile usage', error);
  }
}

/** Release a reservation made before the provider was invoked. */
export async function releaseJevCall(reservation: JevReservation): Promise<void> {
  if (reservation.estimatedCents === 0) return;
  if (isMemory()) {
    const row = readRow(reservation.day);
    writeRow(reservation.day, {
      spentCents: Math.max(0, row.spentCents - reservation.estimatedCents),
      limitCents: row.limitCents,
    });
    return;
  }
  try {
    await prisma.$executeRaw`
      UPDATE ai_spend_ledger
      SET spent_cents = GREATEST(0, spent_cents - ${reservation.estimatedCents}), updated_at = now()
      WHERE day = ${reservation.day} AND currency = ${reservation.currency}
    `;
  } catch (error) {
    console.error('[jev-budget] could not release reservation', error);
  }
}

export interface JudgeBudgetSnapshot {
  spentUsd: number;
  spentCents: number;
  limitUsd: number | null;
  exhausted: boolean;
  refused: number;
  /**
   * Per-route usage for the current UTC day. Hydrated from SQL in getJevBudgetSnapshot
   * so /ops survives restarts; memory is only a same-process convenience cache.
   */
  routes?: Record<string, { spentUsd: number; limitUsd: number | null; refused: number }>;
}

function routeSnapshots(rows: Iterable<RouteLedgerRow> = routeUsageValues()): NonNullable<JudgeBudgetSnapshot['routes']> {
  const out: NonNullable<JudgeBudgetSnapshot['routes']> = {};
  for (const row of rows) {
    out[row.route] = {
      spentUsd: Number(((row.spentCents / 100).toFixed(6))),
      limitUsd: LIMIT_CENTS > 0 && ROUTE_LIMIT_CENTS > 0 ? Number(((ROUTE_LIMIT_CENTS / 100).toFixed(6))) : null,
      refused: row.refused,
    };
  }
  return out;
}

function routeUsageValues(): RouteLedgerRow[] {
  return [...routeUsage.entries()].map(([key, row]) => ({
    route: key.slice(key.indexOf(':') + 1),
    spentCents: row.spentCents,
    refused: row.refused,
  }));
}

export function judgeBudget(): JudgeBudgetSnapshot {
  return {
    spentUsd: Number(((mirror.spentCents / 100).toFixed(6))),
    spentCents: mirror.spentCents,
    limitUsd: mirror.limitCents > 0 ? Number((mirror.limitCents / 100).toFixed(6)) : null,
    exhausted: mirror.limitCents > 0 && mirror.spentCents >= mirror.limitCents,
    refused,
    routes: routeSnapshots(),
  };
}

let budgetCache: { value: JudgeBudgetSnapshot; expiresAt: number } | null = null;
const BUDGET_CACHE_MS = 1_000;

/**
 * Public-safe budget view. Exact spend/cap are internal: /health is polled by
 * platform and browsers, and the exact figures reveal the reset/exhaustion
 * window. Ops keeps the full ledger snapshot behind the admin token.
 */
export function publicJevBudgetSnapshot(snapshot: JudgeBudgetSnapshot): {
  exhausted: boolean;
  refused: number;
} {
  return { exhausted: snapshot.exhausted, refused: snapshot.refused };
}

export async function getJevBudgetSnapshot(
  options: { forceFresh?: boolean } = {}
): Promise<JudgeBudgetSnapshot> {
  if (!options.forceFresh && budgetCache && Date.now() < budgetCache.expiresAt) {
    return budgetCache.value;
  }
  if (isMemory()) {
    const value = judgeBudget();
    if (!options.forceFresh) budgetCache = { value, expiresAt: Date.now() + BUDGET_CACHE_MS };
    return value;
  }
  try {
    const result = await Promise.race([
      Promise.all([
        prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
          SELECT spent_cents, limit_cents
          FROM ai_spend_ledger
          WHERE day = ${dayKey()} AND currency = ${CURRENCY}
          LIMIT 1
        `,
        prisma.$queryRaw<Array<{ route: string; spent_cents: number; refused: number }>>`
          SELECT route, spent_cents, refused
          FROM jev_route_ledger
          WHERE day = ${dayKey()}
        `,
      ]),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1000)),
    ]);
  if (!result) throw new Error('budget ledger query timed out');
    const [rows, routeRows] = result;
    const normalizedRouteRows: RouteLedgerRow[] = routeRows.map((row) => ({
      route: row.route,
      spentCents: Number(row.spent_cents),
      refused: Number(row.refused),
    }));
    if (rows.length === 0) {
      const fallback = judgeBudget();
      fallback.routes = routeSnapshots(normalizedRouteRows);
      return fallback;
    }
    const row = rows[0]!;
    const spentCents = Number(row.spent_cents);
    const limitCents = Number(row.limit_cents);
    const value: JudgeBudgetSnapshot = {
      spentUsd: Number((spentCents / 100).toFixed(6)),
      spentCents,
      limitUsd: limitCents > 0 ? Number((limitCents / 100).toFixed(6)) : null,
      exhausted: limitCents > 0 && spentCents >= limitCents,
      refused,
      routes: routeSnapshots(normalizedRouteRows),
    };
    if (!options.forceFresh) budgetCache = { value, expiresAt: Date.now() + BUDGET_CACHE_MS };
    return value;
  } catch (error) {
    console.error('[jev-budget] could not read ledger', error);
    const value = judgeBudget();
    if (!options.forceFresh) budgetCache = { value, expiresAt: Date.now() + BUDGET_CACHE_MS };
    return value;
  }
}

/** Test seam: forget this process's mirror and memory rows. */
export function resetJudgeBudget(): void {
  mirror = { spentCents: 0, limitCents: LIMIT_CENTS };
  memoryRows.clear();
  routeUsage.clear();
  alertedThresholds.clear();
  budgetCache = null;
  refused = 0;
}
