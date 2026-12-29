import { describe, expect, it } from 'vitest';
import { judgeBudget, publicJevBudgetSnapshot, routeBudgetAvailable } from './jev-ledger';

describe('public budget view', () => {
  it('exposes only exhaustion and refusal counts', () => {
    expect(Object.keys(publicJevBudgetSnapshot(judgeBudget())).sort()).toEqual(['exhausted', 'refused']);
  });
});

describe('per-route Jev sub-cap', () => {
  it('allows a route below its daily sub-cap', () => {
    expect(routeBudgetAvailable(40, 9, 50)).toBe(true);
  });

  it('blocks a route that would cross its daily sub-cap', () => {
    expect(routeBudgetAvailable(42, 9, 50)).toBe(false);
  });

  it('disables the route cap when the operator sets it to zero', () => {
    expect(routeBudgetAvailable(10_000, 10_000, 0)).toBe(true);
  });
});
