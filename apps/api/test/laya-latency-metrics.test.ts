import { afterEach, describe, expect, it } from 'vitest';
import { getLayaMetrics, recordLayaCall, resetLayaMetricsForTests } from '../src/services/laya-metrics';

describe('Laya latency percentiles', () => {
  afterEach(() => {
    resetLayaMetricsForTests();
  });

  it('tracks p50/p95 and the sample count without changing the latency sum', () => {
    recordLayaCall('success', 0, 10);
    recordLayaCall('success', 0, 30);
    recordLayaCall('success', 0, 20);

    const metrics = getLayaMetrics();

    expect(metrics.latencyMsSum).toBe(60);
    expect(metrics.latencySamples).toBe(3);
    expect(metrics.latencyP50Ms).toBe(20);
    expect(metrics.latencyP95Ms).toBe(30);
  });

  it('reports no percentiles before any call', () => {
    const metrics = getLayaMetrics();

    expect(metrics.latencySamples).toBe(0);
    expect(metrics.latencyP50Ms).toBeUndefined();
    expect(metrics.latencyP95Ms).toBeUndefined();
  });
});