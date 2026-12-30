import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage, SearchQuery } from '@ilm/shared';

const mocks = vi.hoisted(() => ({
  searchPassages: vi.fn(),
  askJev: vi.fn(),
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
    expandQueryTheme: vi.fn(async () => ({
      theme: null,
      confidence: 0,
      source: 'derived' as const,
    })),
  };
});

import { runCrossExamine } from '../src/services/cross-examine';

function passage(textId: Passage['textId'], translation: string): Passage {
  return {
    passageKey: `${textId}:AbsentClaim:1:1`,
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

function candidatesFor(query: string, present?: string) {
  return mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
    const textId = request.filters?.texts?.[0];
    if (textId && textId === present) {
      return {
        results: [
          {
            passage: passage(textId as Passage['textId'], `${query} — ${present} source text`),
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
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.askJev.mockImplementation(async (_state, questions) => {
    const answers: Record<string, unknown> = {};
    for (const question of questions as Array<{ id: string }>) {
      answers[question.id] = { value: 0.9, probabilities: {}, confidence: 1 };
    }
    return { answers, source: 'jev' };
  });
});

describe('cross-examination silence on absent claims', () => {
  it('keeps Dhammapada silent for a Trinity claim while addressing the Quran', async () => {
    candidatesFor('Who is the Trinity?', 'quran');
    const result = await runCrossExamine('Who is the Trinity?');
    const dhammapada = result.resultsByCorpus.dhammapada;
    expect(dhammapada).toBeDefined();
    expect(dhammapada!.verdict).toBe('unaddressed');
    expect(dhammapada!.silentReason).toBe('no_relevant_passages');
    expect(dhammapada!.passages).toHaveLength(0);
    expect(dhammapada!.provenance).toBe('derived');
    expect(dhammapada!.method).toBe('derived_lexical_overlap');

    const quran = result.resultsByCorpus.quran;
    expect(quran).toBeDefined();
    expect(['addressed', 'partial']).toContain(quran!.verdict);
    expect(quran!.source).toBe('jev');
    expect(quran!.provenance).toBe('jev');
    expect(quran!.method).toBe('jev_choice_noul');
    expect(result.source).toBe('jev');
    expect(result.method).toBe('jev_choice_noul');
    expect(result.provenance).toBe('jev');
  });

  it('keeps Tao Te Ching silent for a Jesus claim while addressing the New Testament', async () => {
    candidatesFor('What did Jesus teach about the soul?', 'nt');
    const result = await runCrossExamine('What did Jesus teach about the soul?');
    expect(result.resultsByCorpus.tao!.verdict).toBe('unaddressed');
    expect(result.resultsByCorpus.tao!.silentReason).toBe('no_relevant_passages');
    expect(result.resultsByCorpus.tao!.passages).toHaveLength(0);
    expect(['addressed', 'partial']).toContain(result.resultsByCorpus.nt!.verdict);
    expect(result.resultsByCorpus.nt!.method).toBe('jev_choice_noul');
  });

  it('keeps the Quran silent for a Bhagavad Gita claim while addressing the Gita', async () => {
    candidatesFor("What is the Bhagavad Gita's teaching on duty?", 'gita');
    const result = await runCrossExamine("What is the Bhagavad Gita's teaching on duty?");
    expect(result.resultsByCorpus.quran!.verdict).toBe('unaddressed');
    expect(result.resultsByCorpus.quran!.silentReason).toBe('no_relevant_passages');
    expect(result.resultsByCorpus.quran!.passages).toHaveLength(0);
    expect(['addressed', 'partial']).toContain(result.resultsByCorpus.gita!.verdict);
    expect(result.resultsByCorpus.gita!.method).toBe('jev_choice_noul');
  });

  it('preserves concept provenance on cross-examine passages', async () => {
    mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
      const textId = request.filters?.texts?.[0];
      if (textId === 'quran') {
        return {
          results: [
            {
              passage: passage('quran', 'Dharma is duty and right conduct.'),
              score: 20,
              semanticScore: undefined,
              widenedVia: { kind: 'concept', term: 'duty' },
              matchMode: 'exact',
            },
          ],
        };
      }
      return { results: [] };
    });
    const result = await runCrossExamine('What is the concept of dharma in Hinduism?');
    const quran = result.resultsByCorpus.quran;
    expect(quran).toBeDefined();
    expect(['addressed', 'partial']).toContain(quran!.verdict);
    expect(quran!.passages.length).toBeGreaterThan(0);
    expect(quran!.passages[0]!.widenedVia).toEqual({ kind: 'concept', term: 'duty' });
  });

  it('returns a fully silent matrix for a Guru Granth Sahib claim outside the 11-text corpus', async () => {
    candidatesFor('What does Guru Granth Sahib say about equality?');
    const result = await runCrossExamine('What does Guru Granth Sahib say about equality?');
    expect(Object.keys(result.resultsByCorpus)).toHaveLength(11);
    for (const entry of Object.values(result.resultsByCorpus)) {
      expect(entry.verdict).toBe('unaddressed');
      expect(entry.silentReason).toBe('no_relevant_passages');
      expect(entry.passages).toHaveLength(0);
      expect(entry.provenance).toBe('derived');
      expect(entry.method).toBe('derived_lexical_overlap');
    }
    expect(result.source).toBe('derived');
    expect(result.method).toBe('derived_lexical_overlap');
    expect(result.provenance).toBe('derived');
  });
});
