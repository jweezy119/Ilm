/**
 * Production observability metrics for Ilm API.
 *
 * Strictly aggregate counters, bounded latency histograms, and token/cache
 * ratios — zero PII, zero user prompts, zero IP addresses, zero secrets.
 *
 * Exposed in two formats:
 *   1. `GET /metrics` — Prometheus 0.0.4 text exposition (scraped by Fly.io's
 *      built-in Prometheus/Grafana via `[metrics]` in `apps/api/fly.toml`).
 *   2. `GET /api/admin/observability` — Admin-gated JSON snapshot with exact
 *      per-route p50/p95 latency, error rate, Savant cache-hit ratio & fallback
 *      breakdown, and rate-limit hit counts.
 */

import { appendJevMetrics } from './jev-metrics';
import { renderLayaMetrics, resetLayaMetricsForTests } from './laya-metrics';
import { getSavantConfig } from './savant';
import type {
  EndpointSnapshot,
  ObservabilitySnapshot,
  SavantFallbackCategory,
  SavantScopeSnapshot,
} from '@ilm/shared';

export type {
  EndpointSnapshot,
  ObservabilitySnapshot,
  SavantFallbackCategory,
  SavantScopeSnapshot,
};

export type StatusClass = '2xx' | '3xx' | '4xx' | '5xx' | 'other';

export interface SavantObservationInput {
  scope: string;
  source: 'savant' | 'derived';
  fallbackReason?: string | null;
  cached?: boolean;
  inputTokens?: number;
  cachedInputTokens?: number;
  estimatedCostUsd?: number;
  durationMs: number;
  passagesRead?: number;
  findingsCount?: number;
}

export interface SavantObservationSummary {
  scope: string;
  source: 'savant' | 'derived';
  fallbackReason: SavantFallbackCategory;
  cached: boolean;
  inputTokens: number;
  cachedInputTokens: number;
  cacheHitRatio: number;
  costUsd: number;
  durationMs: number;
}

export type SavantOutcome = 'success' | 'derived' | 'budget' | 'rate_limit' | 'error';

export interface SavantOutcomeEvent {
  at: string;
  scope: string;
  outcome: SavantOutcome;
  detail: string | null;
}

interface SavantOutcomeState {
  outcomes: Record<SavantOutcome, number>;
  events: SavantOutcomeEvent[];
}

const emptySavantOutcomes = (): Record<SavantOutcome, number> => ({
  success: 0,
  derived: 0,
  budget: 0,
  rate_limit: 0,
  error: 0,
});

const savantOutcomes: SavantOutcomeState = {
  outcomes: emptySavantOutcomes(),
  events: [],
};

const MAX_SAVANT_EVENTS = 50;

let savantTotalInputTokens = 0;
let savantTotalCachedTokens = 0;
let savantTotalPassagesRead = 0;
let savantSpendTodayUsd = 0;
let savantSpendDay = new Date().toISOString().slice(0, 10);

const HTTP_DURATION_BUCKETS_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;
const SAVANT_DURATION_BUCKETS_MS = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000] as const;
const RING_CAPACITY = 512;
const MAX_TRACKED_ROUTES = 128;

interface HistogramState {
  buckets: number[]; // length === boundaries.length (cumulative computed at render)
  count: number;
  sum: number;
}

interface RouteMetricState {
  calls: number;
  errors: number;
  byStatus: Record<StatusClass, number>;
  histogram: HistogramState;
  samples: number[];
  sampleIdx: number;
}

interface SavantScopeState {
  calls: number;
  savantCalls: number;
  derivedCalls: number;
  cachedResponses: number;
  inputTokens: number;
  cachedInputTokens: number;
  lastCacheHitRatio: number;
  totalCostUsd: number;
  fallbacks: Record<SavantFallbackCategory, number>;
  histogram: HistogramState;
  samples: number[];
  sampleIdx: number;
}

function emptyFallbacks(): Record<SavantFallbackCategory, number> {
  return {
    none: 0,
    rate_limit: 0,
    budget: 0,
    timeout: 0,
    circuit_open: 0,
    unavailable: 0,
    error: 0,
  };
}

function createHistogram(bucketCount: number): HistogramState {
  return {
    buckets: new Array<number>(bucketCount).fill(0),
    count: 0,
    sum: 0,
  };
}

