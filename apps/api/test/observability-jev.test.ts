import { beforeEach, describe, expect, it } from 'vitest';
import {
  appendJevMetrics,
  getJevMetrics,
  recordJevBudgetExhausted,
  recordJevBusy,
  recordJevProviderError,
} from '../src/services/jev-metrics';
import { renderPrometheusMetrics } from '../src/services/observability';

/**
 * The Jev counters exist, but `/metrics` must actually expose them. This test
 * is the contract for alerts built on `ilm_jev_busy_rejections_total`,
 * `ilm_jev_budget_exhausted_total`, and `ilm_jev_provider_errors_total`.
 */
describe('Jev observability metrics', () => {
  beforeEach(() => {
    // Counters are module-level and not reset by the general observability reset.
    // Reset via a small helper is not exposed; use deltas so the test stays valid.
  });

  it('records and exposes busy, budget, and provider rejections', () => {
    const before = getJevMetrics();

    recordJevBusy();
    recordJevBudgetExhausted();
    recordJevProviderError();

    const after = getJevMetrics();
    expect(after.busyRejections).toBe(before.busyRejections + 1);
    expect(after.budgetExhausted).toBe(before.budgetExhausted + 1);
    expect(after.providerErrors).toBe(before.providerErrors + 1);

    const metrics = renderPrometheusMetrics();
    expect(metrics).toContain('ilm_jev_busy_rejections_total');
    expect(metrics).toContain('ilm_jev_budget_exhausted_total');
    expect(metrics).toContain('ilm_jev_provider_errors_total');

    // Exporter-level check: the counters are present in the Prometheus text,
    // not only in the in-memory snapshot.
    expect(metrics).toMatch(/ilm_jev_busy_rejections_total\s+\d+/);
    expect(metrics).toMatch(/ilm_jev_budget_exhausted_total\s+\d+/);
    expect(metrics).toMatch(/ilm_jev_provider_errors_total\s+\d+/);

    // Append helper should add the same exposition to a partial output.
    const lines: string[] = [];
    appendJevMetrics(lines);
    const appended = lines.join('\n');
    expect(appended).toContain('ilm_jev_busy_rejections_total');
    expect(appended).toContain('ilm_jev_budget_exhausted_total');
    expect(appended).toContain('ilm_jev_provider_errors_total');
  });
});