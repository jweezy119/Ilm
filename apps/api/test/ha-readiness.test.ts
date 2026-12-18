import { afterEach, describe, expect, it } from 'vitest';
import { expectedApiInstances, getHaReadiness } from '../src/services/ha-readiness';

describe('HA readiness', () => {
  const original = process.env.EXPECTED_API_INSTANCES;

  afterEach(() => {
    if (original === undefined) delete process.env.EXPECTED_API_INSTANCES;
    else process.env.EXPECTED_API_INSTANCES = original;
  });

  it('is ready for a single API instance', () => {
    const readiness = getHaReadiness(1);
    expect(readiness.ready).toBe(true);
    expect(readiness.blockers).toEqual([]);
  });

  it('reports the per-process blockers for multiple instances', () => {
    const readiness = getHaReadiness(2);
    expect(readiness.ready).toBe(false);
    expect(readiness.expectedApiInstances).toBe(2);
    expect(readiness.blockers).toHaveLength(3);
    expect(readiness.blockers.join(' ')).toContain('Savant and judge budgets');
    expect(readiness.blockers.join(' ')).toContain('License verification');
    expect(readiness.blockers.join(' ')).toContain('Admin login rate limiting');
  });

  it('falls back to one instance for an invalid expected count', () => {
    process.env.EXPECTED_API_INSTANCES = '0';
    expect(expectedApiInstances()).toBe(1);
  });
});