function observeHistogram(
  hist: HistogramState,
  boundaries: readonly number[],
  valueMs: number
): void {
  const safe = Number.isFinite(valueMs) && valueMs >= 0 ? valueMs : 0;
  hist.count += 1;
  hist.sum += safe;
  for (let i = 0; i < boundaries.length; i += 1) {
    if (safe <= boundaries[i]) {
      hist.buckets[i] += 1;
    }
  }
}

function pushSample(samples: number[], idx: number, valueMs: number): number {
  const safe = Number.isFinite(valueMs) && valueMs >= 0 ? valueMs : 0;
  if (samples.length < RING_CAPACITY) {
    samples.push(safe);
    return samples.length % RING_CAPACITY;
  }
  samples[idx] = safe;
  return (idx + 1) % RING_CAPACITY;
}

export function computePercentile(samples: readonly number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[rank] * 100) / 100;
}

/**
 * Bucket free-form fallback reasons into a bounded label set so Prometheus
 * cardinality stays fixed regardless of upstream error strings.
 */
export function normalizeFallbackReason(reason: string | null | undefined): SavantFallbackCategory {
  if (!reason) return 'none';
  const lower = reason.toLowerCase();
  if (
    lower.includes('rate') ||
    lower.includes('429') ||
    lower.includes('cooldown') ||
    lower.includes('cooling')
  ) {
    return 'rate_limit';
  }
  if (lower.includes('budget') || lower.includes('cap') || lower.includes('quota')) {
    return 'budget';
  }
  if (lower.includes('timeout') || lower.includes('abort')) {
    return 'timeout';
  }
  if (lower.includes('circuit')) {
    return 'circuit_open';
  }
  if (
    lower.includes('not configured') ||
    lower.includes('unavailable') ||
    lower.includes('missing') ||
    lower.includes('disabled')
  ) {
    return 'unavailable';
  }
  return 'error';
}

function statusClassOf(statusCode: number): StatusClass {
  if (statusCode >= 200 && statusCode < 300) return '2xx';
  if (statusCode >= 300 && statusCode < 400) return '3xx';
  if (statusCode >= 400 && statusCode < 500) return '4xx';
  if (statusCode >= 500 && statusCode < 600) return '5xx';
  return 'other';
}

function normalizeRouteLabel(route: string): string {
  const trimmed = route.trim();
  return trimmed || 'unmatched';
}

let startedAtMs = Date.now();
const routeMetrics = new Map<string, RouteMetricState>();
const rateLimitHits = new Map<string, number>();
const savantByScope = new Map<string, SavantScopeState>();

interface McpCallState {
  readOnly: number;
  savant: number;
}

const mcpCallState: McpCallState = { readOnly: 0, savant: 0 };

/** Count MCP tool calls by bucket for cost-per-1k observability. */
export function recordMcpCallKind(kind: 'read_only' | 'savant'): void {
  if (kind === 'read_only') mcpCallState.readOnly += 1;
  else mcpCallState.savant += 1;
}

function getOrCreateRoute(route: string): RouteMetricState {
  const label = normalizeRouteLabel(route);
  const existing = routeMetrics.get(label);
  if (existing) return existing;

  const target = routeMetrics.size >= MAX_TRACKED_ROUTES ? 'other' : label;
  const fallback = routeMetrics.get(target);
  if (fallback) return fallback;

  const created: RouteMetricState = {
    calls: 0,
    errors: 0,
    byStatus: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0, other: 0 },
    histogram: createHistogram(HTTP_DURATION_BUCKETS_MS.length),
    samples: [],
    sampleIdx: 0,
  };
  routeMetrics.set(target, created);
  return created;
}

function getOrCreateSavantScope(scope: string): SavantScopeState {
  const label = scope.trim() || 'unknown';
  const existing = savantByScope.get(label);
  if (existing) return existing;

  const created: SavantScopeState = {
    calls: 0,
    savantCalls: 0,
    derivedCalls: 0,
    cachedResponses: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    lastCacheHitRatio: 0,
    totalCostUsd: 0,
    fallbacks: emptyFallbacks(),
    histogram: createHistogram(SAVANT_DURATION_BUCKETS_MS.length),
    samples: [],
    sampleIdx: 0,
  };
  savantByScope.set(label, created);
  return created;
}

export function recordHttpObservation(
  route: string,
  statusCode: number,
  durationMs: number
): void {
  const state = getOrCreateRoute(route);
  const cls = statusClassOf(statusCode);
  state.calls += 1;
  state.byStatus[cls] += 1;
  if (statusCode >= 400) state.errors += 1;
  observeHistogram(state.histogram, HTTP_DURATION_BUCKETS_MS, durationMs);
  state.sampleIdx = pushSample(state.samples, state.sampleIdx, durationMs);
}

