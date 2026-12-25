/**
 * Privacy-safe daily counters for Jev feature spend and product usage.
 *
 * These tables are aggregates only: feature, outcome, text/tradition/scope
 * keys, token counts, costs, and latencies. They never contain raw queries,
 * claims, user IDs, IPs, cookies, or key material. Writes are best-effort; a
 * database outage must not fail a reader request.
 */

import { randomUUID } from 'node:crypto';
import { prisma } from './passage';
import { centsForTokens } from './jev-ledger';

export type JevFeature =
  | 'search'
  | 'weigh'
  | 'cross_examine'
  | 'recommendations'
  | 'intent'
  | 'other';

export type JevOutcome = 'success' | 'laya' | 'derived_fallback' | 'budget' | 'busy' | 'provider_error';

export type UsageSurface =
  | 'reading'
  | 'search'
  | 'weigh'
  | 'cross_examine'
  | 'recommendations'
  | 'savant'
  | 'journeys'
  | 'shares';

export type UsageCategory =
  | 'total'
  | 'text'
  | 'tradition'
  | 'scope'
  | 'suggest'
  | 'literalVsSemantic'
  | 'jevVsDerived'
  | 'claimStructure'
  | 'cacheHit'
  | 'intent'
  | 'created'
  | 'active'
  | 'stops'
  | 'checks'
  | 'notesSaved'
  | 'shareType'
  | 'source'
  | 'prefix_cache';

export interface JevFeatureUsageInput {
  day?: string;
  feature: JevFeature;
  outcome: JevOutcome;
  inputTokens?: number;
  outputTokens?: number;
  costCents?: number;
  latencyMs?: number;
}

export interface ProductUsageInput {
  day?: string;
  surface: UsageSurface;
  category: UsageCategory;
  key: string;
  count?: number;
}

export interface LayaDailyInput {
  day?: string;
  mode: 'sidecar' | 'in-process' | 'disabled';
  calls: number;
  success: number;
  error: number;
  cacheHit: number;
  costUsd: number;
  latencyMs: number;
}

const BACKEND = (
  process.env.JEV_FEATURE_LEDGER_BACKEND ??
  process.env.JEV_LEDGER_BACKEND ??
  (process.env.DATABASE_URL ? 'postgres' : 'memory')
).toLowerCase();

const isMemory = BACKEND === 'memory';

interface FeatureRow {
  day: string;
  feature: JevFeature;
  outcome: JevOutcome;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMsSum: number;
}

interface ProductRow {
  day: string;
  surface: UsageSurface;
  category: UsageCategory;
  key: string;
  count: number;
}

const featureRows = new Map<string, FeatureRow>();
const productRows = new Map<string, ProductRow>();
const layaRows = new Map<string, LayaDailyInput>();

interface UsageLedgerError {
  at: string;
  code: string;
  message: string;
  feature: string;
  outcome: string;
  inputTokens: number;
  outputTokens: number;
  costCents: number;
  latencyMsSum: number;
  requestedInputTokens: number;
  requestedOutputTokens: number;
  requestedCostCents: number;
  requestedLatencyMsSum: number;
}

let usageLedgerFailures = 0;
let lastUsageLedgerError: UsageLedgerError | null = null;

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUsageLedgerHealth(): {
  failures: number;
  lastError: UsageLedgerError | null;
} {
  return { failures: usageLedgerFailures, lastError: lastUsageLedgerError };
}

export function resetUsageLedgerForTests(): void {
  featureRows.clear();
  productRows.clear();
  layaRows.clear();
  usageLedgerFailures = 0;
  lastUsageLedgerError = null;
}

export function getFeatureLedgerForTests(): FeatureRow[] {
  return [...featureRows.values()];
}

const MAX_INT32 = 2_147_483_647;

function boundedInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_INT32, Math.max(0, Math.round(value)));
}

function boundedCostCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_INT32, Math.max(0, Math.round(value)));
}

