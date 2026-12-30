import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/jev-ledger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/jev-ledger')>();
  return {
    ...actual,
    getJevBudgetSnapshot: vi.fn(),
  };
});

vi.mock('../src/services/typesafe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/typesafe')>();
  return {
    ...actual,
    askJev: vi.fn(),
  };
});

import { getJevBudgetSnapshot } from '../src/services/jev-ledger';
import { askJev } from '../src/services/typesafe';
import { weighInput } from '../src/services/weigh';

const budget = vi.mocked(getJevBudgetSnapshot);
const ask = vi.mocked(askJev);

describe('budget-exhausted /api/weigh', () => {
  beforeEach(() => {
    budget.mockResolvedValue({
      spentUsd: 2,
      spentCents: 200,
      limitUsd: 2,
      exhausted: true,
      refused: 126,
      routes: {},
    });
    ask.mockReset();
  });

  it('returns a canonical derived response immediately without Laya or Jev', async () => {
    const started = Date.now();
    const result = await weighInput({ input: 'Is God merciful?', limit: 1 });
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(500);
    expect(result.source).toBe('derived');
    expect(result.method).toBe('derived_lexical_overlap');
    expect(result.provenance).toBe('derived');
    expect(result.traditions).toHaveLength(11);
    expect(ask).not.toHaveBeenCalled();
  });
});
