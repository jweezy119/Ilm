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
import { getSavantDailyUsage, getSavantDailyByScope, getSavantRecentEvents } from '../services/savant-ledger';
import { getLayaStatus, getJudgeTelemetry, type LayaStatus } from '../services/typesafe-client';
import { getLayaMetrics } from '../services/laya-metrics';
import { getJudgeRoutingMetrics, type JudgeRoutingMetrics } from '../services/judge-routing';
import { getVerdictCacheStats } from '../services/verdict-cache';
import { getSearchFastPathMetrics } from '../services/search-metrics';
import { getManifestFingerprint } from '../lib/corpus-fingerprint';
import {
  getJevFeatureUsage,
  getProductUsage,
  getLayaDailyUsage,
  getUsageLedgerHealth,
} from '../services/usage-ledger';

type SavantDailyUsage = Awaited<ReturnType<typeof getSavantDailyUsage>>;
type JevBudgetSnapshot = Awaited<ReturnType<typeof getJevBudgetSnapshot>>;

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

/**
 * The disabled reason should be null whenever Laya is actually enabled. Fall
 * back to the production guard message only for a disabled status that carries
 * no specific reason, so /ops never shows a stale "disabled" banner.
 */
export function layaDisabledReason(status: LayaStatus): string | null {
  // A stale disabledReason must never suppress an enabled Laya card; /ops shows
  // the reason only when the judge is actually off.
  if (status.enabled) return null;
  if (status.disabledReason) return status.disabledReason;
  return 'Laya is disabled in production by ALLOW_LAYA guard';
}

type JevFeatureUsageRow = {
  day: string;
  feature: string;
  outcome: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMsSum: number;
};

type ProductUsageRow = {
  day: string;
  surface: string;
  category: string;
  key: string;
  count: number;
};

type SavantScopeRow = Awaited<ReturnType<typeof getSavantDailyByScope>>[number];

const JEV_FEATURES = [
  'search',
  'weigh',
  'cross_examine',
  'recommendations',
  'intent',
  'other',
] as const;
const PRODUCT_SURFACES = [
  'reading',
  'search',
  'weigh',
  'cross_examine',
  'recommendations',
  'savant',
  'journeys',
  'shares',
] as const;

type FeatureStats = {
  feature: string;
  callsToday: number;
  calls7d: number;
  costTodayUsd: number;
  cost7dUsd: number;
  tokens: number;
  savantReads: number;
  savantCostUsd: number;
  layaCalls: number;
  layaCostUsd: number;
  topTexts: Array<{ textId: string; count: number }>;
  topTraditions: Array<{ tradition: string; count: number }>;
  topScopes: Array<{ scope: string; count: number }>;
  literalVsSemantic: Record<string, number>;
  jevVsDerived: { jev: number; derived: number };
  cacheHitPct: number;
  derivedShare: number;
  jevPctOfCap: number;
};

