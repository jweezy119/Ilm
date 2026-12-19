import { api } from './api';
import { TEXT_IDS } from './utils';
import type { BookMetadata, TextId } from '@ilm/shared';

/**
 * A jump from the landing page into the Reading Room.
 *
 * The landing is a door, not a catalogue: someone typing "Genesis 2" wants a
 * chapter, not a search results page. This resolver deliberately does not call
 * the full-text search. A reference is a location, and locations are resolved
 * against the book lists — which are small, cached, and already in the browser
 * after the first visit — so "Quran 2" opens Al-Baqarah, not a ranked list of
 * verses containing the word "2".
 *
 * A term that names no known book falls back to /library, where the reader can
 * browse rather than being sent to a page that says nothing.
 */
const TEXT_ALIASES: Record<string, TextId> = {
  quran: 'quran',
  'qur’an': 'quran',
  'al-quran': 'quran',
  coran: 'quran',
  torah: 'torah',
  pentateuch: 'torah',
  'torah pentateuch': 'torah',
  talmud: 'talmud',
  'babylonian talmud': 'talmud',
  'old testament': 'ot',
  'hebrew bible': 'ot',
  tanakh: 'ot',
  'new testament': 'nt',
  nt: 'nt',
  enoch: 'enoch',
  'book of enoch': 'enoch',
  '1 enoch': 'enoch',
  gita: 'gita',
  'bhagavad gita': 'gita',
  'bhagavad-gita': 'gita',
  dhammapada: 'dhammapada',
  tao: 'tao',
  'tao te ching': 'tao',
  daodejing: 'tao',
  bukhari: 'bukhari',
  'sahih al-bukhari': 'bukhari',
  'al-bukhari': 'bukhari',
  muslim: 'muslim',
  'sahih muslim': 'muslim',
  'al-muslim': 'muslim',
};

export function findReadingText(term: string): TextId | null {
  const normalized = term
    .trim()
    .toLowerCase()
    .replace(/^(the|book of)\s+/, '')
    .replace(/\s+/g, ' ');
  return TEXT_ALIASES[normalized] ?? null;
}

function chapterFrom(term: string): { bookTerm: string; chapter: number | undefined } {
  const match = term.trim().match(/^(.*?)[\s:]+(\d{1,3})(?::\d{1,3})?$/);
  if (!match) return { bookTerm: term.trim(), chapter: undefined };
  return { bookTerm: match[1].trim(), chapter: Number(match[2]) };
}

function sameText(bookTerm: string, textId: TextId): boolean {
  return findReadingText(bookTerm) === textId;
}

async function findBook(textId: TextId, needle: string): Promise<BookMetadata | null> {
  const normalized = needle.trim().toLowerCase();
  if (!normalized) return null;
  const { books } = await api.books(textId);
  return (
    books.find(
      (book) =>
        book.id.toLowerCase() === normalized ||
        book.name.toLowerCase().includes(normalized) ||
        (book.nameOriginal ?? '').toLowerCase().includes(normalized)
    ) ?? null
  );
}

/**
 * Resolve a jump term to a /read URL.
 *
 * Text names open that text's book picker at chapter one. "Book chapter" opens
 * the book and chapter. A bare number is ambiguous across traditions, so it
 * lands in the library rather than guessing a corpus.
 */
export async function resolveReadingJump(term: string): Promise<string> {
  const trimmed = term.trim();
  if (!trimmed) return '/library';

  const direct = findReadingText(trimmed);
  if (direct) return `/read?text=${direct}`;

  /*
   * Hadith citations are collection:book:hadith, but the reader's URL uses
   * book:chapter. "Bukhari 2:4" means Kitab 2, hadith 4 — not a book named
   * "Bukhari 2". Handle that shape before the generic book/chapter split so a
   * hadith reference does not fall through to the text picker.
   */
  const hadithReference = trimmed.match(
    /^(sahih al-bukhari|sahih muslim|bukhari|muslim)\s+(\d{1,3})(?::(\d{1,3}))?$/i
  );
  if (hadithReference) {
    const id = findReadingText(hadithReference[1]);
    if (id) {
      const { books } = await api.books(id);
      const book = books.find((item) => item.id === String(Number(hadithReference[2])));
      if (book) {
        const requestedChapter = hadithReference[3] ? Number(hadithReference[3]) : 1;
        const chapter = requestedChapter <= book.chapterCount ? requestedChapter : 1;
        return `/read?text=${id}&book=${book.id}&chapter=${chapter}`;
      }
    }
  }

  const { bookTerm, chapter } = chapterFrom(trimmed);
  const textId = findReadingText(bookTerm) ?? findReadingText(trimmed);

  if (textId && !bookTerm) return `/read?text=${textId}`;

  if (textId && chapter && sameText(bookTerm, textId)) {
    if (textId === 'quran') {
      const { books } = await api.books('quran');
      const surah = books.find((book) => book.id === String(chapter));
      if (surah) return `/read?text=quran&book=${surah.id}&chapter=${chapter}`;
    }
    // Other corpora do not use the chapter number as a book id. Without a book
    // name there is no honest destination; the text picker is the useful one.
    return `/read?text=${textId}`;
  }

  if (textId) {
    const book = await findBook(textId, bookTerm);
    if (book) {
      const targetChapter = chapter && chapter <= book.chapterCount ? chapter : 1;
      return `/read?text=${textId}&book=${encodeURIComponent(book.id)}&chapter=${targetChapter}`;
    }
  }

  // A bare book name may belong to a different corpus. Search the indexed
  // texts in order and stop at the first honest match.
  for (const id of TEXT_IDS) {
    const book = await findBook(id, bookTerm);
    if (book) {
      const targetChapter = chapter && chapter <= book.chapterCount ? chapter : 1;
      return `/read?text=${id}&book=${encodeURIComponent(book.id)}&chapter=${targetChapter}`;
    }
  }

  return '/library';
}