export function recordRateLimitHit(route: string): void {
  const label = normalizeRouteLabel(route);
  const target = rateLimitHits.size >= MAX_TRACKED_ROUTES && !rateLimitHits.has(label) ? 'other' : label;
  rateLimitHits.set(target, (rateLimitHits.get(target) ?? 0) + 1);
}

export function recordSavantObservation(input: SavantObservationInput): SavantObservationSummary {
  const state = getOrCreateSavantScope(input.scope);
  const fallbackReason = normalizeFallbackReason(input.fallbackReason);
  const inputTokens = Math.max(0, Math.round(input.inputTokens ?? 0));
  const cachedInputTokens = Math.max(0, Math.min(inputTokens, Math.round(input.cachedInputTokens ?? 0)));
  const costUsd = Number.isFinite(input.estimatedCostUsd) && (input.estimatedCostUsd ?? 0) >= 0
    ? Number(input.estimatedCostUsd)
    : 0;
  const durationMs = Number.isFinite(input.durationMs) && input.durationMs >= 0
    ? Math.round(input.durationMs)
    : 0;
  const cacheHitRatio = inputTokens > 0 ? Math.round((cachedInputTokens / inputTokens) * 10000) / 10000 : 0;

  state.calls += 1;
  if (input.source === 'savant') state.savantCalls += 1;
  else state.derivedCalls += 1;
  if (input.cached) state.cachedResponses += 1;

  state.inputTokens += inputTokens;
  state.cachedInputTokens += cachedInputTokens;
  if (inputTokens > 0) {
    state.lastCacheHitRatio = cacheHitRatio;
  }
  state.totalCostUsd += costUsd;
  state.fallbacks[fallbackReason] += 1;

  if (!input.cached) {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== savantSpendDay) {
      savantSpendDay = today;
      savantSpendTodayUsd = 0;
    }
    savantSpendTodayUsd += costUsd;
  }
  savantTotalInputTokens += inputTokens;
  savantTotalCachedTokens += cachedInputTokens;
  savantTotalPassagesRead += Math.max(0, Math.round(input.passagesRead ?? 0));

  observeHistogram(state.histogram, SAVANT_DURATION_BUCKETS_MS, durationMs);
  state.sampleIdx = pushSample(state.samples, state.sampleIdx, durationMs);

  return {
    scope: input.scope,
    source: input.source,
    fallbackReason,
    cached: Boolean(input.cached),
    inputTokens,
    cachedInputTokens,
    cacheHitRatio,
    costUsd: Number(costUsd.toFixed(6)),
    durationMs,
  };
}

export function recordSavantOutcome(
  outcome: SavantOutcome,
  scope: string,
  detail?: string | null
): void {
  savantOutcomes.outcomes[outcome] += 1;
  savantOutcomes.events.unshift({
    at: new Date().toISOString(),
    scope: scope.trim() || 'unknown',
    outcome,
    detail: detail ?? null,
  });
  if (savantOutcomes.events.length > MAX_SAVANT_EVENTS) savantOutcomes.events.length = MAX_SAVANT_EVENTS;
}

export function getSavantOutcomeMetrics(): {
  outcomes: Record<SavantOutcome, number>;
  events: SavantOutcomeEvent[];
} {
  return {
    outcomes: { ...savantOutcomes.outcomes },
    events: savantOutcomes.events.slice(0, 20),
  };
}

export function getSavantPrometheusTotals(): {
  inputTokens: number;
  cachedInputTokens: number;
  passagesRead: number;
  spendTodayUsd: number;
} {
  return {
    inputTokens: savantTotalInputTokens,
    cachedInputTokens: savantTotalCachedTokens,
    passagesRead: savantTotalPassagesRead,
    spendTodayUsd: savantSpendTodayUsd,
  };
}

export function resetSavantOutcomeMetricsForTests(): void {
  savantOutcomes.outcomes = emptySavantOutcomes();
  savantOutcomes.events = [];
  savantTotalInputTokens = 0;
  savantTotalCachedTokens = 0;
  savantTotalPassagesRead = 0;
  savantSpendTodayUsd = 0;
  savantSpendDay = new Date().toISOString().slice(0, 10);
}

