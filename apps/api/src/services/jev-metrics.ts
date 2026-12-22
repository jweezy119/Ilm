/**
 * In-process Jev metrics.
 *
 * Aggregate counters only. No query text, no IP, no key, no prompt. The
 * Prometheus renderer and the admin JSON snapshot both consume this module, so
 * the same numbers appear in the scrape and the dashboard.
 */

interface JevCounters {
  callsByPriority: Record<'key' | 'anon', number>;
  callsByOutcome: Record<'jev' | 'laya' | 'derived' | 'busy' | 'budget' | 'provider_error', number>;
  busyRejections: number;
  queueWaitMs: number;
  budgetExhausted: number;
  providerErrors: number;
}

const counters: JevCounters = {
  callsByPriority: { key: 0, anon: 0 },
  callsByOutcome: { jev: 0, laya: 0, derived: 0, busy: 0, budget: 0, provider_error: 0 },
  busyRejections: 0,
  queueWaitMs: 0,
  budgetExhausted: 0,
  providerErrors: 0,
};

export function recordJevCall(priority: 'key' | 'anon', outcome: 'jev' | 'laya' | 'derived'): void {
  counters.callsByPriority[priority] += 1;
  counters.callsByOutcome[outcome] += 1;
}

export function recordJevBusy(): void {
  counters.busyRejections += 1;
  counters.callsByOutcome.busy += 1;
  recordJevEvent('busy');
}

export function recordJevBudgetExhausted(): void {
  counters.budgetExhausted += 1;
  counters.callsByOutcome.budget += 1;
  recordJevEvent('budget_exhausted');
}

export function recordJevProviderError(): void {
  counters.providerErrors += 1;
  counters.callsByOutcome.provider_error += 1;
  recordJevEvent('provider_error');
}

export interface JevEvent {
  at: string;
  kind: 'busy' | 'budget_exhausted' | 'provider_error';
}

const recentEvents: JevEvent[] = [];
const MAX_RECENT_EVENTS = 50;

function recordJevEvent(kind: JevEvent['kind']): void {
  recentEvents.unshift({ at: new Date().toISOString(), kind });
  if (recentEvents.length > MAX_RECENT_EVENTS) recentEvents.length = MAX_RECENT_EVENTS;
}

/** Most recent Jev admission/budget/provider events, newest first. */
export function getJevEvents(limit = 20): JevEvent[] {
  return recentEvents.slice(0, Math.max(0, Math.min(limit, recentEvents.length)));
}

export function recordJevQueueWait(ms: number): void {
  if (Number.isFinite(ms) && ms > 0) counters.queueWaitMs += Math.round(ms);
}

export function getJevMetrics() {
  return {
    callsByPriority: { ...counters.callsByPriority },
    callsByOutcome: { ...counters.callsByOutcome },
    busyRejections: counters.busyRejections,
    queueWaitMs: counters.queueWaitMs,
    budgetExhausted: counters.budgetExhausted,
    providerErrors: counters.providerErrors,
  };
}

/** Append Jev counters to an already-started Prometheus exposition. */
export function appendJevMetrics(lines: string[]): void {
  lines.push('# HELP ilm_jev_calls_total Jev judge calls by caller priority and outcome.');
  lines.push('# TYPE ilm_jev_calls_total counter');
  for (const priority of ['key', 'anon'] as const) {
    lines.push(`ilm_jev_calls_total{priority="${priority}"} ${counters.callsByPriority[priority]}`);
  }
  for (const outcome of ['jev', 'laya', 'derived', 'busy', 'budget', 'provider_error'] as const) {
    lines.push(`ilm_jev_calls_total{outcome="${outcome}"} ${counters.callsByOutcome[outcome]}`);
  }

  lines.push('# HELP ilm_jev_busy_rejections_total Requests refused because every Jev slot was busy.');
  lines.push('# TYPE ilm_jev_busy_rejections_total counter');
  lines.push(`ilm_jev_busy_rejections_total ${counters.busyRejections}`);

  lines.push('# HELP ilm_jev_queue_wait_ms_total Total milliseconds Jev callers waited for a slot.');
  lines.push('# TYPE ilm_jev_queue_wait_ms_total counter');
  lines.push(`ilm_jev_queue_wait_ms_total ${counters.queueWaitMs}`);

  lines.push('# HELP ilm_jev_budget_exhausted_total Calls refused by the shared spend ledger.');
  lines.push('# TYPE ilm_jev_budget_exhausted_total counter');
  lines.push(`ilm_jev_budget_exhausted_total ${counters.budgetExhausted}`);

  lines.push('# HELP ilm_jev_provider_errors_total Jev provider requests that failed (timeout, 5xx, network).');
  lines.push('# TYPE ilm_jev_provider_errors_total counter');
  lines.push(`ilm_jev_provider_errors_total ${counters.providerErrors}`);
}
