import { describe, expect, it } from 'vitest';
import {
  detectLexiconScript,
  isLexiconCandidate,
  normalizeArabicWord,
  normalizeChineseWord,
  normalizeEnglishWord,
  normalizeGreekWord,
  normalizeHebrewWord,
  normalizeSanskritWord,
} from '../src/services/lexicon';
import { lookupArchaicEnglish } from '../src/services/english-archaic';
import { findSemiticCognates } from '../src/services/cognates';
import { cleanConcordanceWord, minConcordanceLength } from '../src/services/concordance';
import { fold } from '../src/lib/script-normalize';

describe('normalizeHebrewWord', () => {
  it('strips vowel points so one root is one lookup', () => {
    // Same root, three vocalisations. Without stripping these are three requests
    // and three cache rows for the same word.
    expect(normalizeHebrewWord('חֶסֶד')).toBe(normalizeHebrewWord('חָסֵד'));
    expect(normalizeHebrewWord('וַיֹּאמֶר')).toBe(normalizeHebrewWord('ויאמר'));
  });

  it('strips cantillation accents, which are chanting marks not letters', () => {
    // Genesis 1:1 as it comes back from Sefaria, accents included.
    expect(normalizeHebrewWord('בְּרֵאשִׁ֖ית')).toBe('בראשית');
    expect(normalizeHebrewWord('אֱלֹהִ֑ים')).toBe('אלהים');
  });

  it('treats a maqaf-joined compound as one word', () => {
    // Vowels is one token joined by U+05BE, not two.
    expect(normalizeHebrewWord('עַל־פְּנֵיהֶ֑ם')).toBe('עלפניהם');
  });

  it('leaves an unpointed word alone', () => {
    expect(normalizeHebrewWord('משה')).toBe('משה');
  });
});

describe('isLexiconCandidate', () => {
  it('accepts a pointed Hebrew word', () => {
    expect(isLexiconCandidate('חֶסֶד')).toBe(true);
  });

  it('rejects single letters, which are prefixes and particles', () => {
    // The vav prefix and the bet preposition are the most common tokens in the
    // corpus and no lexicon has them. Rejecting here means they never reach the
    // network at all.
    expect(isLexiconCandidate('וּ')).toBe(false);
    expect(isLexiconCandidate('וַ')).toBe(false);
    expect(isLexiconCandidate('בְּ')).toBe(false);
  });

  it('rejects words with no Hebrew letters', () => {
    expect(isLexiconCandidate('mercy')).toBe(false);
    expect(isLexiconCandidate('رحمة')).toBe(false);
    expect(isLexiconCandidate('λόγος')).toBe(false);
  });
});

describe('multi-script lexicon helpers', () => {
  it('detects Hebrew, Arabic, Greek, Sanskrit, Chinese, and English scripts', () => {
    expect(detectLexiconScript('חֶסֶד')).toBe('hebrew');
    expect(detectLexiconScript('رَحْمَة')).toBe('arabic');
    expect(detectLexiconScript('λόγος')).toBe('greek');
    expect(detectLexiconScript('धर्मः।')).toBe('sanskrit');
    expect(detectLexiconScript('道。')).toBe('chinese');
    expect(detectLexiconScript('mercy,')).toBe('english');
    expect(detectLexiconScript('1234')).toBeNull();
  });

  it('normalizes Arabic, Greek, Sanskrit, Chinese, and English tokens cleanly', () => {
    expect(normalizeArabicWord('بِسْمِ')).toBe('بسم');
    expect(normalizeGreekWord('Λόγος,')).toBe('λόγος');
    expect(normalizeSanskritWord('धर्मः॥')).toBe('धर्मः');
    expect(normalizeSanskritWord('धर्मः॥१-१॥')).toBe('धर्मः');
    expect(normalizeChineseWord('「道」')).toBe('道');
    expect(normalizeEnglishWord('"Charity\'s."')).toBe('charity');
  });

  it('allows single-character CJK tokens in concordance while keeping min length 2 for other scripts', () => {
    expect(cleanConcordanceWord('「道」')).toBe('道');
    expect(minConcordanceLength('道')).toBe(1);
    expect(minConcordanceLength('a')).toBe(2);
    expect(minConcordanceLength('धर्म')).toBe(2);
  });

  it('resolves bundled archaic KJV senses in 0ms', () => {
    const entry = lookupArchaicEnglish('suffer');
    expect(entry).not.toBeNull();
    expect(entry?.senses[0]?.definition).toContain('allow');
  });

  it('finds attested Semitic cognates across Arabic and Hebrew', () => {
    const ar = findSemiticCognates(fold('سَلَامٌ'), 'arabic');
    expect(ar.some((c) => c.hebrewRoot === 'ש-ל-ם')).toBe(true);

    const he = findSemiticCognates(fold('רַחֲמִים'), 'hebrew');
    expect(he.some((c) => c.arabicRoot === 'ر-ح-م')).toBe(true);
  });
});