export function getObservabilitySnapshot(): ObservabilitySnapshot {
  const fallbacks = emptyFallbacks();
  let totalCalls = 0;
  let totalCostUsd = 0;
  let totalInputTokens = 0;
  let totalCachedTokens = 0;

  const byScope: SavantScopeSnapshot[] = [];
  for (const [scope, s] of savantByScope.entries()) {
    totalCalls += s.calls;
    totalCostUsd += s.totalCostUsd;
    totalInputTokens += s.inputTokens;
    totalCachedTokens += s.cachedInputTokens;
    for (const k of Object.keys(fallbacks) as SavantFallbackCategory[]) {
      fallbacks[k] += s.fallbacks[k];
    }

    const ratio = s.inputTokens > 0 ? Math.round((s.cachedInputTokens / s.inputTokens) * 10000) / 10000 : 0;
    byScope.push({
      scope,
      calls: s.calls,
      savantCalls: s.savantCalls,
      derivedCalls: s.derivedCalls,
      cachedResponses: s.cachedResponses,
      inputTokens: s.inputTokens,
      cachedInputTokens: s.cachedInputTokens,
      cacheHitRatio: ratio,
      lastCacheHitRatio: s.lastCacheHitRatio,
      totalCostUsd: Number(s.totalCostUsd.toFixed(6)),
      avgCostUsd: s.calls > 0 ? Number((s.totalCostUsd / s.calls).toFixed(6)) : 0,
      p50Ms: computePercentile(s.samples, 50),
      p95Ms: computePercentile(s.samples, 95),
      fallbacks: { ...s.fallbacks },
    });
  }
  byScope.sort((a, b) => b.calls - a.calls);

  const byRoute: Array<{ route: string; hits: number }> = [];
  let totalRateLimitHits = 0;
  for (const [route, hits] of rateLimitHits.entries()) {
    totalRateLimitHits += hits;
    byRoute.push({ route, hits });
  }
  byRoute.sort((a, b) => b.hits - a.hits);

  const endpoints: EndpointSnapshot[] = [];
  for (const [route, r] of routeMetrics.entries()) {
    endpoints.push({
      route,
      calls: r.calls,
      errors: r.errors,
      errorRate: r.calls > 0 ? Math.round((r.errors / r.calls) * 10000) / 10000 : 0,
      p50Ms: computePercentile(r.samples, 50),
      p95Ms: computePercentile(r.samples, 95),
    });
  }
  endpoints.sort((a, b) => b.calls - a.calls);

  return {
    uptimeSeconds: Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)),
    savant: {
      totalCalls,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      overallCacheHitRatio:
        totalInputTokens > 0 ? Math.round((totalCachedTokens / totalInputTokens) * 10000) / 10000 : 0,
      fallbacks,
      byScope,
    },
    rateLimits: {
      totalHits: totalRateLimitHits,
      byRoute,
    },
    endpoints,
  };
}

function escapePromLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels: Record<string, string>): string {
  const pairs = Object.entries(labels).map(([k, v]) => `${k}="${escapePromLabel(v)}"`);
  return pairs.length > 0 ? `{${pairs.join(',')}}` : '';
}

/**
 * Render all tracked metrics in Prometheus 0.0.4 text exposition format.
 */
