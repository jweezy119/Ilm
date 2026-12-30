import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage, SearchQuery } from '@ilm/shared';

const mocks = vi.hoisted(() => ({
  searchPassages: vi.fn(),
  askJev: vi.fn(),
  expandQueryTheme: vi.fn(),
}));

vi.mock('../src/services/search', () => ({ searchPassages: mocks.searchPassages }));
vi.mock('../src/services/passage', () => ({
  getPassagesByKeys: vi.fn(async () => []),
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

import { runCrossExamine } from '../src/services/cross-examine';

function passage(textId: Passage['textId'], translation: string): Passage {
  return {
    passageKey: `${textId}:Parity:1:1`,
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
  mocks.expandQueryTheme.mockResolvedValue({
    theme: 'righteousness',
    confidence: 0.9,
    source: 'jev',
  });
  mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
    const textId = request.filters?.texts?.[0];
    // The full query does not hit Torah, but the theme term "duty" does.
    if (textId === 'torah') {
      return request.query === 'dharma'
        ? { results: [] }
        : {
            results: [
              {
                passage: passage('torah', 'Duty is right conduct.'),
                score: 20,
                semanticScore: undefined,
                widenedVia: undefined,
                matchMode: 'exact',
              },
            ],
          };
    }
    return { results: [] };
  });
  mocks.askJev.mockImplementation(async (_state, questions) => {
    const answers: Record<string, unknown> = {};
    for (const question of questions as Array<{ id: string }>) {
      answers[question.id] = { value: 0.9, probabilities: {}, confidence: 1 };
    }
    return { answers, source: 'jev' };
  });
});

describe('cross-examine/weigh retrieval parity', () => {
  it('uses theme/per-term candidates, not full-query-only recall', async () => {
    const result = await runCrossExamine('dharma');
    const torah = result.resultsByCorpus.torah;
    expect(torah).toBeDefined();
    expect(['addressed', 'partial']).toContain(torah!.verdict);
    expect(torah!.passages.length).toBeGreaterThan(0);
    expect(torah!.source).toBe('jev');
  });

  it('covers the multi-text Islam tradition for dharma', async () => {
    mocks.expandQueryTheme.mockResolvedValue({
      theme: 'righteousness',
      confidence: 0.9,
      source: 'jev',
    });
    mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
      const textId = request.filters?.texts?.[0];
      if (!['quran', 'bukhari', 'muslim', 'torah'].includes(textId as string)) {
        return { results: [] };
      }
      return request.query === 'dharma'
        ? { results: [] }
        : {
            results: [
              {
                passage: passage(textId as Passage['textId'], 'Duty is right conduct.'),
                score: 20,
                semanticScore: undefined,
                widenedVia: undefined,
                matchMode: 'exact',
              },
            ],
          };
    });
    const result = await runCrossExamine('dharma');
    for (const textId of ['quran', 'bukhari', 'muslim', 'torah'] as const) {
      const entry = result.resultsByCorpus[textId];
      expect(entry).toBeDefined();
      expect(['addressed', 'partial']).toContain(entry!.verdict);
      expect(entry!.passages.length).toBeGreaterThan(0);
    }
  });

  it('does the same for compassion', async () => {
    mocks.expandQueryTheme.mockResolvedValue({
      theme: 'compassion',
      confidence: 0.9,
      source: 'jev',
    });
    mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
      const textId = request.filters?.texts?.[0];
      if (textId === 'torah') {
        return request.query === 'compassion'
          ? { results: [] }
          : {
              results: [
                {
                  passage: passage('torah', 'Compassion means kindness.'),
                  score: 20,
                  semanticScore: undefined,
                  widenedVia: undefined,
                  matchMode: 'exact',
                },
              ],
            };
      }
      return { results: [] };
    });
    const result = await runCrossExamine('compassion');
    const torah = result.resultsByCorpus.torah;
    expect(torah).toBeDefined();
    expect(['addressed', 'partial']).toContain(torah!.verdict);
    expect(torah!.passages.length).toBeGreaterThan(0);
  });

  it('keeps an off-topic Ohio tax query from being falsely addressed', async () => {
    mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
      const textId = request.filters?.texts?.[0];
      return {
        results: [
          {
            passage: passage(textId as Passage['textId'], 'Ohio sales tax rate is 7 percent.'),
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
        answers[question.id] = { value: 0, probabilities: {}, confidence: 1 };
      }
      return { answers, source: 'jev' };
    });
    const result = await runCrossExamine('Ohio tax rates');
    for (const entry of Object.values(result.resultsByCorpus)) {
      expect(entry.verdict).toBe('unaddressed');
    }
    expect(['derived', 'jev']).toContain(result.source);
  });
});
