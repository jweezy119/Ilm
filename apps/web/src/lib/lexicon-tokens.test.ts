import { describe, expect, it } from 'vitest';
import { tokenizeLookupableText } from './lexicon-tokens';

describe('tokenizeLookupableText', () => {
  it('splits unspaced Classical Chinese into individual clickable ideographs and plain punctuation', () => {
    const tokens = tokenizeLookupableText('道可道，非常道。');
    expect(tokens).toEqual([
      { text: '道', clickable: true },
      { text: '可', clickable: true },
      { text: '道', clickable: true },
      { text: '，', clickable: false },
      { text: '非', clickable: true },
      { text: '常', clickable: true },
      { text: '道', clickable: true },
      { text: '。', clickable: false },
    ]);
  });

  it('keeps Devanagari dandas and verse numerals non-clickable while preserving Sanskrit words', () => {
    const tokens = tokenizeLookupableText('धर्मक्षेत्रे कुरुक्षेत्रे॥१-१॥');
    expect(tokens).toEqual([
      { text: 'धर्मक्षेत्रे', clickable: true },
      { text: ' ', clickable: false },
      { text: 'कुरुक्षेत्रे', clickable: true },
      { text: '॥१-१॥', clickable: false },
    ]);
  });

  it('preserves whitespace-delimited tokenization for Hebrew, Arabic, Greek, and English', () => {
    expect(tokenizeLookupableText('בְּרֵאשִׁית בָּרָא')).toEqual([
      { text: 'בְּרֵאשִׁית', clickable: true },
      { text: ' ', clickable: false },
      { text: 'בָּרָא', clickable: true },
    ]);
    expect(tokenizeLookupableText('In the beginning')).toEqual([
      { text: 'In', clickable: true },
      { text: ' ', clickable: false },
      { text: 'the', clickable: true },
      { text: ' ', clickable: false },
      { text: 'beginning', clickable: true },
    ]);
  });
});