export function renderPrometheusMetrics(): string {
  const lines: string[] = [];

  lines.push('# HELP ilm_process_uptime_seconds Process uptime in seconds.');
  lines.push('# TYPE ilm_process_uptime_seconds gauge');
  lines.push(`ilm_process_uptime_seconds ${Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000))}`);

  // Memory gauges make an OOM or a leak visible before the container is killed.
  const memory = process.memoryUsage();
  lines.push('# HELP ilm_process_memory_rss_bytes Resident set size, including native/allocated memory.');
  lines.push('# TYPE ilm_process_memory_rss_bytes gauge');
  lines.push(`ilm_process_memory_rss_bytes ${memory.rss}`);
  lines.push('# HELP ilm_process_memory_heap_used_bytes V8 heap currently in use.');
  lines.push('# TYPE ilm_process_memory_heap_used_bytes gauge');
  lines.push(`ilm_process_memory_heap_used_bytes ${memory.heapUsed}`);
  lines.push('# HELP ilm_process_memory_heap_total_bytes V8 heap size limit.');
  lines.push('# TYPE ilm_process_memory_heap_total_bytes gauge');
  lines.push(`ilm_process_memory_heap_total_bytes ${memory.heapTotal}`);
  lines.push('# HELP ilm_process_memory_external_bytes External memory held by the process.');
  lines.push('# TYPE ilm_process_memory_external_bytes gauge');
  lines.push(`ilm_process_memory_external_bytes ${memory.external}`);

  lines.push('# HELP ilm_mcp_calls_total MCP tool calls by bucket (read-only vs Savant/deep-read).');
  lines.push('# TYPE ilm_mcp_calls_total counter');
  lines.push(`ilm_mcp_calls_total{kind="read_only"} ${mcpCallState.readOnly}`);
  lines.push(`ilm_mcp_calls_total{kind="savant"} ${mcpCallState.savant}`);

  // Savant spend is reported by the existing savant cost metric. This derived
  // gauge is the cost per 1,000 model-backed calls; read-only calls are free.
  const savantCost = [...savantByScope.values()].reduce((sum, s) => sum + s.totalCostUsd, 0);
  lines.push('# HELP ilm_mcp_cost_usd_per_1k_calls Estimated cost per 1,000 calls by bucket.');
  lines.push('# TYPE ilm_mcp_cost_usd_per_1k_calls gauge');
  lines.push('ilm_mcp_cost_usd_per_1k_calls{kind="read_only"} 0');
  lines.push(
    `ilm_mcp_cost_usd_per_1k_calls{kind="savant"} ${
      mcpCallState.savant > 0 ? (savantCost / mcpCallState.savant * 1000).toFixed(6) : '0'
    }`
  );

  lines.push('# HELP ilm_http_requests_total Total HTTP requests by route and status class.');
  lines.push('# TYPE ilm_http_requests_total counter');
  for (const [route, r] of routeMetrics.entries()) {
    for (const cls of ['2xx', '3xx', '4xx', '5xx', 'other'] as const) {
      const count = r.byStatus[cls];
      if (count > 0) {
        lines.push(`ilm_http_requests_total${formatLabels({ route, status_class: cls })} ${count}`);
      }
    }
  }

  lines.push('# HELP ilm_http_request_duration_ms HTTP request latency in milliseconds.');
  lines.push('# TYPE ilm_http_request_duration_ms histogram');
  for (const [route, r] of routeMetrics.entries()) {
    for (let i = 0; i < HTTP_DURATION_BUCKETS_MS.length; i += 1) {
      lines.push(
        `ilm_http_request_duration_ms_bucket${formatLabels({ route, le: String(HTTP_DURATION_BUCKETS_MS[i]) })} ${r.histogram.buckets[i]}`
      );
    }
    lines.push(
      `ilm_http_request_duration_ms_bucket${formatLabels({ route, le: '+Inf' })} ${r.histogram.count}`
    );
    lines.push(`ilm_http_request_duration_ms_sum${formatLabels({ route })} ${Number(r.histogram.sum.toFixed(2))}`);
    lines.push(`ilm_http_request_duration_ms_count${formatLabels({ route })} ${r.histogram.count}`);
  }

  lines.push('# HELP ilm_rate_limit_hits_total Total 429 rate-limit rejections by route.');
  lines.push('# TYPE ilm_rate_limit_hits_total counter');
  for (const [route, hits] of rateLimitHits.entries()) {
    lines.push(`ilm_rate_limit_hits_total${formatLabels({ route })} ${hits}`);
  }

  lines.push('# HELP ilm_savant_requests_total Total Savant deep-read requests by scope, source, and fallback reason.');
  lines.push('# TYPE ilm_savant_requests_total counter');
  for (const [scope, s] of savantByScope.entries()) {
    if (s.savantCalls > 0) {
      lines.push(
        `ilm_savant_requests_total${formatLabels({ scope, source: 'savant', fallback_reason: 'none' })} ${s.savantCalls}`
      );
    }
    for (const [reason, count] of Object.entries(s.fallbacks)) {
      if (reason === 'none' || count <= 0) continue;
      lines.push(
        `ilm_savant_requests_total${formatLabels({ scope, source: 'derived', fallback_reason: reason })} ${count}`
      );
    }
  }

  lines.push('# HELP ilm_savant_cost_usd_total Cumulative estimated Savant spend in USD by scope.');
  lines.push('# TYPE ilm_savant_cost_usd_total counter');
  for (const [scope, s] of savantByScope.entries()) {
    lines.push(`ilm_savant_cost_usd_total${formatLabels({ scope })} ${Number(s.totalCostUsd.toFixed(6))}`);
  }

  lines.push('# HELP ilm_savant_input_tokens_total Cumulative Savant input tokens by scope.');
  lines.push('# TYPE ilm_savant_input_tokens_total counter');
  for (const [scope, s] of savantByScope.entries()) {
    lines.push(`ilm_savant_input_tokens_total${formatLabels({ scope })} ${s.inputTokens}`);
  }

  lines.push('# HELP ilm_savant_cached_input_tokens_total Cumulative Savant prefix-cached input tokens by scope.');
  lines.push('# TYPE ilm_savant_cached_input_tokens_total counter');
  for (const [scope, s] of savantByScope.entries()) {
    lines.push(`ilm_savant_cached_input_tokens_total${formatLabels({ scope })} ${s.cachedInputTokens}`);
  }

  lines.push('# HELP ilm_savant_last_cache_hit_ratio Latest observed prefix cache-hit ratio (0-1) by scope.');
  lines.push('# TYPE ilm_savant_last_cache_hit_ratio gauge');
  for (const [scope, s] of savantByScope.entries()) {
    lines.push(`ilm_savant_last_cache_hit_ratio${formatLabels({ scope })} ${s.lastCacheHitRatio}`);
  }

  lines.push('# HELP ilm_savant_calls_total Savant deep-read outcomes by terminal result.');
  lines.push('# TYPE ilm_savant_calls_total counter');
  for (const outcome of ['success', 'derived', 'budget', 'rate_limit', 'error'] as const) {
    lines.push(`ilm_savant_calls_total{outcome="${outcome}"} ${getSavantOutcomeMetrics().outcomes[outcome]}`);
  }

  lines.push('# HELP ilm_savant_cost_usd_total Cumulative estimated Savant spend in USD.');
  lines.push('# TYPE ilm_savant_cost_usd_total counter');
  lines.push(`ilm_savant_cost_usd_total ${savantCost.toFixed(6)}`);

  lines.push('# HELP ilm_savant_tokens_total Cumulative Savant input and prefix-cached input tokens.');
  lines.push('# TYPE ilm_savant_tokens_total counter');
  const savantTotals = getSavantPrometheusTotals();
  lines.push(`ilm_savant_tokens_total{kind="input"} ${savantTotals.inputTokens}`);
  lines.push(`ilm_savant_tokens_total{kind="cached"} ${savantTotals.cachedInputTokens}`);

  lines.push('# HELP ilm_savant_passages_read_total Cumulative passages loaded into Savant context.');
  lines.push('# TYPE ilm_savant_passages_read_total counter');
  lines.push(`ilm_savant_passages_read_total ${savantTotals.passagesRead}`);

  const savantBudget = getSavantConfig();
  lines.push('# HELP ilm_savant_budget_cap_usd Configured Savant dollar cap (0 means no cap configured).');
  lines.push('# TYPE ilm_savant_budget_cap_usd gauge');
  lines.push(`ilm_savant_budget_cap_usd ${savantBudget?.budgetUsd ?? 0}`);

  lines.push('# HELP ilm_savant_spend_today_usd Estimated Savant spend since the UTC midnight in this process.');
  lines.push('# TYPE ilm_savant_spend_today_usd gauge');
  lines.push(`ilm_savant_spend_today_usd ${savantTotals.spendTodayUsd.toFixed(6)}`);

  lines.push('# HELP ilm_savant_duration_ms Savant deep-read latency in milliseconds.');
  lines.push('# TYPE ilm_savant_duration_ms histogram');
  for (const [scope, s] of savantByScope.entries()) {
    for (let i = 0; i < SAVANT_DURATION_BUCKETS_MS.length; i += 1) {
      lines.push(
        `ilm_savant_duration_ms_bucket${formatLabels({ scope, le: String(SAVANT_DURATION_BUCKETS_MS[i]) })} ${s.histogram.buckets[i]}`
      );
    }
    lines.push(
      `ilm_savant_duration_ms_bucket${formatLabels({ scope, le: '+Inf' })} ${s.histogram.count}`
    );
    lines.push(`ilm_savant_duration_ms_sum${formatLabels({ scope })} ${Number(s.histogram.sum.toFixed(2))}`);
    lines.push(`ilm_savant_duration_ms_count${formatLabels({ scope })} ${s.histogram.count}`);
  }

  // Laya status/calls/cost must be scraped too; /ops and alerts use the same
  // names as the dashboard.
  renderLayaMetrics(lines);

  // Jev admission/budget/provider counters must be scraped, not just kept in
  // memory; alerts depend on these exact series.
  appendJevMetrics(lines);

  return `${lines.join('\n')}\n`;
}

export function resetObservabilityForTests(): void {
  startedAtMs = Date.now();
  routeMetrics.clear();
  rateLimitHits.clear();
  savantByScope.clear();
  resetSavantOutcomeMetricsForTests();
  resetLayaMetricsForTests();
}
