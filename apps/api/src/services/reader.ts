/**
 * Reading a book, rather than searching it.
 *
 * Search answers questions. Reading is the other half of the job, and it was
 * missing: there was a way to see one passage and a way to find passages, and no
 * way to open a book and read it through with its chapter structure, its verse
 * numbers, and a translation of your choosing.
 *
 * One chapter per request, deliberately. The largest book in the corpus is a
 * thousand-odd verses and Psalms is three thousand; a whole book in one response
 * is a few hundred kilobytes of text the reader cannot see yet, and it makes the
 * common case — turning a page — as slow as the rare one. The chapter list comes
 * back with it so navigation does not need a second call.
 *
 * Translations are English for every text in the corpus, which is what a reader
 * arriving at an Aramaic or Hebrew scripture actually wants, and the originals are
 * returned alongside when there is one, so a verse can be read in the language it
 * was written in without leaving the page. The same principles in AGENTS.md apply:
 * boundary-matched words, no guessing at a rendering, and the original named as the
 * source rather than presented as an interpretation.
 */
import { prisma } from '../lib/db';
import { cached, catalogueCache, corpusCache } from '../lib/corpus-cache';
import { getPackStoreIfEnabled } from '../lib/pack-store';
import { getBooks, getPassagesByChapter } from './passage';
import { TEXT_METADATA } from '@ilm/shared/constants';
import type { Passage, TextId } from '@ilm/shared';

export interface ReaderTranslation {
  id: string;
  name: string;
  translator: string | null;
  year: number | null;
  isPrimary: boolean;
}

export interface ReaderVerse {
  passageKey: string;
  chapter: number;
  verse: number;
  /** The English translation, which is what this endpoint is for. */
  text: string;
  /** The verse as written in the source language, when the corpus has one. */
  originalText: string;
  language: string;
  translationId: string;
  translationName: string;
  themes: string[];
}

export interface ReaderChapterSummary {
  chapter: number;
  verseCount: number;
}

export interface BookReading {
  textId: TextId;
  bookId: string;
  bookName: string;
  bookNameOriginal: string | null;
  chapterCount: number;
  verseCount: number;
  /** Neighbours in the corpus's own order, so a reader can turn the page. */
  previous: { bookId: string; name: string } | null;
  next: { bookId: string; name: string } | null;
  chapters: ReaderChapterSummary[];
  translations: ReaderTranslation[];
  translationId: string;
  chapter: number;
  verses: ReaderVerse[];
}

/** English translations available for a text, primary first. */
export async function getReaderTranslations(textId: TextId): Promise<ReaderTranslation[]> {
  const pack = getPackStoreIfEnabled();
  if (pack) {
    // The pack carries one primary English rendering per passage; expose that
    // primary rather than inventing translations the corpus does not have.
    return cached(
      `translations:${textId}`,
      () => {
        const name = TEXT_METADATA[textId]?.englishTranslations[0] ?? textId;
        return Promise.resolve([
          { id: `pack:${textId}:primary`, name, translator: null, year: null, isPrimary: true },
        ]);
      },
      catalogueCache
    );
  }

  // Which translations exist for a corpus is fixed by ingestion, and this is read
  // on every chapter open.
  return cached(
    `translations:${textId}`,
    () =>
      prisma.translation.findMany({
        where: { textId, language: 'english' },
        select: { id: true, name: true, translator: true, year: true, isPrimary: true },
        orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }],
      }),
    catalogueCache
  );
}

/**
 * One chapter of a book, in a chosen English translation.
 *
 * `translationId` is honoured when that translation covers the book and quietly
 * falls back to the primary when it does not. Falling back beats erroring: a
 * reader who picks Koren and opens the Psalms has asked for English, and refusing
 * because one psalm is missing would be pedantry. Which translation was actually
 * used comes back in the response, so the switcher can say so rather than the
 * reader assuming.
 */
/**
 * Per-chapter verse counts for a book, for the chapter picker.
 *
 * Memoised in process for a short window. The underlying `groupBy` is an
 * aggregate over the whole book and its result is a navigation list, so it is
 * the same work for every reader of every chapter. The shared `cached` helper
 * also coalesces simultaneous misses, so a burst of readers opening different
 * chapters in one book does not each run the same aggregate.
 */
async function chapterSummaries(textId: TextId, bookSlug: string): Promise<ReaderChapterSummary[]> {
  const pack = getPackStoreIfEnabled();
  if (pack) return pack.getChapterSummaries(textId, bookSlug);

  return cached(
    `chapter-counts:${textId}:${bookSlug}`,
    async () => {
      const counts = await prisma.passage.groupBy({
        by: ['chapterNum'],
        where: { textId, bookSlug },
        _count: { _all: true },
        orderBy: { chapterNum: 'asc' },
      });
      return counts.map((c) => ({
        chapter: c.chapterNum,
        verseCount: c._count._all,
      }));
    },
    corpusCache
  );
}

