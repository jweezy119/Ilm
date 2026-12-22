/**
 * Single ops-data endpoint for /ops.
 *
 * Admin-gated, read-only, and PII-free: aggregates the existing in-process
 * Prometheus counters and the two operational tables. The web page calls this
 * through /api/admin/ops, so the browser never sees ADMIN_TOKEN or a database
 * connection string.
 */

import type { FastifyInstance } from 'fastify';
import { ok, requireAdmin } from './shared';
import { prisma } from '../services/passage';
import { getObservabilitySnapshot } from '../services/observability';
import { getJevBudgetSnapshot } from '../services/jev-ledger';
import { getJevEvents, getJevMetrics } from '../services/jev-metrics';

type Safe<T> = { ok: true; value: T } | { ok: false; error: string };

async function safe<T>(label: string, run: () => T | Promise<T>): Promise<Safe<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    console.error(`[ops] ${label} unavailable`, error);
    return { ok: false, error: error instanceof Error ? error.message : 'unknown' };
  }
}

function percent(spentCents: number, limitCents: number): number {
  if (!Number.isFinite(spentCents) || !Number.isFinite(limitCents) || limitCents <= 0) return 0;
  return Math.min(100, Math.round((spentCents / limitCents) * 10000) / 100);
}

export async function registerOpsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/ops', async (_request, reply) => {
    const denied = requireAdmin(_request, reply);
    if (denied) return denied;

    const day = new Date().toISOString().slice(0, 10);
    const snapshot = await safe('observability', () => getObservabilitySnapshot());
    const jev = await safe('jev-metrics', () => getJevMetrics());
    const budget = await safe('jev-budget', () => getJevBudgetSnapshot());
    const ledger = await safe('ledger', async () => {
      const rows = await prisma.$queryRaw<Array<{ spent_cents: number; limit_cents: number }>>`
        SELECT spent_cents, limit_cents
        FROM ai_spend_ledger
        WHERE day = ${day} AND currency = 'USD'
        LIMIT 1
      `;
      return rows[0] ?? null;
    });
    const quotas = await safe('quotas', async () => {
      const rows = await prisma.$queryRaw<Array<{ tracked: number; used: number }>>`
        SELECT COUNT(*)::int AS tracked, COALESCE(SUM(used), 0)::int AS used
        FROM api_quota_daily
        WHERE day = ${day}
      `;
      return rows[0] ?? { tracked: 0, used: 0 };
    });
    const licenses = await safe('licenses', async () => {
      const rows = await prisma.$queryRaw<Array<{ total: number; active: number; revoked: number; free: number }>>`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE status = 'active')::int AS active,
               COUNT(*) FILTER (WHERE status = 'revoked')::int AS revoked,
               COUNT(*) FILTER (WHERE is_free)::int AS free
        FROM licenses
      `;
      return rows[0] ?? { total: 0, active: 0, revoked: 0, free: 0 };
    });

    const ledgerRow = ledger.ok ? ledger.value : null;
    const budgetValue = budget.ok ? budget.value : null;
    const spentCents = ledgerRow?.spent_cents != null ? Number(ledgerRow.spent_cents) : 0;
    const limitCents =
      ledgerRow?.limit_cents != null
        ? Number(ledgerRow.limit_cents)
        : budgetValue?.limitUsd != null
          ? Math.round(budgetValue.limitUsd * 100)
          : 0;

    return ok({
      generatedAt: new Date().toISOString(),
      day,
      process: {
        rssBytes: process.memoryUsage().rss,
        heapUsedBytes: process.memoryUsage().heapUsed,
        heapTotalBytes: process.memoryUsage().heapTotal,
        externalBytes: process.memoryUsage().external,
        uptimeSeconds: Math.round(process.uptime()),
      },
      metrics: snapshot.ok ? snapshot.value : null,
      metricsError: snapshot.ok ? null : snapshot.error,
      jev: jev.ok
        ? {
            ...jev.value,
            events: getJevEvents(20),
          }
        : null,
      jevError: jev.ok ? null : jev.error,
      budget: budgetValue
        ? {
            spentUsd: budgetValue.spentUsd,
            spentCents: budgetValue.spentCents,
            limitUsd: budgetValue.limitUsd,
            exhausted: budgetValue.exhausted,
            refused: budgetValue.refused,
          }
        : null,
      budgetError: budget.ok ? null : budget.error,
      ledger: {
        day,
        spentCents,
        limitCents,
        spentUsd: Number((spentCents / 100).toFixed(6)),
        limitUsd: limitCents > 0 ? Number((limitCents / 100).toFixed(6)) : null,
        percent: percent(spentCents, limitCents),
        exhausted: limitCents > 0 && spentCents >= limitCents,
        available: ledger.ok,
        error: ledger.ok ? null : ledger.error,
      },
      quotas: quotas.ok
        ? { day, trackedKeys: quotas.value.tracked, usedTotal: quotas.value.used, available: true }
        : { day, trackedKeys: 0, usedTotal: 0, available: false, error: quotas.error },
      licenses: licenses.ok
        ? {
            total: licenses.value.total,
            active: licenses.value.active,
            revoked: licenses.value.revoked,
            free: licenses.value.free,
            available: true,
          }
        : {
            total: 0,
            active: 0,
            revoked: 0,
            free: 0,
            available: false,
            error: licenses.error,
          },
    });
  });
}