export function featureStats(
  jevRows: JevFeatureUsageRow[],
  productRows: ProductUsageRow[],
  savantToday: SavantDailyUsage | null,
  savantByScope: SavantScopeRow[],
  layaMetrics: ReturnType<typeof getLayaMetrics>,
  todayStart: string,
  layaDaily: Awaited<ReturnType<typeof getLayaDailyUsage>>,
): FeatureStats[] {
  const byFeature = new Map<string, FeatureStats>();
  const ensure = (feature: string): FeatureStats => {
    const existing = byFeature.get(feature);
    if (existing) return existing;
    const created: FeatureStats = {
      feature,
      callsToday: 0,
      calls7d: 0,
      costTodayUsd: 0,
      cost7dUsd: 0,
      tokens: 0,
      savantReads: 0,
      savantCostUsd: 0,
      layaCalls: 0,
      layaCostUsd: 0,
      topTexts: [],
      topTraditions: [],
      topScopes: [],
      literalVsSemantic: {},
      jevVsDerived: { jev: 0, derived: 0 },
      cacheHitPct: 0,
      derivedShare: 0,
      jevPctOfCap: 0,
    };
    byFeature.set(feature, created);
    return created;
  };

  for (const row of jevRows) {
    const feature = JEV_FEATURES.includes(row.feature as (typeof JEV_FEATURES)[number]) ? row.feature : 'other';
    const stats = ensure(feature);
    stats.callsToday += row.day === todayStart ? row.calls : 0;
    stats.calls7d += row.calls;
    stats.costTodayUsd += row.day === todayStart ? row.costCents / 100 : 0;
    stats.cost7dUsd += row.costCents / 100;
    stats.tokens += row.inputTokens + row.outputTokens;
    if (row.outcome === 'derived_fallback') stats.jevVsDerived.derived += row.day === todayStart ? row.calls : 0;
    else if (row.outcome === 'laya') stats.layaCalls += row.day === todayStart ? row.calls : 0;
    else stats.jevVsDerived.jev += row.day === todayStart ? row.calls : 0;
  }
  for (const feature of PRODUCT_SURFACES) ensure(feature);
  for (const row of productRows) {
    const stats = ensure(row.surface);
    stats.callsToday += row.day === todayStart ? row.count : 0;
    stats.calls7d += row.count;
    if (row.category === 'text') stats.topTexts.push({ textId: row.key, count: row.count });
    else if (row.category === 'tradition') stats.topTraditions.push({ tradition: row.key, count: row.count });
    else if (row.category === 'scope') stats.topScopes.push({ scope: row.key, count: row.count });
    if (row.category === 'literalVsSemantic') stats.literalVsSemantic[row.key] = (stats.literalVsSemantic[row.key] ?? 0) + row.count;
  }
  for (const row of savantByScope) {
    const stats = ensure('savant');
    stats.topScopes.push({ scope: row.scope, count: row.savantCalls + row.derivedCalls });
  }
  if (savantToday) {
    const stats = ensure('savant');
    stats.callsToday += savantToday.calls;
    stats.calls7d += savantToday.calls;
    stats.savantReads += savantToday.calls;
    stats.savantCostUsd += savantToday.costUsd;
    stats.cacheHitPct =
      savantToday.inputTokens > 0
        ? ((savantToday.cachedInputTokens ?? 0) / savantToday.inputTokens) * 100
        : 0;
  }
  const layaStats = ensure('laya');
  if (layaDaily) {
    layaStats.callsToday = layaDaily.calls;
    layaStats.calls7d = layaDaily.calls;
    layaStats.costTodayUsd = layaDaily.costUsd;
    layaStats.cost7dUsd = layaDaily.costUsd;
    layaStats.layaCalls = layaDaily.calls;
    layaStats.layaCostUsd = layaDaily.costUsd;
  } else {
    layaStats.callsToday +=
      layaMetrics.callsByOutcome.success +
      layaMetrics.callsByOutcome.error +
      layaMetrics.callsByOutcome.cache_hit;
    layaStats.calls7d += layaStats.callsToday;
    layaStats.layaCalls = layaStats.callsToday;
    layaStats.layaCostUsd = layaMetrics.costUsd;
  }

  const rows = [...byFeature.values()];
  for (const stats of rows) {
    if (stats.callsToday + stats.calls7d === 0) continue;
    const derived = stats.jevVsDerived.derived;
    const jev = stats.jevVsDerived.jev;
    if (jev + derived > 0) stats.derivedShare = (derived / (jev + derived)) * 100;
    stats.topTexts = stats.topTexts.sort((a, b) => b.count - a.count).slice(0, 5);
    stats.topTraditions = stats.topTraditions.sort((a, b) => b.count - a.count).slice(0, 5);
    stats.topScopes = stats.topScopes.sort((a, b) => b.count - a.count).slice(0, 5);
  }
  return rows;
}