function boundedCostUsd(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function requestedValue(value: number | undefined): number {
  return Number.isFinite(value) ? (value as number) : 0;
}

function featureKey(row: FeatureRow): string {
  return `${row.day}\u0000${row.feature}\u0000${row.outcome}`;
}

function productKey(row: ProductRow): string {
  return `${row.day}\u0000${row.surface}\u0000${row.category}\u0000${row.key}`;
}

export async function recordJevFeatureUsage(input: JevFeatureUsageInput): Promise<void> {
  const day = input.day ?? dayKey();
  const row: FeatureRow = {
    day,
    feature: input.feature,
    outcome: input.outcome,
    calls: 1,
    inputTokens: boundedInt(input.inputTokens ?? 0),
    outputTokens: boundedInt(input.outputTokens ?? 0),
    costCents: boundedCostCents(input.costCents ?? centsForTokens(input.inputTokens ?? 0)),
    latencyMsSum: boundedInt(input.latencyMs ?? 0),
  };

  if (isMemory) {
    const key = featureKey(row);
    const existing = featureRows.get(key);
    if (existing) {
      existing.calls += row.calls;
      existing.inputTokens += row.inputTokens;
      existing.outputTokens += row.outputTokens;
      existing.costCents += row.costCents;
      existing.latencyMsSum += row.latencyMsSum;
    } else {
      featureRows.set(key, { ...row });
    }
    return;
  }

  try {
    await prisma.$executeRaw`
      INSERT INTO jev_daily_feature_usage
        (id, day, feature, outcome, calls, input_tokens, output_tokens, cost_cents, latency_ms_sum, updated_at)
      VALUES (
        ${randomUUID()}, ${day}, ${row.feature}, ${row.outcome}, 1,
        ${row.inputTokens}, ${row.outputTokens}, ${row.costCents}, ${row.latencyMsSum}, now()
      )
      ON CONFLICT (day, feature, outcome) DO UPDATE SET
        calls = jev_daily_feature_usage.calls + 1,
        input_tokens = (LEAST(2147483647::bigint, jev_daily_feature_usage.input_tokens::bigint + EXCLUDED.input_tokens))::integer,
        output_tokens = (LEAST(2147483647::bigint, jev_daily_feature_usage.output_tokens::bigint + EXCLUDED.output_tokens))::integer,
        cost_cents = (LEAST(2147483647::bigint, jev_daily_feature_usage.cost_cents::bigint + EXCLUDED.cost_cents))::integer,
        latency_ms_sum = (LEAST(2147483647::bigint, jev_daily_feature_usage.latency_ms_sum::bigint + EXCLUDED.latency_ms_sum))::integer,
        updated_at = now()
    `;
  } catch (error) {
    const prismaMeta = (error as { meta?: { code?: string; message?: string } }).meta;
    const code = prismaMeta?.code ?? (error as { code?: string }).code ?? 'P2010';
    const message = prismaMeta?.message ?? (error as Error).message ?? String(error);
    usageLedgerFailures += 1;
    const requested = {
      inputTokens: requestedValue(input.inputTokens),
      outputTokens: requestedValue(input.outputTokens),
      costCents: requestedValue(input.costCents),
      latencyMs: requestedValue(input.latencyMs),
    };
    lastUsageLedgerError = {
      at: new Date().toISOString(),
      code,
      message,
      feature: row.feature,
      outcome: row.outcome,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      costCents: row.costCents,
      latencyMsSum: row.latencyMsSum,
      requestedInputTokens: requested.inputTokens,
      requestedOutputTokens: requested.outputTokens,
      requestedCostCents: requested.costCents,
      requestedLatencyMsSum: requested.latencyMs,
    };
    console.error('[usage] could not persist Jev feature usage', lastUsageLedgerError, {
      requested,
      meta: prismaMeta ?? null,
    });
  }
}

export async function recordProductUsage(input: ProductUsageInput): Promise<void> {
  const day = input.day ?? dayKey();
  const row: ProductRow = {
    day,
    surface: input.surface,
    category: input.category,
    key: input.key,
    count: Math.max(1, Math.round(input.count ?? 1)),
  };

  if (isMemory) {
    const key = productKey(row);
    const existing = productRows.get(key);
    if (existing) existing.count += row.count;
    else productRows.set(key, { ...row });
    return;
  }

  try {
    await prisma.$executeRaw`
      INSERT INTO product_usage_daily (id, day, surface, category, "key", count, updated_at)
      VALUES (${randomUUID()}, ${day}, ${row.surface}, ${row.category}, ${row.key}, ${row.count}, now())
      ON CONFLICT (day, surface, category, "key") DO UPDATE SET
        count = product_usage_daily.count + EXCLUDED.count,
        updated_at = now()
    `;
  } catch (error) {
    console.error('[usage] could not persist product usage', error);
  }
}

export async function recordLayaDaily(input: LayaDailyInput): Promise<void> {
  const day = input.day ?? dayKey();
  const row: LayaDailyInput = { ...input, day, costUsd: boundedCostUsd(input.costUsd) };

  if (isMemory) {
    layaRows.set(day, row);
    return;
  }

  try {
    await prisma.$executeRaw`
      INSERT INTO laya_daily_usage
        (day, mode, calls, success, error, cache_hit, cost_usd, latency_ms_sum, updated_at)
      VALUES (
        ${day}, ${row.mode}, ${row.calls}, ${row.success}, ${row.error},
        ${row.cacheHit}, ${row.costUsd}, ${row.latencyMs}, now()
      )
      ON CONFLICT (day) DO UPDATE SET
        calls = laya_daily_usage.calls + EXCLUDED.calls,
        success = laya_daily_usage.success + EXCLUDED.success,
        error = laya_daily_usage.error + EXCLUDED.error,
        cache_hit = laya_daily_usage.cache_hit + EXCLUDED.cache_hit,
        cost_usd = laya_daily_usage.cost_usd + EXCLUDED.cost_usd,
        latency_ms_sum = laya_daily_usage.latency_ms_sum + EXCLUDED.latency_ms_sum,
        updated_at = now()
    `;
  } catch (error) {
    console.error('[usage] could not persist Laya daily usage', error);
  }
}

export async function getJevFeatureUsage(days = 7): Promise<FeatureRow[]> {
  const safeDays = Number.isFinite(days) ? Math.max(1, Math.min(3650, Math.round(days))) : 7;
  if (isMemory) {
    return [...featureRows.values()]
      .filter((row) => row.day >= new Date(Date.now() - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10))
      .sort((a, b) => b.day.localeCompare(a.day) || b.feature.localeCompare(a.feature));
  }

  try {
    const rows = await prisma.$queryRaw<
      Array<{
        day: string;
        feature: JevFeature;
        outcome: JevOutcome;
        calls: number;
        input_tokens: number;
        output_tokens: number;
        cost_cents: number;
        latency_ms_sum: number;
      }>
    >`
      SELECT day, feature, outcome, calls, input_tokens, output_tokens, cost_cents, latency_ms_sum
      FROM jev_daily_feature_usage
      WHERE day >= ${new Date(Date.now() - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10)}
      ORDER BY day DESC, feature ASC, outcome ASC
    `;
    return rows.map((row) => ({
      day: row.day,
      feature: row.feature,
      outcome: row.outcome,
      calls: Number(row.calls),
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      costCents: Number(row.cost_cents),
      latencyMsSum: Number(row.latency_ms_sum),
    }));
  } catch (error) {
    console.error('[usage] could not read Jev feature usage', error);
    return [];
  }
}

export async function getProductUsage(days = 7): Promise<ProductRow[]> {
  const safeDays = Number.isFinite(days) ? Math.max(1, Math.min(3650, Math.round(days))) : 7;
  if (isMemory) {
    return [...productRows.values()]
      .filter((row) => row.day >= new Date(Date.now() - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10))
      .sort((a, b) => b.day.localeCompare(a.day) || b.surface.localeCompare(a.surface));
  }

  try {
    const rows = await prisma.$queryRaw<
      Array<{ day: string; surface: UsageSurface; category: UsageCategory; key: string; count: number }>
    >`
      SELECT day, surface, category, "key", count
      FROM product_usage_daily
      WHERE day >= ${new Date(Date.now() - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10)}
      ORDER BY day DESC, surface ASC, category ASC, "key" ASC
    `;
    return rows.map((row) => ({
      day: row.day,
      surface: row.surface,
      category: row.category,
      key: row.key,
      count: Number(row.count),
    }));
  } catch (error) {
    console.error('[usage] could not read product usage', error);
    return [];
  }
}

export async function getLayaDailyUsage(day = dayKey()): Promise<LayaDailyInput | null> {
  if (isMemory) return layaRows.get(day) ?? null;
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        mode: string;
        calls: number;
        success: number;
        error: number;
        cache_hit: number;
        cost_usd: string | number;
        latency_ms_sum: number;
      }>
    >`
      SELECT mode, calls, success, error, cache_hit, cost_usd, latency_ms_sum
      FROM laya_daily_usage
      WHERE day = ${day}
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      day,
      mode: row.mode as LayaDailyInput['mode'],
      calls: Number(row.calls),
      success: Number(row.success),
      error: Number(row.error),
      cacheHit: Number(row.cache_hit),
      costUsd: Number(row.cost_usd),
      latencyMs: Number(row.latency_ms_sum),
    };
  } catch (error) {
    console.error('[usage] could not read Laya daily usage', error);
    return null;
  }
}