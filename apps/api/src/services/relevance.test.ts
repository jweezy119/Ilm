import { describe, expect, it } from 'vitest';
import type { Passage } from '@ilm/shared';
import { DEFAULT_RELEVANCE_FLOOR, passageRelevance, qualifies, relevanceTerms } from './relevance';

const passage = (translation: string, originalText = ''): Passage =>
  ({ translation, originalText }) as Passage;

describe('relevance floor', () => {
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
});
