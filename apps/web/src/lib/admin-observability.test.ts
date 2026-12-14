import { describe, expect, it } from 'vitest';
import type { ObservabilitySnapshot, SavantFallbackCategory } from '@ilm/shared';
import {
  countSavantFallbacks,
  evaluateObservabilityAlerts,
  formatLatencyMs,
  formatUptime,
  sortEndpoints,
  summarizeFallbacks,
} from './admin-observability';

function emptyFallbacks(
  overrides: Partial<Record<SavantFallbackCategory, number>> = {}
): Record<SavantFallbackCategory, number> {
  return {
    none: 0,
    rate_limit: 0,
    budget: 0,
    timeout: 0,
    circuit_open: 0,
    unavailable: 0,
    error: 0,
    ...overrides,
  };
}

function makeSnapshot(
  overrides: Partial<ObservabilitySnapshot> = {}
): ObservabilitySnapshot {
  return {
    uptimeSeconds: 3665,
    savant: {
      totalCalls: 0,
      totalCostUsd: 0,
      overallCacheHitRatio: 0,
      fallbacks: emptyFallbacks(),
      byScope: [],
    },
    rateLimits: {
      totalHits: 0,
      byRoute: [],
    },
    endpoints: [],
    ...overrides,
  };
}

describe('admin-observability helpers', () => {
  it('formats uptime across seconds, minutes, hours, and days', () => {
    expect(formatUptime(0)).toBe('0s');
    expect(formatUptime(42)).toBe('42s');
    expect(formatUptime(125)).toBe('2m 5s');
    expect(formatUptime(3665)).toBe('1h 1m');
    expect(formatUptime(90061)).toBe('1d 1h 1m');
    expect(formatUptime(-10)).toBe('0s');
  });

  it('formats millisecond and second latencies cleanly', () => {
    expect(formatLatencyMs(0)).toBe('0 ms');
    expect(formatLatencyMs(142.4)).toBe('142 ms');
    expect(formatLatencyMs(999)).toBe('999 ms');
    expect(formatLatencyMs(1000)).toBe('1.00 s');
    expect(formatLatencyMs(2450)).toBe('2.45 s');
  });

  it('summarizes and counts non-zero fallback categories excluding none', () => {
    const fb = emptyFallbacks({ none: 12, timeout: 3, rate_limit: 5, budget: 1 });
    expect(summarizeFallbacks(fb)).toEqual([
      { reason: 'rate_limit', count: 5 },
      { reason: 'timeout', count: 3 },
      { reason: 'budget', count: 1 },
    ]);
    expect(countSavantFallbacks(fb)).toBe(9);
  });

  it('sorts endpoints immutably by calls, p95, or error rate', () => {
    const endpoints = [
      { route: '/api/a', calls: 50, errors: 1, errorRate: 0.02, p50Ms: 20, p95Ms: 80 },
      { route: '/api/b', calls: 10, errors: 2, errorRate: 0.2, p50Ms: 100, p95Ms: 400 },
      { route: '/api/c', calls: 25, errors: 0, errorRate: 0, p50Ms: 300, p95Ms: 2500 },
    ];
    expect(sortEndpoints(endpoints, 'calls').map((e) => e.route)).toEqual(['/api/a', '/api/c', '/api/b']);
    expect(sortEndpoints(endpoints, 'p95').map((e) => e.route)).toEqual(['/api/c', '/api/b', '/api/a']);
    expect(sortEndpoints(endpoints, 'errors').map((e) => e.route)).toEqual(['/api/b', '/api/a', '/api/c']);
  });

  it('returns no alerts for a nominal snapshot and applies min-call hysteresis', () => {
    const nominal = makeSnapshot({
      savant: {
        totalCalls: 4, // below minCalls=5 hysteresis
        totalCostUsd: 0.01,
        overallCacheHitRatio: 0.2,
        fallbacks: emptyFallbacks({ timeout: 2 }),
        byScope: [],
      },
      endpoints: [
        { route: '/api/search', calls: 9, errors: 3, errorRate: 0.33, p50Ms: 500, p95Ms: 6000 },
      ],
    });
    expect(evaluateObservabilityAlerts(nominal)).toEqual([]);
  });

  it('flags warn and danger thresholds for cache drift, fallbacks, 429s, and slow/error routes', () => {
    const degraded = makeSnapshot({
      savant: {
        totalCalls: 10,
        totalCostUsd: 0.12,
        overallCacheHitRatio: 0.45,
        fallbacks: emptyFallbacks({ none: 7, timeout: 3 }),
        byScope: [],
      },
      rateLimits: {
        totalHits: 4,
        byRoute: [{ route: '/api/search', hits: 4 }],
      },
      endpoints: [
        { route: '/api/search', calls: 20, errors: 1, errorRate: 0.05, p50Ms: 120, p95Ms: 2200 },
        { route: '/api/weigh', calls: 20, errors: 4, errorRate: 0.2, p50Ms: 900, p95Ms: 5500 },
      ],
    });

    const alerts = evaluateObservabilityAlerts(degraded);
    expect(alerts.map((a) => `${a.id}:${a.severity}`)).toEqual([
      'savant-cache-drift:danger',
      'savant-fallback-rate:danger',
      'rate-limit-hits:warn',
      'endpoint-error-/api/search:warn',
      'endpoint-p95-/api/search:warn',
      'endpoint-error-/api/weigh:danger',
      'endpoint-p95-/api/weigh:danger',
    ]);
  });

  it('flags warn (not danger) when cache hit is between 50% and 70% and fallback between 10% and 25%', () => {
    const warnOnly = makeSnapshot({
      savant: {
        totalCalls: 10,
        totalCostUsd: 0.05,
        overallCacheHitRatio: 0.62,
        fallbacks: emptyFallbacks({ none: 8, budget: 2 }),
        byScope: [],
      },
    });
    const alerts = evaluateObservabilityAlerts(warnOnly);
    expect(alerts.map((a) => `${a.id}:${a.severity}`)).toEqual([
      'savant-cache-drift:warn',
      'savant-fallback-rate:warn',
    ]);
  });
});
