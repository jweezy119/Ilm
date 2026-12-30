import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage, SearchQuery, TextId } from '@ilm/shared';

const mocks = vi.hoisted(() => ({
  askJev: vi.fn(),
  searchPassages: vi.fn(),
  expandQueryTheme: vi.fn(),
  getJevBudgetSnapshot: vi.fn(),
  rememberQueryJudgments: vi.fn(),
  getPassagesByKeys: vi.fn(),
}));

vi.mock('../src/services/jev-ledger', () => ({
  getJevBudgetSnapshot: mocks.getJevBudgetSnapshot,
}));
vi.mock('../src/services/brain', () => ({
  recallQueryMemory: vi.fn(async () => null),
  rememberQueryJudgments: mocks.rememberQueryJudgments,
}));
vi.mock('../src/services/search', () => ({ searchPassages: mocks.searchPassages }));
vi.mock('../src/services/passage', () => ({
  getPassagesByKeys: mocks.getPassagesByKeys,
  prisma: {},
}));
vi.mock('../src/services/typesafe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/typesafe')>();
  return {
    ...actual,
    askJev: mocks.askJev,
    expandQueryTheme: mocks.expandQueryTheme,
  };
});

import { weighInput } from '../src/services/weigh';
import { clearVerdictCache } from '../src/services/verdict-cache';

function passage(textId: Passage['textId'], translation: string): Passage {
  return {
    passageKey: `${textId}:Cache:1:1`,
    textId,
    book: 'Test',
    chapter: 1,
    verse: 1,
    translation,
    originalText: '',
    language: 'en',
    verseOrder: 1,
    themes: [],
    embeddings: [],
    density: 0.5,
  } as unknown as Passage;
}

beforeEach(() => {
  vi.clearAllMocks();
  clearVerdictCache();
  mocks.getJevBudgetSnapshot.mockResolvedValue({
    exhausted: false,
    spentCents: 0,
    limitCents: 200,
    routes: {},
  });
  mocks.expandQueryTheme.mockResolvedValue({
    theme: null,
    confidence: 0,
    source: 'derived',
  });
  mocks.getPassagesByKeys.mockResolvedValue([]);
  mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
    const textId = request.filters?.texts?.[0];
    return {
      results: [
        {
          passage: passage(textId as Passage['textId'], 'God is merciful.'),
          score: 20,
          semanticScore: undefined,
          widenedVia: undefined,
          matchMode: 'exact',
        },
      ],
    };
  });
  mocks.askJev.mockImplementation(async (_state, questions) => {
    const answers: Record<string, unknown> = {};
    for (const question of questions as Array<{ id: string }>) {
      answers[question.id] = { value: 0.9, probabilities: {}, confidence: 1 };
    }
    return { answers, source: 'jev' };
  });
});

describe('shared deterministic weigh cache', () => {
  it('keeps Ohio tax unaddressed in weigh when Jev is forced to 0', async () => {
    mocks.askJev.mockImplementation(async (_state, questions) => {
      const answers: Record<string, unknown> = {};
      for (const question of questions as Array<{ id: string }>) {
        answers[question.id] = { value: 0, probabilities: {}, confidence: 1 };
      }
      return { answers, source: 'jev' };
    });
    const result = await weighInput({ input: 'Ohio tax rates' });
    expect(result.traditions).toHaveLength(11);
    for (const tradition of result.traditions) {
      expect(tradition.verdict).toBe('unaddressed');
    }
    expect(result.traditions.some((t) => t.verdict === 'addressed')).toBe(false);
  });

  it('does not cache a derived fallback, so the next call recomputes', async () => {
    mocks.askJev.mockResolvedValue(null);
    const input = { input: 'Is God merciful?', texts: ['quran', 'nt'] as TextId[], limit: 2 };
    const first = await weighInput(input);
    expect(first.source).toBe('derived');
    const callsAfterFirst = mocks.askJev.mock.calls.length;
    const second = await weighInput(input);
    expect(second.source).toBe('derived');
    expect(mocks.askJev.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('returns a cached weigh response without a second Jev round', async () => {
    const input = { input: 'Is God merciful?', texts: ['quran', 'nt'] as TextId[], limit: 2 };
    const first = await weighInput(input);
    const callsAfterFirst = mocks.askJev.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const second = await weighInput(input);
    expect(second).toEqual(first);
    expect(mocks.askJev.mock.calls.length).toBe(callsAfterFirst);
  });
});
