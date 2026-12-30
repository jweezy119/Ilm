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
import { runCrossExamine } from '../src/services/cross-examine';
import { clearVerdictCache } from '../src/services/verdict-cache';

const AGGREGATED_TEXTS: TextId[] = ['quran', 'bukhari', 'muslim', 'torah'];

function passage(textId: TextId, translation: string, widenedVia?: unknown): Passage {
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
    widenedVia,
  } as unknown as Passage;
}

function stubJudge(value: number): void {
  mocks.askJev.mockImplementation(async (_state, questions) => {
    const answers: Record<string, unknown> = {};
    for (const question of questions as Array<{ id: string }>) {
      if (question.id.startsWith('gate_')) {
        answers[question.id] = { value, probabilities: {}, confidence: 1 };
      } else if (question.id.startsWith('s_')) {
        answers[question.id] = {
          choice: 'supports',
          probabilities: { supports: value },
          confidence: 1,
        };
      } else {
        answers[question.id] = { value, probabilities: {}, confidence: 1 };
      }
    }
    return { answers, source: 'jev' };
  });
}

function stubSearch(query: 'dharma' | 'compassion'): void {
  mocks.expandQueryTheme.mockResolvedValue({
    theme: query === 'dharma' ? 'righteousness' : 'compassion',
    confidence: 0.9,
    source: 'jev',
  });
  mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
    const textId = request.filters?.texts?.[0];
    if (!AGGREGATED_TEXTS.includes(textId as TextId)) return { results: [] };
    return {
      results: [
        {
          passage: passage(
            textId as TextId,
            query === 'dharma' ? 'Dharma is duty and right conduct.' : 'Compassion means kindness.',
            { kind: 'concept', term: query === 'dharma' ? 'duty' : 'kindness' }
          ),
          score: 20,
          semanticScore: undefined,
          widenedVia: { kind: 'concept', term: query === 'dharma' ? 'duty' : 'kindness' },
          matchMode: 'exact',
        },
      ],
    };
  });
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
  mocks.getPassagesByKeys.mockResolvedValue([]);
});

describe('per-tradition aggregation parity (stubbed)', () => {
  it('weigh and cross-examine agree for dharma across grouped Islam + torah', async () => {
    stubSearch('dharma');
    stubJudge(0.9);
    const weigh = await weighInput({ input: 'dharma', texts: AGGREGATED_TEXTS, limit: 2 });
    const cross = await runCrossExamine('dharma');

    expect(weigh.traditions).toHaveLength(AGGREGATED_TEXTS.length);
    for (const textId of AGGREGATED_TEXTS) {
      const w = weigh.traditions.find((t) => t.textId === textId);
      const c = cross.resultsByCorpus[textId];
      expect(w).toBeDefined();
      expect(c).toBeDefined();
      expect(w!.verdict).toBe(c!.verdict);
      expect(w!.evidence.map((e) => e.passageKey).sort()).toEqual(
        c!.passages.map((p) => p.passage.passageKey).sort()
      );
      // Weigh evidence intentionally omits widenedVia (shared schema/scope);
      // cross-examine exposes it, and the passage keys must match.
      expect(c!.passages.some((p) => p.widenedVia?.kind === 'concept')).toBe(true);
    }
  });

  it('weigh and cross-examine agree for compassion across grouped Islam + torah', async () => {
    stubSearch('compassion');
    stubJudge(0.9);
    const weigh = await weighInput({ input: 'compassion', texts: AGGREGATED_TEXTS, limit: 2 });
    const cross = await runCrossExamine('compassion');

    for (const textId of AGGREGATED_TEXTS) {
      const w = weigh.traditions.find((t) => t.textId === textId);
      const c = cross.resultsByCorpus[textId];
      expect(w).toBeDefined();
      expect(c).toBeDefined();
      expect(w!.verdict).toBe(c!.verdict);
      expect(w!.evidence.map((e) => e.passageKey).sort()).toEqual(
        c!.passages.map((p) => p.passage.passageKey).sort()
      );
      expect(c!.passages.some((p) => p.widenedVia?.kind === 'concept')).toBe(true);
    }
  });

  it('off-topic Ohio tax has zero addressed on both routes with a non-addressing judge', async () => {
    stubSearch('dharma');
    stubJudge(0);
    mocks.searchPassages.mockImplementation(async (request: SearchQuery) => {
      const textId = request.filters?.texts?.[0];
      if (!AGGREGATED_TEXTS.includes(textId as TextId)) return { results: [] };
      return {
        results: [
          {
            passage: passage(textId as TextId, 'Ohio sales tax rate is 7 percent.'),
            score: 20,
            semanticScore: undefined,
            widenedVia: undefined,
            matchMode: 'exact',
          },
        ],
      };
    });
    const weigh = await weighInput({ input: 'Ohio tax rates', texts: AGGREGATED_TEXTS, limit: 2 });
    const cross = await runCrossExamine('Ohio tax rates');
    expect(weigh.traditions.every((t) => t.verdict === 'unaddressed')).toBe(true);
    expect(Object.values(cross.resultsByCorpus).every((e) => e.verdict === 'unaddressed')).toBe(true);
    expect(weigh.traditions.some((t) => t.verdict === 'addressed')).toBe(false);
    expect(Object.values(cross.resultsByCorpus).some((e) => e.verdict === 'addressed')).toBe(false);
  });
});
