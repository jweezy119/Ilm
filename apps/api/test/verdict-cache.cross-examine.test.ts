import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage, SearchQuery } from '@ilm/shared';

const mocks = vi.hoisted(() => ({
  askJev: vi.fn(),
  searchPassages: vi.fn(),
  expandQueryTheme: vi.fn(),
  recallQueryMemory: vi.fn(),
  rememberQueryJudgments: vi.fn(),
  getPassagesByKeys: vi.fn(),
}));

vi.mock('../src/services/search', () => ({ searchPassages: mocks.searchPassages }));
vi.mock('../src/services/passage', () => ({
  getPassagesByKeys: mocks.getPassagesByKeys,
  prisma: {},
}));
vi.mock('../src/services/brain', () => ({
  recallQueryMemory: mocks.recallQueryMemory,
  rememberQueryJudgments: mocks.rememberQueryJudgments,
}));
vi.mock('../src/services/typesafe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/typesafe')>();
  return {
    ...actual,
    askJev: mocks.askJev,
    expandQueryTheme: mocks.expandQueryTheme,
  };
});

import { clearCrossExamineCache, crossExamine } from '../src/services/cross-examine';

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
  clearCrossExamineCache();
  mocks.recallQueryMemory.mockResolvedValue(null);
  mocks.getPassagesByKeys.mockResolvedValue([]);
  mocks.expandQueryTheme.mockResolvedValue({
    theme: null,
    confidence: 0,
    source: 'derived',
  });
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

describe('shared deterministic cross-examine cache', () => {
  it('does not cache a derived fallback, so the next call recomputes', async () => {
    mocks.askJev.mockResolvedValue(null);
    const first = await crossExamine('Is God merciful?');
    expect(first.source).toBe('derived');
    const callsAfterFirst = mocks.askJev.mock.calls.length;
    const second = await crossExamine('Is God merciful?');
    expect(second.source).toBe('derived');
    expect(mocks.askJev.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('returns a cached cross-examination without a second Jev round', async () => {
    const first = await crossExamine('Is God merciful?');
    const callsAfterFirst = mocks.askJev.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const second = await crossExamine('Is God merciful?');
    expect(second).toEqual(first);
    expect(mocks.askJev.mock.calls.length).toBe(callsAfterFirst);
  });
});
