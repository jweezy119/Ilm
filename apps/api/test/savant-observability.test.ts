import { beforeEach, describe, expect, it } from 'vitest';
import {
  recordSavantObservation,
  recordSavantOutcome,
  renderPrometheusMetrics,
  resetObservabilityForTests,
} from '../src/services/observability';
import {
  recordLayaCall,
  renderLayaMetrics,
  resetLayaMetricsForTests,
  setLayaEnabled,
} from '../src/services/laya-metrics';

describe('Savant observability', () => {
  beforeEach(() => {
    resetObservabilityForTests();
  });

  it('exposes outcome counters, cost, tokens, passages, and budget gauges', () => {
    recordSavantObservation({
      scope: 'eastern-enoch',
      source: 'savant',
      cached: false,
      fallbackReason: null,
      inputTokens: 100_000,
      cachedInputTokens: 90_000,
      durationMs: 1_200,
      passagesRead: 2_200,
      findingsCount: 2,
      estimatedCostUsd: 0.0123,
    });
    recordSavantOutcome('success', 'eastern-enoch');
    recordSavantObservation({
      scope: 'eastern-enoch',
      source: 'derived',
      cached: false,
      fallbackReason: 'budget',
      inputTokens: 0,
      cachedInputTokens: 0,
      durationMs: 5,
      passagesRead: 0,
      findingsCount: 0,
      estimatedCostUsd: 0,
    });
    recordSavantOutcome('budget', 'eastern-enoch', 'budget');
    recordSavantOutcome('rate_limit', 'eastern-enoch', 'rate limited');
    recordSavantOutcome('error', 'eastern-enoch', 'provider down');
    recordSavantOutcome('derived', 'eastern-enoch', 'budget');

    const metrics = renderPrometheusMetrics();
    expect(metrics).toContain('ilm_savant_calls_total{outcome="success"} 1');
    expect(metrics).toContain('ilm_savant_calls_total{outcome="derived"} 1');
    expect(metrics).toContain('ilm_savant_calls_total{outcome="budget"} 1');
    expect(metrics).toContain('ilm_savant_calls_total{outcome="rate_limit"} 1');
    expect(metrics).toContain('ilm_savant_calls_total{outcome="error"} 1');
    expect(metrics).toMatch(/ilm_savant_cost_usd_total\s+0\.012300/);
    expect(metrics).toContain('ilm_savant_tokens_total{kind="input"} 100000');
    expect(metrics).toContain('ilm_savant_tokens_total{kind="cached"} 90000');
    expect(metrics).toContain('ilm_savant_passages_read_total 2200');
    expect(metrics).toMatch(/ilm_savant_budget_cap_usd\s+[\d.]+/);
    expect(metrics).toMatch(/ilm_savant_spend_today_usd\s+0\.012300/);
  });
});

describe('Laya observability', () => {
  beforeEach(() => {
    resetLayaMetricsForTests();
  });

  it('exposes the enabled gauge, outcomes, cost, and circuit state', () => {
    setLayaEnabled(1);
    recordLayaCall('success', 0.02);
    recordLayaCall('error', 0);
    recordLayaCall('cache_hit', 0);

    const lines: string[] = [];
    renderLayaMetrics(lines);
    const metrics = lines.join('\n');
    expect(metrics).toContain('ilm_laya_enabled 1');
    expect(metrics).toContain('ilm_laya_calls_total{outcome="success"} 1');
    expect(metrics).toContain('ilm_laya_calls_total{outcome="error"} 1');
    expect(metrics).toContain('ilm_laya_calls_total{outcome="cache_hit"} 1');
    expect(metrics).toMatch(/ilm_laya_cost_usd_total\s+0\.020000/);
    expect(metrics).toContain('ilm_laya_circuit_state 0');
  });
});