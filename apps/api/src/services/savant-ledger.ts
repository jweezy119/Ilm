/**
 * Durable Savant deep-read ledger.
 *
 * The monthly allowance (savant_usage) answers "how many reads may this caller
 * still make"; this ledger answers "what did those reads cost and touch". One
 * event is written per deep-read attempt, including derived fallbacks and cache
 * hits, and a shared UTC-day roll-up is updated in the same transaction so every
 * API instance sees the same totals.
 *
 * Writes are best-effort from the caller: a ledger outage must not fail a deep
 * read that has already succeeded, but the row is still the source of truth for
 * the ops spend figure.
 */

import { Prisma } from '@prisma/client';
import { prisma } from './passage';

export interface SavantUsageEventInput {
  scope: string;
  source: 'savant' | 'derived';
  cached: boolean;
  fallbackReason?: string | null;
  estimatedCostUsd: number;
  passagesRead: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  latencyMs: number;
  findingsCount: number;
}

export interface SavantDailyUsageRow {
  day: string;
  provider: string;
  calls: number;
  savantCalls: number;
  derivedCalls: number;
  cachedCalls: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  passagesRead: number;
  findingsCount: number;
  costUsd: number;
  latencyMsSum: number;
  prefixCacheHits?: number;
  prefixCacheReads?: number;
}

export type SavantRecentOutcome = 'success' | 'derived' | 'budget' | 'rate_limit' | 'error';

export interface SavantRecentEvent {
  at: string;
  scope: string;
  outcome: SavantRecentOutcome;
  detail: string | null;
}

function dayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function boundedInt(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function boundedCost(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export async function recordSavantUsageEvent(event: SavantUsageEventInput): Promise<void> {
  const day = dayKey();
  const cost = boundedCost(event.estimatedCostUsd);
  const source = event.source;
  const cached = Boolean(event.cached);

  await prisma.$transaction([
    prisma.savantUsageEvent.create({
      data: {
        day,
        provider: 'savant',
        scope: event.scope,
        source,
        cached,
        fallbackReason: event.fallbackReason ?? null,
        estimatedCostUsd: new Prisma.Decimal(cost.toFixed(8)),
        passagesRead: boundedInt(event.passagesRead),
        inputTokens: boundedInt(event.inputTokens),
        cachedInputTokens: boundedInt(event.cachedInputTokens),
        outputTokens: boundedInt(event.outputTokens),
        latencyMs: boundedInt(event.latencyMs),
        findingsCount: boundedInt(event.findingsCount),
      },
    }),
    prisma.savantDailyUsage.upsert({
      where: { day },
      create: {
        day,
        provider: 'savant',
        calls: 1,
        savantCalls: source === 'savant' ? 1 : 0,
        derivedCalls: source === 'derived' ? 1 : 0,
        cachedCalls: cached ? 1 : 0,
        inputTokens: boundedInt(event.inputTokens),
        cachedInputTokens: boundedInt(event.cachedInputTokens),
        outputTokens: boundedInt(event.outputTokens),
        passagesRead: boundedInt(event.passagesRead),
        findingsCount: boundedInt(event.findingsCount),
        costUsd: new Prisma.Decimal(cost.toFixed(8)),
        latencyMsSum: BigInt(boundedInt(event.latencyMs)),
      },
      update: {
        calls: { increment: 1 },
        savantCalls: { increment: source === 'savant' ? 1 : 0 },
        derivedCalls: { increment: source === 'derived' ? 1 : 0 },
        cachedCalls: { increment: cached ? 1 : 0 },
        inputTokens: { increment: boundedInt(event.inputTokens) },
        cachedInputTokens: { increment: boundedInt(event.cachedInputTokens) },
        outputTokens: { increment: boundedInt(event.outputTokens) },
        passagesRead: { increment: boundedInt(event.passagesRead) },
        findingsCount: { increment: boundedInt(event.findingsCount) },
        costUsd: { increment: new Prisma.Decimal(cost.toFixed(8)) },
        latencyMsSum: { increment: BigInt(boundedInt(event.latencyMs)) },
      },
    }),
    prisma.savantDailyByScope.upsert({
      where: { day_scope: { day, scope: event.scope } },
      create: {
        day,
        scope: event.scope,
        savantCalls: source === 'savant' ? 1 : 0,
        derivedCalls: source === 'derived' ? 1 : 0,
        cachedCalls: cached ? 1 : 0,
        inputTokens: boundedInt(event.inputTokens),
        cachedInputTokens: boundedInt(event.cachedInputTokens),
        outputTokens: boundedInt(event.outputTokens),
        passagesRead: boundedInt(event.passagesRead),
        findingsCount: boundedInt(event.findingsCount),
        costUsd: new Prisma.Decimal(cost.toFixed(8)),
        latencyMsSum: BigInt(boundedInt(event.latencyMs)),
      },
      update: {
        savantCalls: { increment: source === 'savant' ? 1 : 0 },
        derivedCalls: { increment: source === 'derived' ? 1 : 0 },
        cachedCalls: { increment: cached ? 1 : 0 },
        inputTokens: { increment: boundedInt(event.inputTokens) },
        cachedInputTokens: { increment: boundedInt(event.cachedInputTokens) },
        outputTokens: { increment: boundedInt(event.outputTokens) },
        passagesRead: { increment: boundedInt(event.passagesRead) },
        findingsCount: { increment: boundedInt(event.findingsCount) },
        costUsd: { increment: new Prisma.Decimal(cost.toFixed(8)) },
        latencyMsSum: { increment: BigInt(boundedInt(event.latencyMs)) },
      },
    }),
  ]);
}

export async function getSavantDailyUsage(day = dayKey()): Promise<SavantDailyUsageRow | null> {
  // Prefix-cache visibility is derived from the existing per-read cached_calls /
  // input_tokens / cached_input_tokens columns; no extra Savant columns are needed.
  const rows = await prisma.$queryRaw<
    Array<{
      day: string;
      provider: string;
      calls: number;
      savant_calls: number;
      derived_calls: number;
      cached_calls: number;
      input_tokens: number;
      cached_input_tokens: number;
      output_tokens: number;
      passages_read: number;
      findings_count: number;
      cost_usd: string | number;
      latency_ms_sum: number;
    }>
  >`
    SELECT day, provider, calls, savant_calls, derived_calls, cached_calls,
           input_tokens, cached_input_tokens, output_tokens, passages_read,
           findings_count, cost_usd, latency_ms_sum
    FROM savant_daily_usage
    WHERE day = ${day}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    day: row.day,
    provider: row.provider,
    calls: Number(row.calls),
    savantCalls: Number(row.savant_calls),
    derivedCalls: Number(row.derived_calls),
    cachedCalls: Number(row.cached_calls),
    inputTokens: Number(row.input_tokens),
    cachedInputTokens: Number(row.cached_input_tokens),
    outputTokens: Number(row.output_tokens),
    passagesRead: Number(row.passages_read),
    findingsCount: Number(row.findings_count),
    costUsd: Number(row.cost_usd),
    latencyMsSum: Number(row.latency_ms_sum),
    prefixCacheHits: Number(row.cached_calls),
    prefixCacheReads: Number(row.calls),
  };
}

export async function getSavantDailyByScope(day = dayKey()): Promise<
    Array<{
      scope: string;
      savantCalls: number;
      derivedCalls: number;
      cachedCalls: number;
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      passagesRead: number;
      findingsCount: number;
      costUsd: number;
      latencyMsSum: number;
    }>
  > {
    const rows = await prisma.$queryRaw<
      Array<{
        scope: string;
        savant_calls: number;
        derived_calls: number;
        cached_calls: number;
        input_tokens: number;
        cached_input_tokens: number;
        output_tokens: number;
        passages_read: number;
        findings_count: number;
        cost_usd: string | number;
        latency_ms_sum: number;
      }>
    >`
      SELECT scope, savant_calls, derived_calls, cached_calls, input_tokens,
             cached_input_tokens, output_tokens, passages_read, findings_count,
             cost_usd, latency_ms_sum
      FROM savant_daily_by_scope
      WHERE day = ${day}
      ORDER BY scope ASC
    `;
    return rows.map((row) => ({
      scope: row.scope,
      savantCalls: Number(row.savant_calls),
      derivedCalls: Number(row.derived_calls),
      cachedCalls: Number(row.cached_calls),
      inputTokens: Number(row.input_tokens),
      cachedInputTokens: Number(row.cached_input_tokens),
      outputTokens: Number(row.output_tokens),
      passagesRead: Number(row.passages_read),
      findingsCount: Number(row.findings_count),
      costUsd: Number(row.cost_usd),
      latencyMsSum: Number(row.latency_ms_sum),
    }));
  }

export async function getSavantRecentEvents(limit = 20): Promise<SavantRecentEvent[]> {
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.round(limit))) : 20;
  const rows = await prisma.$queryRaw<
    Array<{
      scope: string;
      source: string;
      cached: boolean;
      fallback_reason: string | null;
      estimated_cost_usd: string | number;
      created_at: Date | string;
    }>
  >`
    SELECT scope, source, cached, fallback_reason, estimated_cost_usd, created_at
    FROM savant_usage_events
    WHERE provider = 'savant'
    ORDER BY created_at DESC, id DESC
    LIMIT ${safeLimit}
  `;

  return rows.map((row) => {
    const fallbackReason = row.fallback_reason ?? null;
    const outcome: SavantRecentOutcome =
      row.source === 'derived'
        ? 'derived'
        : fallbackReason === 'quota_write_failed'
          ? 'budget'
          : fallbackReason === 'rate_limit'
            ? 'rate_limit'
            : 'success';
    const detail = fallbackReason ? `Savant ${fallbackReason.replace(/_/g, ' ')}` : row.cached ? 'Cache hit' : null;

    return {
      at: new Date(row.created_at).toISOString(),
      scope: row.scope,
      outcome,
      detail,
    };
  });
}
