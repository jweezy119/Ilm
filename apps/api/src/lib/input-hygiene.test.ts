import { describe, expect, it } from 'vitest';
import { cleanSearchQuery, cleanUserText } from './security';

describe('search input hygiene', () => {
  it('rejects control characters', () => {
    expect(() => cleanUserText('mercy\u0000', 100)).toThrowError(/Control characters/);
  });

  it('rejects unpaired surrogates', () => {
    expect(() => cleanUserText('mercy\uD800', 100)).toThrowError(/unpaired surrogate/);
  });

  it('rejects excessive word counts', () => {
    const query = Array.from({ length: 201 }, () => 'word').join(' ');
    expect(() => cleanSearchQuery(query, 2000)).toThrowError(/too many words/);
  });

  it('preserves Arabic/Hebrew diacritics and Indic/CJK marks', () => {
    expect(cleanSearchQuery('  الرحمن   بِسْمِ اللَّهِ  ')).toBe('الرحمن بِسْمِ اللَّهِ');
    expect(cleanSearchQuery('  કર્મ   佛陀  ').normalize('NFD')).toBe('કર્મ 佛陀'.normalize('NFD'));
  });

  it('preserves legitimate bidi marks used by RTL copies', () => {
    expect(cleanSearchQuery('mercy\u200Eful')).toBe('mercy\u200Eful');
    expect(cleanSearchQuery('mercy\u200Fful')).toBe('mercy\u200Fful');
  });
});
