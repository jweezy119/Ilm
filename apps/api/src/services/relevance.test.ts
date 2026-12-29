import { describe, expect, it } from 'vitest';
import type { Passage } from '@ilm/shared';
import { DEFAULT_RELEVANCE_FLOOR, normalizeBm25, passageRelevance, qualifies, relevanceTerms } from './relevance';
import { significantTerms } from './typesafe';
import { matchesAnyReading } from '../lib/script-normalize';

const passage = (translation: string, originalText = ''): Passage =>
  ({ translation, originalText }) as Passage;

describe('script-aware terms', () => {
  it('keeps short Semitic content words and drops short function words', () => {
    const terms = significantTerms('רחם رحمة حق رب של מן في');
    expect(terms.has('רחם')).toBe(true);
    expect(terms.has('رحمة')).toBe(true);
    expect(terms.has('حق')).toBe(true);
    expect(terms.has('رب')).toBe(true);
    expect(terms.has('של')).toBe(false);
    expect(terms.has('מן')).toBe(false);
    expect(terms.has('في')).toBe(false);
  });

  it('uses exact matching for short Semitic terms and prefix/suffix only for longer ones', () => {
    expect(matchesAnyReading('אברהם', 'אב')).toBe(false);
    expect(matchesAnyReading('حقوق', 'حق')).toBe(false);
    expect(matchesAnyReading('الرحمة', 'رحمة')).toBe(true);
    expect(matchesAnyReading('רחמים', 'רחמים')).toBe(true);
  });
});

describe('relevance floor', () => {
  it('maps BM25 into 0-1 rather than using raw scores', () => {
    expect(normalizeBm25(6)).toBeCloseTo(0.5);
    expect(normalizeBm25(0)).toBe(0);
    expect(normalizeBm25(-1)).toBe(0);
    expect(normalizeBm25(100)).toBeCloseTo(100 / 106);
  });
  it('keeps corpus names out of the topical term set', () => {
    expect(relevanceTerms('What does the Quran say about marriage?', 'quran')).toEqual(['marriage']);
  });

  it('silences an off-topic tax query even when one generic word matches', () => {
    const candidate = passage('One may not set a price with a buyer for the future delivery of produce until the market rate is publicized.');
    expect(passageRelevance('What is the tax rate in Ohio?', candidate, 8)).toBeLessThan(DEFAULT_RELEVANCE_FLOOR);
    expect(qualifies('What is the tax rate in Ohio?', candidate, 8, 'quran')).toBe(false);
  });

  it('passes a real one-term scriptural query', () => {
    const candidate = passage('God is merciful to those who repent.');
    expect(passageRelevance('Is God merciful?', candidate, 12, 'quran')).toBeGreaterThanOrEqual(DEFAULT_RELEVANCE_FLOOR);
    expect(qualifies('Is God merciful?', candidate, 12, 'quran')).toBe(true);
  });

  it('passes a real two-term query when both anchors appear', () => {
    const candidate = passage('The Quran teaches that marriage is a covenant of mutual mercy.');
    expect(qualifies('What does the Quran say about marriage?', candidate, 14, 'quran')).toBe(true);
  });

  it('checks the original text for script-language queries', () => {
    const candidate = passage('English paraphrase that never names the term', 'وَالرَّحْمَٰنِ');
    expect(qualifies('الرحمن', candidate, 0, 'quran')).toBe(true);
  });

  it('keeps a semantic paraphrase candidate from being silenced', () => {
    const candidate = passage('The fast is a voluntary abstention from food for a set period.');
    expect(passageRelevance('abstain from food', candidate, 12, 'quran', false)).toBeLessThan(DEFAULT_RELEVANCE_FLOOR);
    expect(passageRelevance('abstain from food', candidate, 12, 'quran', true)).toBeGreaterThanOrEqual(DEFAULT_RELEVANCE_FLOOR);
    expect(qualifies('abstain from food', candidate, 12, 'quran', DEFAULT_RELEVANCE_FLOOR, true)).toBe(true);
  });

  it('uses a normalized 0.75 semantic bypass even with no BM25 overlap', () => {
    const candidate = passage('The fast is a voluntary abstention from food for a set period.');
    expect(passageRelevance('abstain from food', candidate, 0, 'quran', true)).toBeCloseTo(0.75);
  });

  it('keeps Arabic and Hebrew paraphrases at the same semantic floor', () => {
    const arabic = passage('الصوم هو صيام من طعام وشراب لفترة');
    const hebrew = passage('צום הוא הפרה מאוכל ושתייה במשך זמן');
    expect(passageRelevance('الصوم', arabic, 0, 'quran', true)).toBeCloseTo(0.75);
    expect(passageRelevance('צום', hebrew, 0, 'quran', true)).toBeCloseTo(0.75);
  });

  it('does not mark a corpus-only query addressed without a topical term', () => {
    const candidate = passage('The opening of the scripture.');
    expect(passageRelevance('Quran', candidate, 12, 'quran')).toBe(0);
    expect(qualifies('Quran', candidate, 12, 'quran')).toBe(false);
  });

  it('keeps short Semitic content but drops grammar-only terms', () => {
    expect(relevanceTerms('של')).toEqual([]);
    expect(relevanceTerms('من')).toEqual([]);
    expect(relevanceTerms('في')).toEqual([]);
    expect(relevanceTerms('רחמ')).toEqual(['רחמ']);
    expect(relevanceTerms('war tax')).toEqual(['war', 'tax']);
  });
});
