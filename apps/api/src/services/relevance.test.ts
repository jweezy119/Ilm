import { describe, expect, it } from 'vitest';
import type { Passage } from '@ilm/shared';
import { DEFAULT_RELEVANCE_FLOOR, normalizeBm25, passageRelevance, qualifies, relevanceTerms } from './relevance';
import { significantTerms } from './typesafe';
import { matchesAnyReading } from '../lib/script-normalize';
import { CONCEPT_MAP_VERSION, conceptualExpansionForQuery } from './concept-map';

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
    expect(passageRelevance('abstain from food', candidate, 12, 'quran', true)).toBeGreaterThanOrEqual(0.60);
    expect(qualifies('abstain from food', candidate, 12, 'quran', DEFAULT_RELEVANCE_FLOOR, true)).toBe(true);
  });

  it('uses a calibrated 0.60 semantic bypass even with no BM25 overlap', () => {
    const candidate = passage('The fast is a voluntary abstention from food for a set period.');
    expect(passageRelevance('abstain from food', candidate, 0, 'quran', true, 0.60)).toBeCloseTo(0.60);
    expect(passageRelevance('abstain from food', candidate, 0, 'quran', true, 0.55)).toBeCloseTo(0.60);
    expect(passageRelevance('abstain from food', candidate, 0, 'quran', true, 0.50)).toBeLessThan(DEFAULT_RELEVANCE_FLOOR);
    expect(passageRelevance('abstain from food', candidate, 0, 'quran', true, 0.62)).toBeCloseTo(0.62);
  });

  it('passes a semantic paraphrase when its normalized score clears 0.55-0.65', () => {
    const candidate = passage('The fast is a voluntary abstention from food for a set period.');
    expect(qualifies('abstain from food', candidate, 0, 'quran', DEFAULT_RELEVANCE_FLOOR, true, 0.55)).toBe(true);
    expect(qualifies('abstain from food', candidate, 0, 'quran', DEFAULT_RELEVANCE_FLOOR, true, 0.54)).toBe(false);
  });

  it('keeps Arabic and Hebrew paraphrases at the calibrated semantic floor', () => {
    const arabic = passage('الصوم هو صيام من طعام وشراب لفترة');
    const hebrew = passage('צום הוא הפרה מאוכל ושתייה במשך זמן');
    expect(passageRelevance('الصوم', arabic, 0, 'quran', true, 0.60)).toBeGreaterThanOrEqual(0.60);
    expect(passageRelevance('צום', hebrew, 0, 'quran', true, 0.60)).toBeGreaterThanOrEqual(0.60);
  });

  it('adds versioned conceptual variants without changing displayed text', () => {
    expect(CONCEPT_MAP_VERSION).toMatch(/^concept-map-v/);
    expect(conceptualExpansionForQuery('dharma').terms).toEqual(
      expect.arrayContaining(['dhamma', 'duty', 'righteousness'])
    );
    expect(conceptualExpansionForQuery('compassion').terms).toEqual(
      expect.arrayContaining(['mercy', 'raḥma', 'eleos', 'karuṇā'])
    );
    expect(conceptualExpansionForQuery('mercy').terms).toEqual(
      expect.arrayContaining(['compassion', 'rahma', 'eleos'])
    );
    expect(conceptualExpansionForQuery('repentance').terms).toEqual(
      expect.arrayContaining(['metanoia', 'tawba'])
    );
    expect(conceptualExpansionForQuery('רחמים').terms).toEqual(
      expect.arrayContaining(['mercy', 'compassion'])
    );
    expect(conceptualExpansionForQuery('رحمة').terms).toEqual(
      expect.arrayContaining(['mercy', 'compassion'])
    );
  });

  it('passes a dharma candidate through duty/righteousness variants', () => {
    const candidate = passage('The concept of dharma in Hinduism is duty, right conduct, and cosmic order.');
    expect(passageRelevance('dharma', candidate, 0)).toBeCloseTo(0.65);
    expect(qualifies('dharma', candidate, 0)).toBe(true);
    expect(qualifies('dhamma', candidate, 0)).toBe(true);
    expect(qualifies('duty', candidate, 0)).toBe(true);
    expect(qualifies('righteousness', candidate, 0)).toBe(true);
  });

  it('passes a compassion candidate through mercy/rahma/eleos/karuna variants', () => {
    const candidate = passage('The Lord is rahma and eleos toward the suffering.');
    expect(passageRelevance('compassion', candidate, 0)).toBeCloseTo(0.65);
    expect(qualifies('compassion', candidate, 0)).toBe(true);
    expect(qualifies('mercy', candidate, 0)).toBe(true);
    expect(qualifies('karuṇā', candidate, 0)).toBe(true);
  });

  it('keeps off-topic silence with a semantic candidate that lacks a concept anchor', () => {
    const candidate = passage('The state collects revenue from purchases and income.');
    expect(qualifies('What is the tax rate in Ohio?', candidate, 10, 'quran', DEFAULT_RELEVANCE_FLOOR, true, 0.9)).toBe(false);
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
