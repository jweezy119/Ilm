import type {
  EndpointSnapshot,
  ObservabilitySnapshot,
  SavantFallbackCategory,
} from '@ilm/shared';

export type AlertSeverity = 'warn' | 'danger';

export interface ObservabilityAlert {
  id: string;
  severity: AlertSeverity;
  label: string;
  detail: string;
}

export type EndpointSortKey = 'calls' | 'p95' | 'errors';

export const OBSERVABILITY_THRESHOLDS = {
  savantMinCallsForRatio: 5,
  cacheHitWarnBelow: 0.7,
  cacheHitDangerBelow: 0.5,
  fallbackRateWarnAbove: 0.1,
  fallbackRateDangerAbove: 0.25,
  endpointMinCalls: 10,
  errorRateWarnAt: 0.05,
  errorRateDangerAt: 0.15,
  p95WarnMs: 2000,
  p95DangerMs: 5000,
} as const;

export function formatUptime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export function formatLatencyMs(ms: number): string {
  const safe = Math.max(0, Number.isFinite(ms) ? ms : 0);
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(2)} s`;
  }
  return `${Math.round(safe)} ms`;
}

export function summarizeFallbacks(
  fallbacks: Record<SavantFallbackCategory, number>
): Array<{ reason: Exclude<SavantFallbackCategory, 'none'>; count: number }> {
  const entries: Array<{ reason: Exclude<SavantFallbackCategory, 'none'>; count: number }> = [];
  for (const [reason, count] of Object.entries(fallbacks) as Array<[SavantFallbackCategory, number]>) {
    if (reason === 'none' || count <= 0) continue;
    entries.push({ reason, count });
  }
  entries.sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  return entries;
}

export function countSavantFallbacks(
  fallbacks: Record<SavantFallbackCategory, number>
): number {
  return summarizeFallbacks(fallbacks).reduce((sum, item) => sum + item.count, 0);
}

export function sortEndpoints(
  endpoints: readonly EndpointSnapshot[],
  sortBy: EndpointSortKey
): EndpointSnapshot[] {
  return [...endpoints].sort((a, b) => {
    if (sortBy === 'p95') {
      return b.p95Ms - a.p95Ms || b.calls - a.calls || a.route.localeCompare(b.route);
    }
    if (sortBy === 'errors') {
      return b.errorRate - a.errorRate || b.errors - a.errors || b.calls - a.calls || a.route.localeCompare(b.route);
    }
    return b.calls - a.calls || b.p95Ms - a.p95Ms || a.route.localeCompare(b.route);
  });
}

export function evaluateObservabilityAlerts(
  snapshot: ObservabilitySnapshot
): ObservabilityAlert[] {
  const alerts: ObservabilityAlert[] = [];
  const t = OBSERVABILITY_THRESHOLDS;

  if (snapshot.savant.totalCalls >= t.savantMinCallsForRatio) {
    const ratio = snapshot.savant.overallCacheHitRatio;
    if (ratio < t.cacheHitDangerBelow) {
      alerts.push({
        id: 'savant-cache-drift',
        severity: 'danger',
        label: 'Savant cache hit < 50%',
        detail: `${(ratio * 100).toFixed(1)}% across ${snapshot.savant.totalCalls} calls`,
      });
    } else if (ratio < t.cacheHitWarnBelow) {
      alerts.push({
        id: 'savant-cache-drift',
        severity: 'warn',
        label: 'Savant cache hit < 70%',
        detail: `${(ratio * 100).toFixed(1)}% across ${snapshot.savant.totalCalls} calls`,
      });
    }

    const fallbackCount = countSavantFallbacks(snapshot.savant.fallbacks);
    const fallbackRate = fallbackCount / snapshot.savant.totalCalls;
    if (fallbackRate > t.fallbackRateDangerAbove) {
      alerts.push({
        id: 'savant-fallback-rate',
        severity: 'danger',
        label: 'Savant fallback > 25%',
        detail: `${fallbackCount}/${snapshot.savant.totalCalls} (${(fallbackRate * 100).toFixed(1)}%)`,
      });
    } else if (fallbackRate > t.fallbackRateWarnAbove) {
      alerts.push({
        id: 'savant-fallback-rate',
        severity: 'warn',
        label: 'Savant fallback > 10%',
        detail: `${fallbackCount}/${snapshot.savant.totalCalls} (${(fallbackRate * 100).toFixed(1)}%)`,
      });
    }
  }

  if (snapshot.rateLimits.totalHits > 0) {
    alerts.push({
      id: 'rate-limit-hits',
      severity: 'warn',
      label: '429 rate limits active',
      detail: `${snapshot.rateLimits.totalHits} rejections across ${snapshot.rateLimits.byRoute.length} routes`,
    });
  }

  for (const ep of snapshot.endpoints) {
    if (ep.calls < t.endpointMinCalls) continue;
    if (ep.errorRate >= t.errorRateDangerAt) {
      alerts.push({
        id: `endpoint-error-${ep.route}`,
        severity: 'danger',
        label: `High error rate: ${ep.route}`,
        detail: `${(ep.errorRate * 100).toFixed(1)}% (${ep.errors}/${ep.calls})`,
      });
    } else if (ep.errorRate >= t.errorRateWarnAt) {
      alerts.push({
        id: `endpoint-error-${ep.route}`,
        severity: 'warn',
        label: `Elevated error rate: ${ep.route}`,
        detail: `${(ep.errorRate * 100).toFixed(1)}% (${ep.errors}/${ep.calls})`,
      });
    }

    if (ep.p95Ms >= t.p95DangerMs) {
      alerts.push({
        id: `endpoint-p95-${ep.route}`,
        severity: 'danger',
        label: `Slow p95: ${ep.route}`,
        detail: `p95 ${formatLatencyMs(ep.p95Ms)} (p50 ${formatLatencyMs(ep.p50Ms)})`,
      });
    } else if (ep.p95Ms >= t.p95WarnMs) {
      alerts.push({
        id: `endpoint-p95-${ep.route}`,
        severity: 'warn',
        label: `Elevated p95: ${ep.route}`,
        detail: `p95 ${formatLatencyMs(ep.p95Ms)} (p50 ${formatLatencyMs(ep.p50Ms)})`,
      });
    }
  }

  return alerts;
}
