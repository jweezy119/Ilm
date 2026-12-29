import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The benchmark must exercise the compact engine, not the default Postgres
// engine. vi.hoisted runs before the test file's imports are evaluated.
vi.hoisted(() => {
  process.env.SEARCH_ENGINE = 'compact';
});
import type { Passage, TextId } from '@ilm/shared';
import { CompactBm25Index } from '../src/search/compact-bm25';
import { setCompactIndexForTests } from '../src/search/compact';
import { runFullText } from '../src/services/search';
import { searchCache } from '../src/lib/corpus-cache';
import { passageRelevance, relevanceFloor } from '../src/services/relevance';

const TEXTS: TextId[] = ['quran', 'torah', 'talmud', 'ot', 'nt', 'bukhari', 'dhammapada', 'enoch', 'gita', 'muslim', 'tao'];
const OFF_TOPIC = [
  'What are the Ohio tax rates?',
  'What is the stock market price?',
];
const REAL = [
  'Is God merciful?',
  'What does the Quran say about marriage?',
  'What did Jesus say about love?',
  'What is fasting in Islam?',
  'What is the concept of dharma in Hinduism?',
  'What does the Torah say about justice?',
  'What is the meaning of compassion?',
  'What does the Talmud say about charity?',
];

const THEMES: Array<{ terms: string[]; passage: string }> = [
  { terms: ['mercy', 'merciful'], passage: 'God is merciful to those who repent and show mercy.' },
  { terms: ['marriage', 'married'], passage: 'Marriage is a covenant of mutual fidelity and mercy.' },
  { terms: ['love', 'loved'], passage: 'Jesus taught love for your neighbor, with mercy and justice.' },
  { terms: ['fast', 'fasting'], passage: 'Fasting in Islam is a disciplined abstention from food for a set period.' },
  { terms: ['justice', 'just'], passage: 'Justice is giving each person what is right and fair.' },
  { terms: ['charity', 'generous'], passage: 'Charity and generosity feed the poor and the stranger.' },
  { terms: ['dharma', 'duty'], passage: 'The concept of dharma in Hinduism is duty, right conduct, and cosmic order.' },
  { terms: ['compassion', 'kind'], passage: 'The meaning of compassion is kindness to the suffering and the stranger.' },
];

function doc(textId: TextId, index: number, translation: string, themes: string[]): any {
  return {
    passageKey: `${textId}:Bench:1:${index}`,
    textId,
    book: 'Bench',
    chapter: 1,
    verse: index,
    translation,
    originalText: '',
    language: 'en',
    verseOrder: index,
    themes,
    density: 0.5,
  };
}

function buildIndex(): CompactBm25Index {
  const docs: any[] = [];
  for (const textId of TEXTS) {
    let i = 0;
    for (const theme of THEMES) {
      docs.push(doc(textId, i++, theme.passage, theme.terms));
    }
    docs.push(doc(textId, i++, 'A market tax is set by the government and applies to sales and income.', ['tax', 'market']));
    docs.push(doc(textId, i++, 'A stock moves with demand, supply, and investor sentiment.', ['stock', 'market']));
  }
  return new CompactBm25Index(docs);
}

function classify(query: string, textId: TextId, hits: Array<{ document: any; score: number; matchedIn?: string }>) {
  if (hits.length === 0) return { bucket: 'silent', reason: 'no_passages_returned' as const };
  const qualified = hits.some((hit) =>
    passageRelevance(
      query,
      hit.document as unknown as Passage,
      hit.score,
      textId,
      hit.matchedIn === 'semantic'
    ) >= relevanceFloor()
  );
  return qualified
    ? { bucket: 'addressed_or_partial', reason: 'floor_pass' as const }
    : { bucket: 'silent', reason: 'no_relevant_passages' as const };
}

describe('relevance benchmark: 10 queries x 11 corpora', () => {
  beforeAll(() => {
    searchCache.clear?.();
    setCompactIndexForTests(buildIndex(), null);
  });
  afterAll(() => {
    setCompactIndexForTests(null, null);
  });

  it('returns 110 rows, off-topic silent, and real queries not silenced', async () => {
    const rows: Array<{ query: string; textId: TextId; bucket: string; reason: string }> = [];
    for (const query of [...OFF_TOPIC, ...REAL]) {
      for (const textId of TEXTS) {
        const result = await runFullText(query, {
          query,
          limit: 5,
          offset: 0,
          includeScores: true,
          semantic: false,
          expand: false,
          filters: { texts: [textId] },
        });
        const row = classify(query, textId, result.hits as any);
        rows.push({ query, textId, bucket: row.bucket, reason: row.reason });
      }
    }

    expect(rows).toHaveLength(110);
    for (const query of [...OFF_TOPIC, ...REAL]) {
      expect(rows.filter((row) => row.query === query)).toHaveLength(11);
    }
    for (const query of OFF_TOPIC) {
      expect(rows.filter((row) => row.query === query).every((row) => row.bucket === 'silent')).toBe(true);
      // An off-topic query may retrieve zero raw rows (no_passages_returned)
      // or retrieve rows that all clear the floor failure (no_relevant_passages).
      // Either is honest silence; it must not be addressed/partial.
      expect(rows.filter((row) => row.query === query).every((row) => ['no_relevant_passages', 'no_passages_returned'].includes(row.reason))).toBe(true);
    }
    for (const query of REAL) {
      expect(rows.some((row) => row.query === query && row.bucket === 'addressed_or_partial')).toBe(true);
    }
    // Stubbed verdict: the floor decides silence; a qualified row is treated as
    // addressed/partial. No Jev/Laya provider or ledger is called in this test.
    expect(rows.filter((row) => row.bucket === 'addressed_or_partial').length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.bucket === 'silent').length).toBe(22);
    const summary = rows.reduce<Record<string, number>>((acc, row) => {
      acc[row.query] = (acc[row.query] ?? 0) + 1;
      return acc;
    }, {});
    console.log('RELEVANCE_BENCHMARK', JSON.stringify({
      rows: rows.length,
      silent: rows.filter((row) => row.bucket === 'silent').length,
      addressedOrPartial: rows.filter((row) => row.bucket === 'addressed_or_partial').length,
      perQuery: summary,
    }));
  });
});
