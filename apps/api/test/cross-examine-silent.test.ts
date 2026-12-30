import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/search', () => ({
  runFullText: vi.fn(async () => ({ hits: [] })),
  searchPassages: vi.fn(async () => ({ results: [] })),
}));
vi.mock('../src/services/passage', () => ({
  getPassagesByKeys: vi.fn(async () => []),
}));
vi.mock('../src/services/typesafe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/typesafe')>();
  return {
    ...actual,
    expandQueryTheme: vi.fn(async () => ({
      theme: null,
      confidence: 0,
      source: 'derived' as const,
    })),
  };
});

import { runCrossExamine } from '../src/services/cross-examine';

describe('cross-examination off-topic silence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a full silent matrix instead of throwing a TDZ error', async () => {
    const result = await runCrossExamine('Ohio tax rates');
    expect(Object.keys(result.resultsByCorpus)).toHaveLength(11);
    for (const entry of Object.values(result.resultsByCorpus)) {
      expect(entry.verdict).toBe('unaddressed');
      expect(entry.silentReason).toBe('no_relevant_passages');
      expect(entry.source).toBe('derived');
      expect(entry.provenance).toBe('derived');
      expect(entry.method).toBe('derived_lexical_overlap');
      expect(entry.passages).toHaveLength(0);
    }
    expect(result.source).toBe('derived');
    expect(result.method).toBe('derived_lexical_overlap');
    expect(result.provenance).toBe('derived');
  });
});