export async function getBookReading(
  textId: TextId,
  bookId: string,
  options: { chapter?: number; translationId?: string } = {}
): Promise<BookReading | null> {
  // The book list is cached for an hour and changes only on ingest, so one
  // catalogue read replaces the book row plus two neighbour queries. It also
  // makes the neighbours free: they are adjacent entries in the same order.
  const books = await getBooks(textId);
  const index = books.findIndex((book) => book.id === bookId);
  if (index === -1) return null;
  const book = books[index];
  const previous = index > 0 ? books[index - 1] : null;
  const next = index < books.length - 1 ? books[index + 1] : null;

  const chapter = clampChapter(options.chapter ?? 1, book.chapterCount);
  // Do not silently turn a requested chapter into a different one. A reader who
  // asks for 94 must not be served chapter 78 because the book count is stale or
  // because the chapter was pruned; that is a wrong answer, not a convenient one.
  if (options.chapter !== undefined && chapter !== options.chapter) return null;

  /*
   * The book list is cached for an hour, so opening a chapter needs one
   * catalogue read plus one wave: the translation list, the chapter and its
   * verse counts. They were once awaited in turn, six round trips deep; the
   * catalogue replaced the book row and two neighbour queries, and the wave
   * issues the rest together. Only the verse shaping below needs more than one
   * of them.
   *
   * The chapter goes through the existing loader, not a bespoke query:
   * `getPassagesByChapter` already assembles a passage the way the whole app
   * expects — primary English text, the other translations, the source language,
   * scored themes — so a second implementation would be a second definition of
   * what a passage is, and the two would drift the first time a field was added.
   *
   * It is looked up by bookId, not by name. For all eleven corpora the two
   * happen to be the same string, so the distinction only shows up on the Quran
   * — where a surah's name is "Al-Fatihah" and its slug is "1" — and there it
   * silently returned an empty chapter, which looks exactly like a book with no
   * English translation. Keying on bookId works for all eleven.
   *
   * Chapter counts are memoised: the list is a `groupBy` over every passage in
   * the book, and for the Quran it aggregates 6,236 rows to say how many verses
   * Al-Baqarah has. A wrong count is a wrong verse number, so the window is long
   * enough to serve a reading session and short enough that a re-ingest shows up
   * without a redeploy.
   */
  const pack = getPackStoreIfEnabled();
  const [translations, passages, chapters] = await Promise.all([
    getReaderTranslations(textId),
    pack
      ? pack.getPassagesByChapter(textId, book.id, chapter)
      : getPassagesByChapter(textId, book.id, chapter),
    chapterSummaries(textId, book.id),
  ]);
  if (translations.length === 0) return null;
  if (passages.length === 0) return null;

  const requested = options.translationId
    ? translations.find((t) => t.id === options.translationId)
    : undefined;
  const chosen = requested ?? translations[0];

  /*
   * The chosen translation, per verse, falling back to the primary.
   *
   * Per verse rather than per book: a reader who picks Koren and opens the Psalms
   * has asked for English, and losing the whole chapter because one psalm is
   * missing from that edition would be pedantry. Which translation each verse
   * actually used comes back with it, so the switcher can say so instead of the
   * reader assuming.
   */
  const verses: ReaderVerse[] = passages.map((passage: Passage) => {
    const alternative = passage.alternativeTranslations.find((t) => t.id === chosen.id);
    const useAlternative = Boolean(alternative) && !chosen.isPrimary;
    return {
      passageKey: passage.passageKey,
      chapter: passage.chapter,
      verse: passage.verse,
      text: useAlternative ? alternative!.text : passage.translation,
      originalText: passage.originalText,
      language: passage.metadata.language,
      translationId: useAlternative ? alternative!.id : chosen.id,
      translationName: useAlternative ? alternative!.translator : (passage.primaryTranslationName ?? chosen.translator ?? chosen.name),
      themes: passage.themes.map((t) => t.theme),
    };
  });

  return {
    textId,
    bookId,
    bookName: book.name,
    bookNameOriginal: book.nameOriginal ?? null,
    chapterCount: book.chapterCount || chapters.length,
    verseCount: book.verseCount,
    previous: previous ? { bookId: previous.id, name: previous.name } : null,
    next: next ? { bookId: next.id, name: next.name } : null,
    chapters,
    translations,
    translationId: chosen.id,
    chapter,
    verses,
  };
}

/**
 * Books a text has, with enough detail to choose one.
 *
 * Wraps the existing book list rather than adding a second source of truth, so a
 * newly ingested book appears here without a code change.
 */
export async function getReaderBooks(textId: TextId) {
  return getBooks(textId);
}

/** Re-exported so the route can answer a chapter request without a second import. */
export { getPassagesByChapter };

/**
 * Search within one book.
 *
 * The corpus search already filters by book slug, so this is a thin, validating
 * wrapper: its job is to reject a book that does not exist in this text rather than
 * return nothing, because "no results" and "no such book" are different answers
 * and a reader who typed the wrong name deserves to be told.
 */
export async function resolveBookSlug(textId: TextId, bookId: string): Promise<string | null> {
  const book = await prisma.book.findUnique({
    where: { textId_bookId: { textId, bookId } },
    select: { name: true },
  });
  return book?.name ?? null;
}

function clampChapter(chapter: number, chapterCount: number): number {
  const max = chapterCount > 0 ? chapterCount : 1;
  if (!Number.isFinite(chapter)) return 1;
  return Math.min(max, Math.max(1, Math.floor(chapter)));
}