export function buildCostRows(
  jevRows: JevFeatureUsageRow[],
  savantToday: SavantDailyUsage | null,
  layaMetrics: ReturnType<typeof getLayaMetrics>,
  budget: JevBudgetSnapshot | null,
  todayStart: string,
  layaDaily: Awaited<ReturnType<typeof getLayaDailyUsage>>,
): FeatureStats[] {
  const features = new Map<string, FeatureStats>();
  const ensure = (feature: string) => {
    const existing = features.get(feature);
    if (existing) return existing;
    const created: FeatureStats = {
      feature,
      callsToday: 0,
      calls7d: 0,
      costTodayUsd: 0,
      cost7dUsd: 0,
      tokens: 0,
      savantReads: 0,
      savantCostUsd: 0,
      layaCalls: 0,
      layaCostUsd: 0,
      topTexts: [],
      topTraditions: [],
      topScopes: [],
      literalVsSemantic: {},
      jevVsDerived: { jev: 0, derived: 0 },
      cacheHitPct: 0,
      jevPctOfCap: 0,
      derivedShare: 0,
    };
    features.set(feature, created);
    return created;
  };
  for (const row of jevRows) {
    const feature = JEV_FEATURES.includes(row.feature as (typeof JEV_FEATURES)[number]) ? row.feature : 'other';
    const stats = ensure(feature);
    stats.callsToday += row.day === todayStart ? row.calls : 0;
    stats.calls7d += row.calls;
    stats.costTodayUsd += row.day === todayStart ? row.costCents / 100 : 0;
    stats.cost7dUsd += row.costCents / 100;
    stats.tokens += row.inputTokens + row.outputTokens;
    if (row.outcome === 'derived_fallback') stats.derivedShare += row.calls;
    else if (row.outcome === 'laya') stats.layaCalls += row.calls;
  }
  for (const feature of PRODUCT_SURFACES) ensure(feature);
  if (savantToday) {
    const stats = ensure('savant');
    stats.savantReads = savantToday.calls;
    stats.savantCostUsd = savantToday.costUsd;
  }
  const layaStats = ensure('laya');
  layaStats.layaCalls =
    layaMetrics.callsByOutcome.success + layaMetrics.callsByOutcome.error + layaMetrics.callsByOutcome.cache_hit;
  layaStats.layaCostUsd = layaMetrics.costUsd;
  if (layaDaily) {
    layaStats.callsToday = layaDaily.calls;
    layaStats.calls7d = layaDaily.calls;
    layaStats.costTodayUsd = layaDaily.costUsd;
    layaStats.cost7dUsd = layaDaily.costUsd;
    layaStats.layaCalls = layaDaily.calls;
    layaStats.layaCostUsd = layaDaily.costUsd;
  }
  for (const stats of features.values()) {
    stats.calls7d = Math.max(stats.calls7d, stats.callsToday);
    stats.cost7dUsd = Math.max(stats.cost7dUsd, stats.costTodayUsd);
    stats.jevPctOfCap = budget?.limitUsd ? (Number(stats.costTodayUsd) / budget.limitUsd) * 100 : 0;
    const derivedCalls = Number(stats.derivedShare);
    stats.derivedShare = derivedCalls > 0 ? (derivedCalls / Math.max(Number(stats.callsToday), 1)) * 100 : 0;
  }
  return [...features.values()].sort((a, b) => Number(b.costTodayUsd) - Number(a.costTodayUsd));
}

