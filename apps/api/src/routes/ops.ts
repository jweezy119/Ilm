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
import { getObservabilitySnapshot, getSavantOutcomeMetrics } from '../services/observability';
import { getJevBudgetSnapshot } from '../services/jev-ledger';
import { getJevEvents, getJevMetrics } from '../services/jev-metrics';
import { getSavantClient } from '../services/savant';
import { getSavantDailyUsage, getSavantRecentEvents } from '../services/savant-ledger';
import { getLayaStatus } from '../services/typesafe-client';
import { getLayaMetrics } from '../services/laya-metrics';

type Safe<T> = { ok: true; value: T } | { ok: false; error: string };

type SavantOpsEvent = {
  at: string;
  scope: string;
  outcome: 'success' | 'derived' | 'budget' | 'rate_limit' | 'error';
  detail: string | null;
};

async function safe<T>(label: string, run: () => T | Promise<T>): Promise<Safe<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    console.error(`[ops] ${label} unavailable`, error);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'unknown',
    };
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
    const jevEvents = await safe('jev-events', () => getJevEvents(20));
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
    const savantDaily = await safe('savant-daily', () => getSavantDailyUsage(day));
    const savantHealth = await safe('savant-health', () => getSavantClient().health());
    const savantOutcomes = await safe('savant-outcomes', () => getSavantOutcomeMetrics());
    const savantEvents = await safe('savant-events', () => getSavantRecentEvents(20));
    const layaStatus = await safe('laya-status', () => getLayaStatus());
    const layaMetrics = await safe('laya-metrics', () => getLayaMetrics());

    const ledgerRow = ledger.ok ? ledger.value : null;
    const budgetValue = budget.ok ? budget.value : null;
    const spentCents = ledgerRow?.spent_cents != null ? Number(ledgerRow.spent_cents) : 0;
    const limitCents =
      ledgerRow?.limit_cents != null
        ? Number(ledgerRow.limit_cents)
        : budgetValue?.limitUsd != null
          ? Math.round(budgetValue.limitUsd * 100)
          : 0;

    const savantHealthValue = savantHealth.ok ? savantHealth.value : null;
    const savantToday = savantDaily.ok ? savantDaily.value : null;
    const savantOutcomesValue = savantOutcomes.ok ? savantOutcomes.value : null;
    // Prefer the durable ledger for recent Savant events; fall back to the
    // in-process ring only if the SQL read fails. Jev has no event table yet,
    // so its events remain in-memory.
    const savantEventList: SavantOpsEvent[] = savantEvents.ok
      ? savantEvents.value
      : savantOutcomes.ok
        ? savantOutcomes.value.events
        : [];
    const savantByScope = snapshot.ok ? snapshot.value.savant.byScope : [];
    const savantCapUsd = savantHealthValue?.budget.limitUsd ?? null;
    const savantSpentToday = savantToday?.costUsd ?? savantHealthValue?.budget.spentUsd ?? 0;
    const savantPayload = {
      configured: savantHealthValue?.configured ?? false,
      budget: {
        capUsd: savantCapUsd,
        spentUsd: Number(savantSpentToday.toFixed(6)),
        processSpentUsd: savantHealthValue?.budget.spentUsd ?? 0,
        processLimitUsd: savantCapUsd,
        exhausted: savantCapUsd != null && savantCapUsd > 0 && savantSpentToday >= savantCapUsd,
        refused: savantHealthValue?.budget.refused ?? 0,
      },
      today: savantToday
        ? {
            day: savantToday.day,
            calls: savantToday.calls,
            savantCalls: savantToday.savantCalls,
            derivedCalls: savantToday.derivedCalls,
            cachedCalls: savantToday.cachedCalls,
            inputTokens: savantToday.inputTokens,
            cachedInputTokens: savantToday.cachedInputTokens,
            outputTokens: savantToday.outputTokens,
            passagesRead: savantToday.passagesRead,
            findingsCount: savantToday.findingsCount,
            costUsd: savantToday.costUsd,
            latencyMsSum: savantToday.latencyMsSum,
          }
        : null,
      outcomes: savantOutcomesValue?.outcomes ?? {
        success: 0,
        derived: 0,
        budget: 0,
        rate_limit: 0,
        error: 0,
      },
      events: savantEventList,
      byScope: savantByScope,
      available: savantDaily.ok || savantHealth.ok,
      error: savantDaily.ok || savantHealth.ok ? null : (savantDaily.error ?? savantHealth.error),
    };

    const layaMetricsValue = layaMetrics.ok ? layaMetrics.value : null;
    const layaPayload = layaStatus.ok
      ? {
          enabled: layaStatus.value.enabled,
          allowed: layaStatus.value.allowed,
          configured: layaStatus.value.configured,
          mode: layaStatus.value.mode,
          circuit: layaStatus.value.circuit,
          consecutiveFailures: layaStatus.value.consecutiveFailures,
          inFlight: layaStatus.value.inFlight,
          cache: layaStatus.value.cache,
          reason: layaStatus.value.reason,
          callsByOutcome: layaMetricsValue?.callsByOutcome ?? {
            success: 0,
            error: 0,
            cache_hit: 0,
          },
          costUsd: layaMetricsValue?.costUsd ?? 0,
          available: true,
          error: null,
        }
      : {
          enabled: false,
          allowed: false,
          configured: false,
          mode: 'disabled' as const,
          circuit: 'closed' as const,
          consecutiveFailures: 0,
          inFlight: 0,
          cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
          reason: 'Laya status unavailable',
          callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
          costUsd: 0,
          available: false,
          error: layaStatus.error,
        };

    const events = [
      ...(jevEvents.ok
        ? jevEvents.value.map((event) => ({
            at: event.at,
            provider: 'jev' as const,
            kind: event.kind,
            detail: null,
          }))
        : []),
      ...savantEventList.map((event) => ({
        at: event.at,
        provider: 'savant' as const,
        kind: event.outcome,
        detail: event.detail,
      })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 50);

    return ok({
      generatedAt: new Date().toISOString(),
      day,
      process: {
        rssBytes: process.memoryUsage().rss,
        heapUsedBytes: process.memoryUsage().heapUsed,
        heapTotalBytes: process.memoryUsage().heapTotal,
        externalBytes: process.memoryUsage().external,
        uptimeSeconds: Math.round(process.uptime()),
        memoryLimitMb: process.env.MEMORY_LIMIT_MB ? Number(process.env.MEMORY_LIMIT_MB) : null,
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
      savant: savantPayload,
      savantError: savantDaily.ok || savantHealth.ok ? null : (savantDaily.error ?? savantHealth.error),
      laya: layaPayload,
      layaError: layaStatus.ok ? null : layaStatus.error,
      events,
      quotas: quotas.ok
        ? {
            day,
            trackedKeys: quotas.value.tracked,
            usedTotal: quotas.value.used,
            available: true,
          }
        : {
            day,
            trackedKeys: 0,
            usedTotal: 0,
            available: false,
            error: quotas.error,
          },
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
