import { describe, expect, it } from 'vitest';
import { buildQuickJumpItems, resolveQuickCitation } from './quick-jump';
import { formatCleanQuote } from '@/components/CopyQuoteButton';

describe('resolveQuickCitation', () => {
  it('resolves Wave 1 world tradition shorthand references', () => {
    expect(resolveQuickCitation('Gita 2:47')).toEqual({
      passageKey: 'gita:bhagavad-gita:2:47',
      label: 'Bhagavad Gita 2:47',
    });
    expect(resolveQuickCitation('Dhammapada 1:5')).toEqual({
      passageKey: 'dhammapada:dhammapada:1:5',
      label: 'Dhammapada 1:5',
    });
    expect(resolveQuickCitation('Tao 1')).toEqual({
      passageKey: 'tao:tao-te-ching:1:1',
      label: 'Tao Te Ching Chapter 1',
    });
  });

  it('resolves Abrahamic citations via @ilm/shared parseCitation', () => {
    const quran = resolveQuickCitation('Quran 2:255');
    expect(quran?.passageKey).toBe('quran:2:1:255');

    const john = resolveQuickCitation('John 3:16');
    expect(john?.passageKey).toBe('nt:John:3:16');
  });

  it('returns null for blank or non-citation text', () => {
    expect(resolveQuickCitation('')).toBeNull();
    expect(resolveQuickCitation('mercy and compassion')).toBeNull();
  });
});

describe('buildQuickJumpItems', () => {
  it('returns default pages and curated journeys on empty query', () => {
    const items = buildQuickJumpItems('');
    expect(items.some((i) => i.href === '/ask')).toBe(true);
    expect(items.some((i) => i.kind === 'journey')).toBe(true);
  });

  it('surfaces direct passage jump first for citations', () => {
    const items = buildQuickJumpItems('Gita 2:47');
    expect(items[0]?.kind).toBe('passage');
    expect(items[0]?.href).toBe('/passage/gita/bhagavad-gita/2/47');
  });

  it('matches tracked figures including cross-tradition aliases', () => {
    const items = buildQuickJumpItems('ibrahim');
    expect(items.some((i) => i.kind === 'figure' && i.href === '/figure/abraham')).toBe(true);
  });

  it('always offers Cross-Examine (/ask) and Search (/) actions for free-text queries', () => {
    const items = buildQuickJumpItems('forgiveness');
    expect(items.some((i) => i.kind === 'ask' && i.href === '/ask?q=forgiveness')).toBe(true);
    expect(items.some((i) => i.kind === 'search' && i.href === '/?q=forgiveness')).toBe(true);
  });
});

describe('formatCleanQuote', () => {
  it('formats a clean quote with reference and canonical passage URL', () => {
    const out = formatCleanQuote(
      {
        passageKey: 'gita:bhagavad-gita:2:47',
        book: 'Bhagavad Gita',
        chapter: 2,
        verse: 47,
        translation: '  You have a right to action alone, never to its fruits.  ',
      },
      'https://ilm-web.fly.dev',
      'en'
    );
    expect(out).toBe(
      '“You have a right to action alone, never to its fruits.” — Bhagavad Gita 2:47\nhttps://ilm-web.fly.dev/en/passage/gita/bhagavad-gita/2/47'
    );
  });
});
