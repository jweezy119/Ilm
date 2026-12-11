import { describe, expect, it } from 'vitest';
import { diffQuoteTokens } from '@ilm/shared';
import { extractCitationsFromText } from '../src/services/audit';

describe('extractCitationsFromText', () => {
  it('extracts multi-tradition citations and pairs adjacent quotes before or after the citation', () => {
    const sample = [
      'As Quran 2:255 declares, "Allah - there is no deity except Him, the Ever-Living."',
      'Similarly, "Love your enemies and pray for those who persecute you" (Matthew 5:44).',
      'In Bhagavad Gita 2:47 we read, "You have a right to action alone, never to its fruits."',
      'Compare Tao Te Ching 1 and Dhammapada 1:5 as well as torah:Genesis:1:1.',
    ].join('\n');

    const { extracted, truncated } = extractCitationsFromText(sample);
    expect(truncated).toBe(false);

    const byNorm = new Map(extracted.map((e) => [e.normalizedCitation, e]));
    expect(byNorm.get('Quran 2:255')?.claimedQuote).toBe(
      'Allah - there is no deity except Him, the Ever-Living.'
    );
    expect(byNorm.get('Matthew 5:44')?.claimedQuote).toBe(
      'Love your enemies and pray for those who persecute you'
    );
    expect(byNorm.get('Bhagavad Gita 2:47')?.claimedQuote).toBe(
      'You have a right to action alone, never to its fruits.'
    );
    expect(byNorm.has('Tao Te Ching 1')).toBe(true);
    expect(byNorm.has('Dhammapada 1:5')).toBe(true);
    expect(byNorm.has('torah:Genesis:1:1')).toBe(true);
  });

  it('extracts verse ranges across Quran, Bible, and Bhagavad Gita', () => {
    const sample =
      'Read John 3:16-17 alongside Quran 2:255–257 and Bhagavad Gita 2:47-48.';
    const { extracted } = extractCitationsFromText(sample);
    const norms = extracted.map((e) => e.normalizedCitation);
    expect(norms).toContain('John 3:16-17');
    expect(norms).toContain('Quran 2:255-257');
    expect(norms).toContain('Bhagavad Gita 2:47-48');
  });

  it('extracts Arabic Quran citations with Western and Arabic-Indic numerals', () => {
    const sample =
      'جاء في سورة البقرة ٢:٢٥٥ «الله لا إله إلا هو الحي القيوم» وكذلك في القرآن 1:1-7 وأيضاً الفاتحة 1:2.';
    const { extracted } = extractCitationsFromText(sample);
    const byNorm = new Map(extracted.map((e) => [e.normalizedCitation, e]));
    expect(byNorm.has('Quran 2:255')).toBe(true);
    expect(byNorm.get('Quran 2:255')?.claimedQuote).toBe('الله لا إله إلا هو الحي القيوم');
    expect(byNorm.has('Quran 1:1-7')).toBe(true);
    expect(byNorm.has('Quran 1:2')).toBe(true);
  });

  it('extracts Hebrew Torah and Tanakh citations with optional proclitic prefix and ranges', () => {
    const sample =
      'כמו שכתוב בבראשית 1:1 ״בראשית ברא אלהים את השמים ואת הארץ״ וכן בתהילים 23:1-3 ובשמות 20:1.';
    const { extracted } = extractCitationsFromText(sample);
    const byNorm = new Map(extracted.map((e) => [e.normalizedCitation, e]));
    expect(byNorm.has('Genesis 1:1')).toBe(true);
    expect(byNorm.get('Genesis 1:1')?.claimedQuote).toBe('בראשית ברא אלהים את השמים ואת הארץ');
    expect(byNorm.has('Psalms 23:1-3')).toBe(true);
    expect(byNorm.has('Exodus 20:1')).toBe(true);
  });

  it('ignores non-scripture colons like timestamps and ratios', () => {
    const prose = 'The meeting starts at Time 3:15 pm with a Ratio 2:1 split and Score 10:4.';
    const { extracted } = extractCitationsFromText(prose);
    expect(extracted).toHaveLength(0);
  });

  it('deduplicates repeated identical citation + quote pairs', () => {
    const repeated = 'See John 3:16 and again John 3:16 in the same paragraph.';
    const { extracted } = extractCitationsFromText(repeated);
    expect(extracted).toHaveLength(1);
    expect(extracted[0]?.normalizedCitation).toBe('John 3:16');
  });
});

describe('diffQuoteTokens', () => {
  it('marks matching words as matched and altered words as unmatched while preserving spacing', () => {
    const tokens = diffQuoteTokens(
      'In the beginning God created the stars.',
      'In the beginning God created the heaven and the earth.'
    );
    expect(tokens.map((t) => t.text).join('')).toBe('In the beginning God created the stars.');
    const wordMap = new Map(tokens.filter((t) => t.isWord).map((t) => [t.text, t.matched]));
    expect(wordMap.get('beginning')).toBe(true);
    expect(wordMap.get('created')).toBe(true);
    expect(wordMap.get('stars.')).toBe(false);
  });
});
