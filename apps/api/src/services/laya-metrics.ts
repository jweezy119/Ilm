/**
 * Laya call and spend counters.
 *
 * Laya is normally a local/ONNX judge and costs no inference money, so the
 * cost gauge is 0 unless an operator configures a per-call sidecar price. The
 * counters are in-process (like the other API metrics) and reset on deploy;
 * /ops labels them as per-process.
 */

export type LayaOutcome = 'success' | 'error' | 'cache_hit';

interface LayaCounters {
  success: number;
  error: number;
  cache_hit: number;
}

const counters: LayaCounters = { success: 0, error: 0, cache_hit: 0 };
let costUsd = 0;
let latencyMsSum = 0;
const latencies: number[] = [];
const MAX_LATENCIES = 512;
let enabled = 0;
let circuit: 'closed' | 'open' = 'closed';
let consecutiveFailures = 0;

export function recordLayaCall(outcome: LayaOutcome, cost = 0, latencyMs = 0): void {
  counters[outcome] += 1;
  if (Number.isFinite(cost) && cost > 0) costUsd += cost;
  if (Number.isFinite(latencyMs) && latencyMs > 0) {
    const rounded = Math.round(latencyMs);
    latencyMsSum += rounded;
    latencies.push(rounded);
    if (latencies.length > MAX_LATENCIES) latencies.shift();
  }

  if (outcome === 'success') {
    consecutiveFailures = 0;
    circuit = 'closed';
    return;
  }
  consecutiveFailures += 1;
  if (consecutiveFailures >= 5) circuit = 'open';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

export function getLayaMetrics(): {
  enabled: number;
  circuit: 'closed' | 'open';
  consecutiveFailures: number;
  callsByOutcome: Record<LayaOutcome, number>;
  costUsd: number;
  latencyMsSum: number;
  latencyP50Ms?: number;
  latencyP95Ms?: number;
  latencySamples?: number;
} {
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    enabled,
    circuit,
    consecutiveFailures,
    callsByOutcome: { ...counters },
    costUsd,
    latencyMsSum,
    latencyP50Ms: sorted.length > 0 ? percentile(sorted, 50) : undefined,
    latencyP95Ms: sorted.length > 0 ? percentile(sorted, 95) : undefined,
    latencySamples: sorted.length,
  };
}

export function setLayaEnabled(value: number): void {
  enabled = value === 1 ? 1 : 0;
}

export function renderLayaMetrics(lines: string[]): void {
  lines.push('# HELP ilm_laya_enabled Laya is in the active judge chain (1) or disabled by guard/config (0).');
  lines.push('# TYPE ilm_laya_enabled gauge');
  lines.push(`ilm_laya_enabled ${enabled}`);

  lines.push('# HELP ilm_laya_calls_total Laya runner calls by outcome (success, error, cache_hit).');
  lines.push('# TYPE ilm_laya_calls_total counter');
  for (const outcome of ['success', 'error', 'cache_hit'] as const) {
    lines.push(`ilm_laya_calls_total{outcome="${outcome}"} ${counters[outcome]}`);
  }

  lines.push('# HELP ilm_laya_cost_usd_total Estimated billed Laya sidecar spend; 0 for local ONNX.');
  lines.push('# TYPE ilm_laya_cost_usd_total counter');
  lines.push(`ilm_laya_cost_usd_total ${costUsd.toFixed(6)}`);

  lines.push('# HELP ilm_laya_circuit_state Laya circuit breaker state (1 open, 0 closed).');
  lines.push('# TYPE ilm_laya_circuit_state gauge');
  lines.push(`ilm_laya_circuit_state ${circuit === 'open' ? 1 : 0}`);
}

export function resetLayaMetricsForTests(): void {
  counters.success = 0;
  counters.error = 0;
  counters.cache_hit = 0;
  costUsd = 0;
  enabled = 0;
  circuit = 'closed';
  consecutiveFailures = 0;
  latencyMsSum = 0;
  latencies.length = 0;
}