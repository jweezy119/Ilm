import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.SEARCH_ENGINE = 'compact';
});

import type { TextId } from '@ilm/shared';
import { CompactBm25Index } from '../src/search/compact-bm25';
import { setCompactIndexForTests } from '../src/search/compact';
import { searchPassages } from '../src/services/search';
import { DEFAULT_RELEVANCE_FLOOR, passageRelevance, relevanceFloor } from '../src/services/relevance';

vi.mock('../src/services/passage', () => ({
  getPassagesByKeys: vi.fn(async (keys: string[]) =>
    keys.flatMap((key) => {
      const doc = ALL_DOCS.find((candidate) => candidate.passageKey === key);
      return doc ? [{ ...doc, themes: doc.themes.map((theme) => ({ theme })) }] : [];
    })
  ),
  prisma: { xlingualTerm: { findMany: async () => [] } },
}));

const TEXTS: TextId[] = ['quran', 'torah', 'talmud', 'ot', 'nt', 'bukhari', 'dhammapada', 'enoch', 'gita', 'muslim', 'tao'];

function doc(textId: TextId, index: number, translation: string, themes: string[], originalText = '') {
  return {
    passageKey: `${textId}:Concept:1:${index}`,
    textId,
    book: 'Concept',
    chapter: 1,
    verse: index,
    translation,
    originalText,
    language: 'en',
    verseOrder: index,
    themes,
    density: 0.5,
  };
}

const DOCS = [
  doc('quran', 0, 'The concept of dharma in Hinduism is duty, right conduct, and cosmic order.', ['dharma']),
  doc('quran', 1, 'The Lord is rahma and eleos toward the suffering.', ['mercy']),
  doc('quran', 2, 'Grace is unmerited favor and compassion.', ['grace']),
  doc('quran', 3, 'Repentance is turning away, confessing, and returning.', ['repentance']),
  doc('torah', 0, 'Dharma is duty and righteousness in the world.', ['dharma']),
  doc('torah', 1, 'Mercy and compassion are the covenant attributes.', ['mercy']),
  doc('torah', 2, 'Grace and favor are shown to the humble.', ['grace']),
  doc('torah', 3, 'Repentance and tawba lead to return.', ['repentance']),
  doc('gita', 0, 'Dharma is duty, righteousness, and right conduct.', ['dharma']),
  doc('gita', 1, 'Compassion is mercy and karuna in action.', ['mercy']),
  doc('dhammapada', 0, 'Dhamma is duty and right conduct.', ['dharma']),
  doc('dhammapada', 1, 'Mercy, rahma, and eleos are compassionate.', ['mercy']),
  doc('enoch', 0, 'Grace is unmerited favor.', ['grace']),
  doc('enoch', 1, 'Repentance is turning from sin.', ['repentance']),
  doc('nt', 0, 'Jesus taught mercy, compassion, and grace.', ['mercy', 'grace']),
  doc('nt', 1, 'Repentance is turning away from sin.', ['repentance']),
  doc('tao', 0, 'The way of duty and righteousness.', ['dharma']),
  doc('tao', 1, 'Mercy and compassion are virtues.', ['mercy']),
  doc('bukhari', 0, 'Mercy is rahma and eleos.', ['mercy']),
  doc('muslim', 0, 'Compassion is karuna and kindness.', ['mercy']),
  doc('ot', 0, 'Mercy is rahma and eleos.', ['mercy']),
  doc('talmud', 0, 'Mercy and compassion are covenant attributes.', ['mercy']),
  // A literal-only control: this passage contains no "dharma", so it can only
  // be reached through the curated concept bridge.
  doc('quran', 2000, 'Duty is right conduct.', ['duty']),
];

const CONCEPT_QUERIES = ['dharma', 'dhamma', 'compassion', 'mercy', 'grace', 'repentance', 'רחמים', 'رحمة'] as const;

const CONCEPT_DOC_TEXT: Record<string, string> = {
  dharma: 'Dharma is duty, right conduct, and righteousness.',
  dhamma: 'Dhamma is duty and right conduct.',
  compassion: 'Compassion is mercy and kindness.',
  mercy: 'Mercy is rahma, eleos, and karuna.',
  grace: 'Grace is unmerited favor and compassion.',
  repentance: 'Repentance is turning away, confessing, and returning.',
  'רחמים': 'Mercy is rahma and eleos toward the suffering.',
  'رحمة': 'Mercy and compassion are covenant attributes.',
};

const ALL_DOCS = [
  ...DOCS,
  ...TEXTS.flatMap((textId) =>
    CONCEPT_QUERIES.map((query, index) =>
      doc(textId, 1000 + index, CONCEPT_DOC_TEXT[query] ?? 'Mercy is compassion.', [query])
    )
  ),
];

const index = new CompactBm25Index(ALL_DOCS);