export async function registerOpsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/ops', async (_request, reply) => {
    const denied = requireAdmin(_request, reply);
    if (denied) return denied;

    const day = new Date().toISOString().slice(0, 10);
    const snapshot = await safe('observability', () => getObservabilitySnapshot());
    const jev = await safe('jev-metrics', () => getJevMetrics());
    const jevEvents = await safe('jev-events', () => getJevEvents(20));
    const budget = await safe('jev-budget', () => getJevBudgetSnapshot({ forceFresh: true }));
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
    const savantByScopeRows = await safe('savant-by-scope', () => getSavantDailyByScope(day));
    const jevFeatureRows = await safe('jev-feature-usage', () => getJevFeatureUsage(7));
    const productUsageRows = await safe('product-usage', () => getProductUsage(7));
    const layaDaily = await safe('laya-daily', () => getLayaDailyUsage(day));
    const savantHealth = await safe('savant-health', () => getSavantClient().health());
    const savantOutcomes = await safe('savant-outcomes', () => getSavantOutcomeMetrics());
    const savantEvents = await safe('savant-events', () => getSavantRecentEvents(20));
    const layaStatus = await safe('laya-status', () => getLayaStatus());
    const layaMetrics = await safe('laya-metrics', () => getLayaMetrics());
    const judgeRouting: Safe<JudgeRoutingMetrics> = await safe('judge-routing', () => getJudgeRoutingMetrics());
    const judgeTelemetry = getJudgeTelemetry();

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
            prefixCacheHits: savantToday.prefixCacheHits ?? savantToday.cachedCalls,
            prefixCacheReads: savantToday.prefixCacheReads ?? savantToday.calls,
            prefixCacheWarning: Boolean(
              savantToday.calls > 0 &&
                (savantToday.inputTokens ?? 0) > 0 &&
                (savantToday.cachedInputTokens ?? 0) === 0
            ),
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
      byScope: savantByScopeRows.ok ? savantByScopeRows.value : savantByScope,
      available: savantDaily.ok || savantHealth.ok,
      error: savantDaily.ok || savantHealth.ok ? null : (savantDaily.error ?? savantHealth.error),
    };

    const layaMetricsValue = layaMetrics.ok ? layaMetrics.value : null;
    const layaToday = layaDaily.ok ? layaDaily.value : null;
    const emptyLayaMetrics: ReturnType<typeof getLayaMetrics> = {
      enabled: 0,
      circuit: 'closed',
      consecutiveFailures: 0,
      callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
      costUsd: 0,
      latencyMsSum: 0,
      latencyP50Ms: 0,
      latencyP95Ms: 0,
      latencySamples: 0,
    };
    const featureRows = featureStats(
      jevFeatureRows.ok ? jevFeatureRows.value : [],
      productUsageRows.ok ? productUsageRows.value : [],
      savantToday,
      savantByScopeRows.ok ? savantByScopeRows.value : [],
      layaMetricsValue ?? emptyLayaMetrics,
      day,
      layaToday,
    );
    const costByFeature = buildCostRows(
      jevFeatureRows.ok ? jevFeatureRows.value : [],
      savantToday,
      layaMetricsValue ?? emptyLayaMetrics,
      budgetValue,
      day,
      layaToday,
    );
    const usageByFeature = featureRows.map((stats) => ({
      feature: stats.feature,
      countsToday: stats.callsToday,
      counts7d: stats.calls7d,
      costTodayUsd: stats.costTodayUsd,
      cost7dUsd: stats.cost7dUsd,
      tokens: stats.tokens,
      savantReads: stats.savantReads,
      savantCostUsd: stats.savantCostUsd,
      layaCalls: stats.layaCalls,
      layaCostUsd: stats.layaCostUsd,
      topTexts: stats.topTexts,
      topTraditions: stats.topTraditions,
      topScopes: stats.topScopes,
      literalVsSemantic: stats.literalVsSemantic,
      jevVsDerived: stats.jevVsDerived,
      cacheHitPct: stats.cacheHitPct,
      derivedShare: stats.derivedShare,
      jevPctOfCap: stats.jevPctOfCap,
    }));
    const savantPrefixCacheHitPct =
      savantToday?.inputTokens && savantToday.inputTokens > 0
        ? ((savantToday.cachedInputTokens ?? 0) / savantToday.inputTokens) * 100
        : 0;
    const savantCostPerReadUsd = savantToday?.calls ? savantToday.costUsd / savantToday.calls : 0;
    const savantAvgLatencyMs = savantToday?.calls ? savantToday.latencyMsSum / savantToday.calls : 0;
    const savantCapUsdForEfficiency = savantHealthValue?.budget.limitUsd ?? null;
    const efficiency = {
      jevSpendUsd: budgetValue?.spentUsd ?? 0,
      jevCapUsd: budgetValue?.limitUsd ?? null,
      jevPctOfCap: budgetValue?.limitUsd ? ((budgetValue.spentUsd / budgetValue.limitUsd) * 100) : 0,
      savantSpendUsd: savantToday?.costUsd ?? savantHealthValue?.budget.spentUsd ?? 0,
      savantCapUsd: savantCapUsdForEfficiency,
      savantPctOfCap:
        savantCapUsdForEfficiency && savantCapUsdForEfficiency > 0
          ? ((savantToday?.costUsd ?? savantHealthValue?.budget.spentUsd ?? 0) / savantCapUsdForEfficiency) * 100
          : 0,
      combinedSpendUsd: (budgetValue?.spentUsd ?? 0) + (savantToday?.costUsd ?? savantHealthValue?.budget.spentUsd ?? 0),
      savantPrefixCacheHitPct,
      savantCostPerReadUsd,
      savantAvgLatencyMs,
      jevDerivedShare:
        budgetValue && budgetValue.spentUsd > 0
          ? (featureRows.reduce((sum, row) => sum + row.jevVsDerived.derived, 0) /
              Math.max(1, featureRows.reduce((sum, row) => sum + row.jevVsDerived.jev + row.jevVsDerived.derived, 0))) *
            100
          : 0,
      busy429ByRoute: snapshot.ok ? (snapshot.value.rateLimits?.byRoute ?? []) : [],
      projectedDailySpendUsd: (budgetValue?.spentUsd ?? 0) + (savantToday?.costUsd ?? savantHealthValue?.budget.spentUsd ?? 0),
      apiRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      apiHeapUsedMb: Math.round(process.memoryUsage().heapUsed / (1024 * 1024)),
      memoryLimitMb: process.env.MEMORY_LIMIT_MB ? Number(process.env.MEMORY_LIMIT_MB) : null,
    };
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
          disabledReason: layaDisabledReason(layaStatus.value),
          guardFlags: layaStatus.value.guardFlags,
          sidecarConfigured: layaStatus.value.sidecarConfigured,
          costPerCallConfigured: layaStatus.value.costPerCallConfigured,
          callsByOutcome: layaMetricsValue?.callsByOutcome ?? {
            success: 0,
            error: 0,
            cache_hit: 0,
          },
          costUsd: layaMetricsValue?.costUsd ?? 0,
          calls: layaStatus.value.calls,
          success: layaStatus.value.success,
          errors: layaStatus.value.errors,
          cacheHits: layaStatus.value.cacheHits,
          latencyMsSum: layaStatus.value.latencyMsSum,
          latencyP50Ms: layaMetricsValue?.latencyP50Ms,
          latencyP95Ms: layaMetricsValue?.latencyP95Ms,
          latencySamples: layaMetricsValue?.latencySamples,
          daily: layaToday
            ? {
                day: layaToday.day,
                calls: layaToday.calls,
                success: layaToday.success,
                error: layaToday.error,
                cacheHit: layaToday.cacheHit,
                costUsd: layaToday.costUsd,
                latencyMsSum: layaToday.latencyMs,
              }
            : null,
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
          disabledReason: 'Laya is disabled in production by ALLOW_LAYA guard',
          guardFlags: {},
          sidecarConfigured: false,
          costPerCallConfigured: false,
          calls: 0,
          success: 0,
          errors: 0,
          cacheHits: 0,
          latencyMsSum: 0,
          callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
          costUsd: 0,
          available: false,
          error: layaStatus.error,
        };

    const usageLedger = getUsageLedgerHealth();

    const events = [
      ...(jevEvents.ok
        ? jevEvents.value.map((event) => ({
            at: event.at,
            provider: 'jev' as const,
            kind: event.kind,
            detail: null,
          }))
        : []),
      ...(usageLedger.lastError
        ? [{
            at: usageLedger.lastError.at,
            provider: 'jev' as const,
            kind: 'usage_ledger_error' as const,
            detail: `${usageLedger.lastError.code}: ${usageLedger.lastError.message}`,
          }]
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
            // Per-route refusals separate a route sub-cap from the global cap.
            routes: budgetValue.routes,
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
      costByFeature,
      usageByFeature,
      usageLedger,
      efficiency,
      laya: layaPayload,
      judgeRouting: judgeRouting.ok ? judgeRouting.value : null,
      judgeTelemetry,
      // Counts/timings only — no queries, no identifiers (see search-metrics.ts).
      searchFastPath: { ...getSearchFastPathMetrics(), manifestFingerprint: getManifestFingerprint() },
      verdictCache: getVerdictCacheStats(),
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
