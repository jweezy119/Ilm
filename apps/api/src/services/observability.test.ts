import { beforeEach, describe, expect, it } from 'vitest';
import {
  computePercentile,
  getObservabilitySnapshot,
  normalizeFallbackReason,
  recordHttpObservation,
  recordRateLimitHit,
  recordSavantObservation,
  renderPrometheusMetrics,
  resetObservabilityForTests,
} from './observability';

describe('observability service', () => {
  beforeEach(() => {
    resetObservabilityForTests();
  });

  it('categorizes free-form fallback reasons into a bounded label set', () => {
    expect(normalizeFallbackReason(null)).toBe('none');
    expect(normalizeFallbackReason(undefined)).toBe('none');
    expect(normalizeFallbackReason('Rate limit exceeded (429)')).toBe('rate_limit');
    expect(normalizeFallbackReason('Savant cooling down')).toBe('rate_limit');
    expect(normalizeFallbackReason('Daily budget cap reached')).toBe('budget');
    expect(normalizeFallbackReason('Request timeout after 15000ms')).toBe('timeout');
    expect(normalizeFallbackReason('Circuit breaker open')).toBe('circuit_open');
    expect(normalizeFallbackReason('SUBQ_API_KEY not configured')).toBe('unavailable');
    expect(normalizeFallbackReason('Unexpected JSON parse failure')).toBe('error');
  });

  it('tracks Savant cost, prefix cache-hit ratio, and fallback frequency per scope', () => {
    const first = recordSavantObservation({
      scope: 'eastern-enoch',
      source: 'savant',
      fallbackReason: null,
      cached: false,
      inputTokens: 85_000,
      cachedInputTokens: 84_900,
      estimatedCostUsd: 0.002888,
      durationMs: 2450,
    });

    expect(first.fallbackReason).toBe('none');
    expect(first.cacheHitRatio).toBeCloseTo(0.9988, 4);
    expect(first.costUsd).toBe(0.002888);

    recordSavantObservation({
      scope: 'eastern-enoch',
      source: 'derived',
      fallbackReason: 'budget cap reached',
      cached: false,
      inputTokens: 0,
      cachedInputTokens: 0,
      estimatedCostUsd: 0,
      durationMs: 42,
    });

    recordSavantObservation({
      scope: 'quran',
      source: 'derived',
      fallbackReason: '429 rate limited',
      cached: false,
      inputTokens: 0,
      cachedInputTokens: 0,
      estimatedCostUsd: 0,
      durationMs: 18,
    });

    const snap = getObservabilitySnapshot();
    expect(snap.savant.totalCalls).toBe(3);
    expect(snap.savant.totalCostUsd).toBe(0.002888);
    expect(snap.savant.overallCacheHitRatio).toBeCloseTo(0.9988, 4);
    expect(snap.savant.fallbacks.none).toBe(1);
    expect(snap.savant.fallbacks.budget).toBe(1);
    expect(snap.savant.fallbacks.rate_limit).toBe(1);
    expect(snap.savant.fallbacks.error).toBe(0);

    const eastern = snap.savant.byScope.find((s) => s.scope === 'eastern-enoch');
    expect(eastern).toBeDefined();
    expect(eastern?.savantCalls).toBe(1);
    expect(eastern?.derivedCalls).toBe(1);
    expect(eastern?.lastCacheHitRatio).toBeCloseTo(0.9988, 4);
  });

  it('tracks HTTP error rates, p50/p95 latencies, and rate-limit hits per route', () => {
    const latencies = [10, 20, 30, 40, 50, 60, 70, 80, 90, 200];
    for (let i = 0; i < latencies.length; i += 1) {
      recordHttpObservation('/api/search', i === 9 ? 500 : 200, latencies[i]);
    }
    recordRateLimitHit('/api/savant/deep-read');
    recordRateLimitHit('/api/savant/deep-read');
    recordRateLimitHit('/mcp');

    const snap = getObservabilitySnapshot();
    const search = snap.endpoints.find((e) => e.route === '/api/search');
    expect(search).toBeDefined();
    expect(search?.calls).toBe(10);
    expect(search?.errors).toBe(1);
    expect(search?.errorRate).toBe(0.1);
    expect(search?.p50Ms).toBe(50);
    expect(search?.p95Ms).toBe(200);

    expect(snap.rateLimits.totalHits).toBe(3);
    expect(snap.rateLimits.byRoute[0]).toEqual({ route: '/api/savant/deep-read', hits: 2 });
  });

  it('computes percentiles safely on empty and single-element arrays', () => {
    expect(computePercentile([], 50)).toBe(0);
    expect(computePercentile([42], 95)).toBe(42);
  });

  it('renders valid Prometheus 0.0.4 exposition text with zero PII or prompts', () => {
    recordHttpObservation('/api/weigh', 200, 125);
    recordRateLimitHit('/api/savant/deep-read');
    recordSavantObservation({
      scope: 'eastern-enoch',
      source: 'savant',
      inputTokens: 1000,
      cachedInputTokens: 990,
      estimatedCostUsd: 0.0012,
      durationMs: 420,
    });

    const prom = renderPrometheusMetrics();
    expect(prom).toContain('# TYPE ilm_http_requests_total counter');
    expect(prom).toContain('ilm_http_requests_total{route="/api/weigh",status_class="2xx"} 1');
    expect(prom).toContain('ilm_http_request_duration_ms_bucket{route="/api/weigh",le="250"} 1');
    expect(prom).toContain('ilm_http_request_duration_ms_bucket{route="/api/weigh",le="+Inf"} 1');
    expect(prom).toContain('ilm_rate_limit_hits_total{route="/api/savant/deep-read"} 1');
    expect(prom).toContain('ilm_savant_requests_total{scope="eastern-enoch",source="savant",fallback_reason="none"} 1');
    expect(prom).toContain('ilm_savant_cost_usd_total{scope="eastern-enoch"} 0.0012');
    expect(prom).toContain('ilm_savant_last_cache_hit_ratio{scope="eastern-enoch"} 0.99');
  });
});
