import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: {
    books: vi.fn(async () => ({ textId: 'quran', books: [], total: 0 })),
  },
}));

import type { BookMetadata, TextId } from '@ilm/shared';

import { findReadingText, resolveReadingJump } from './reading-jump';

function book(textId: TextId, id: string, name: string, chapterCount: number): BookMetadata {
  return {
    textId,
    id,
    name,
    nameOriginal: '',
    chapterCount,
    verseCount: chapterCount,
    order: Number(id),
    testament: undefined,
    category: 'hadith',
    description: '',
  };
}

describe('reading jump resolver', () => {
  it('recognizes the corpus names and common aliases', () => {
    expect(findReadingText('Quran')).toBe('quran');
    expect(findReadingText('the old testament')).toBe('ot');
    expect(findReadingText('Genesis')).toBeNull();
    expect(findReadingText('Tao Te Ching')).toBe('tao');
    expect(findReadingText('Sahih al-Bukhari')).toBe('bukhari');
    expect(findReadingText('Sahih Muslim')).toBe('muslim');
  });

  it('opens a named text directly', async () => {
    await expect(resolveReadingJump('Quran')).resolves.toBe('/read?text=quran');
    await expect(resolveReadingJump('')).resolves.toBe('/library');
  });

  it('resolves a book and chapter to the reader', async () => {
    const { api } = await import('@/lib/api');
    vi.mocked(api.books).mockImplementation(async (textId) => {
      if (textId !== 'torah') {
        if (textId === 'bukhari') {
          return {
            textId: 'bukhari',
            books: [book('bukhari', '2', 'Kitāb 2', 50)],
            total: 1,
          };
        }
        return { textId, books: [], total: 0 };
      }
      return {
        textId: 'torah',
        books: [
          {
            textId: 'torah',
            id: 'genesis',
            name: 'Genesis',
            nameOriginal: 'בראשית',
            chapterCount: 50,
            verseCount: 1533,
            order: 1,
            testament: 'torah',
            category: 'torah',
            description: '',
          },
        ],
        total: 1,
      };
    });

    await expect(resolveReadingJump('Genesis 2')).resolves.toBe(
      '/read?text=torah&book=genesis&chapter=2'
    );
    await expect(resolveReadingJump('Bukhari 2:4')).resolves.toBe(
      '/read?text=bukhari&book=2&chapter=4'
    );
    await expect(resolveReadingJump('Sahih al-Bukhari 2')).resolves.toBe(
      '/read?text=bukhari&book=2&chapter=1'
    );
    await expect(resolveReadingJump('Bukhari 2:400')).resolves.toBe(
      '/read?text=bukhari&book=2&chapter=1'
    );
  });
});