describe('conceptual recall through search', () => {
  beforeAll(() => {
    setCompactIndexForTests(index, null);
  });
  afterAll(() => {
    setCompactIndexForTests(null, null);
  });

  it('finds dharma through dhamma/duty/righteousness variants', async () => {
    for (const query of ['dharma', 'dhamma', 'duty', 'righteousness']) {
      const result = await searchPassages({
        query,
        limit: 5,
        offset: 0,
        includeScores: true,
        semantic: false,
        expand: true,
        conceptualOnly: true,
        filters: { texts: ['quran'] },
      });
      expect(result.results.length, query).toBeGreaterThan(0);
      expect(result.results.some((r) => /duty|righteousness|dharma/i.test(r.passage.translation)), query).toBe(true);
    }
  });

  it('finds compassion through mercy/rahma/eleos/karuna variants', async () => {
    for (const query of ['compassion', 'mercy', 'grace', 'repentance', 'רחמים', 'رحمة']) {
      const result = await searchPassages({
        query,
        limit: 5,
        offset: 0,
        includeScores: true,
        semantic: false,
        expand: true,
        conceptualOnly: true,
        filters: { texts: ['quran'] },
      });
      expect(result.results.length, query).toBeGreaterThan(0);
      expect(
        result.results.some((r) => /mercy|compassion|grace|repentance|rahma|eleos|karuna|charis|favor/i.test(r.passage.translation)),
        query
      ).toBe(true);
    }
  });

  it('finds every conceptual query in all 11 corpora through its variants', async () => {
    for (const query of CONCEPT_QUERIES) {
      for (const textId of TEXTS) {
        const result = await searchPassages({
          query,
          limit: 5,
          offset: 0,
          includeScores: true,
          semantic: false,
          expand: true,
          conceptualOnly: true,
          filters: { texts: [textId] },
        });
        expect(result.results.length, `${query} / ${textId}`).toBeGreaterThan(0);
        expect(
          result.results.some((r) => passageRelevance(query, r.passage, r.score, textId, false) >= relevanceFloor()),
          `${query} / ${textId}`
        ).toBe(true);
        expect(
          result.results.some((r) => /duty|righteousness|mercy|compassion|grace|repentance|rahma|eleos|karuna|favor/i.test(r.passage.translation)),
          `${query} / ${textId}`
        ).toBe(true);
      }
    }
  });

  it('samples dharma/compassion addressed rows with their provenance', async () => {
    const samples = [
      { query: 'dharma', textId: 'quran' as const },
      { query: 'dharma', textId: 'torah' as const },
      { query: 'dharma', textId: 'gita' as const },
      { query: 'compassion', textId: 'quran' as const },
      { query: 'compassion', textId: 'dhammapada' as const },
    ];
    const rows: Array<Record<string, unknown>> = [];
    for (const { query, textId } of samples) {
      const result = await searchPassages({
        query,
        limit: 5,
        offset: 0,
        includeScores: true,
        semantic: false,
        expand: true,
        conceptualOnly: true,
        filters: { texts: [textId] },
      });
      const qualified = result.results
        .map((r) => ({ r, relevance: passageRelevance(query, r.passage, r.score, textId, false) }))
        .filter((x) => x.relevance >= relevanceFloor())
        .sort((a, b) => b.relevance - a.relevance);
      expect(qualified.length, `${query} / ${textId}`).toBeGreaterThan(0);
      const top = qualified[0]!;
      rows.push({
        query,
        textId,
        score: top.r.score,
        relevance: top.relevance,
        via: top.r.widenedVia?.kind ?? 'literal',
        term: top.r.widenedVia?.term,
        translation: top.r.passage.translation,
      });
    }
    console.log('CONCEPT_ROWS', JSON.stringify(rows, null, 2));
    expect(rows).toHaveLength(5);
  });

  it('exposes a concept-only bridge with its provenance and floor', async () => {
    const result = await searchPassages({
      query: 'dharma',
      limit: 5,
      offset: 0,
      includeScores: true,
      semantic: false,
      expand: true,
      conceptualOnly: true,
      filters: { texts: ['quran'] },
    });
    const bridge = result.results.find((r) => r.passage.passageKey === 'quran:Concept:1:2000');
    expect(bridge).toBeDefined();
    expect(bridge!.widenedVia?.kind).toBe('concept');
    expect(bridge!.widenedVia?.term).toBe('duty');
    expect(passageRelevance('dharma', bridge!.passage, bridge!.score, 'quran', false)).toBeGreaterThanOrEqual(relevanceFloor());
  });

  it('keeps off-topic queries from widening into the concept map', async () => {
    const result = await searchPassages({
      query: 'What are the Ohio tax rates?',
      limit: 5,
      offset: 0,
      includeScores: true,
      semantic: false,
      expand: true,
      conceptualOnly: true,
      filters: { texts: ['quran'] },
    });
        // A low-scoring literal hit is not a conceptual widening. The widened
    // list must stay empty for an off-topic query, and the top literal hit must
    // stay below the relevance floor so a downstream judge never sees it.
    expect(result.results.filter((r) => r.widenedVia?.kind === 'concept')).toHaveLength(0);
    if (result.results.length > 0) {
      const top = result.results[0];
      expect(passageRelevance('What are the Ohio tax rates?', top.passage, top.score, 'quran', false)).toBeLessThan(DEFAULT_RELEVANCE_FLOOR);
    }
  });
});