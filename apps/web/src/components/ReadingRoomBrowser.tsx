'use client';

import { useEffect, useMemo, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { BookOpen, ChevronRight, X, ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { resolveReadingJump } from '@/lib/reading-jump';
import { readRecentReadChapters, type RecentReadChapter } from '@/lib/local-cache';
import { TEXT_IDS, getTextLabel } from '@/lib/utils';
import type { BookMetadata, TextId } from '@ilm/shared';

/**
 * The Reading Room browse pane on /library.
 *
 * /library is the saved passages page, but a reader who arrives to read should
 * not have to search for a way in. This pane is the three-step path the task
 * asks for — tradition, book, chapter — and it reuses /read for the actual
 * chapter so there is only one reader to test. It also reports what this device
 * has already opened, which lives in the same Cache Storage entry the reader
 * uses offline, so "Continue reading" cannot promise a chapter that is not there.
 */
export function ReadingRoomBrowser() {
  const t = useTranslations('reading');
  const params = useSearchParams();
  const initialTextParam = params.get('text');
  const initialBookParam = params.get('book');
  const initialTextId: TextId | null =
    initialTextParam && TEXT_IDS.includes(initialTextParam as TextId)
      ? (initialTextParam as TextId)
      : null;

  const [textId, setTextId] = useState<TextId | null>(initialTextId);
  const [bookId, setBookId] = useState<string | null>(initialBookParam);
  const [books, setBooks] = useState<BookMetadata[]>([]);
  const [booksLoading, setBooksLoading] = useState(false);
  const [history, setHistory] = useState<RecentReadChapter[]>([]);
  const [counts, setCounts] = useState<Record<string, { books: number; passages: number }>>({});

  useEffect(() => {
    let cancelled = false;
    void readRecentReadChapters(5)
      .then((items) => {
        if (!cancelled) setHistory(items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void api
      .corpus()
      .then((corpus) => {
        if (cancelled) return;
        const rows: Record<string, { books: number; passages: number }> = {};
        for (const text of corpus.texts) rows[text.textId] = { books: text.bookCount, passages: text.passageCount };
        setCounts(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!textId) {
      setBooks([]);
      setBookId(null);
      return;
    }
    let cancelled = false;
    setBooksLoading(true);
    void api
      .books(textId)
      .then((result) => {
        if (cancelled) return;
        setBooks(result.books);
        if (bookId && !result.books.some((book) => book.id === bookId)) setBookId(null);
      })
      .catch(() => {
        if (!cancelled) setBooks([]);
      })
      .finally(() => {
        if (!cancelled) setBooksLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `bookId` is deliberately absent: changing books must not refetch the book
    // list. Invalid books are cleared by the effect below instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textId]);

  useEffect(() => {
    if (bookId && books.length > 0 && !books.some((book) => book.id === bookId)) setBookId(null);
  }, [bookId, books]);

  const selectedBook = useMemo(() => books.find((book) => book.id === bookId) ?? null, [books, bookId]);
  const count = (textId: TextId) => counts[textId];
  const [jump, setJump] = useState('');
  const [jumpBusy, setJumpBusy] = useState(false);
  const router = useRouter();

  const submitJump = async (event: React.FormEvent) => {
    event.preventDefault();
    const term = jump.trim();
    if (!term || jumpBusy) return;
    setJumpBusy(true);
    try {
      router.push(await resolveReadingJump(term));
    } finally {
      setJumpBusy(false);
    }
  };

  return (
    <section className="mb-8 rounded-2xl border border-line bg-panel/30 p-4 sm:p-6" aria-labelledby="reading-room-browse">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('readingBrowse')}</p>
          <h2 id="reading-room-browse" className="mt-1 text-xl font-medium tracking-tight">
            {t('readingRoomHeading')}
          </h2>
        </div>
        <Link href="/read" className="btn btn-secondary">
          <BookOpen className="h-4 w-4" aria-hidden />
          {t('readingBrowse')}
        </Link>
      </div>

      <form onSubmit={submitJump} className="mt-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="reading-jump" className="sr-only">
            {t('readingJumpLabel')}
          </label>
          <input
            id="reading-jump"
            value={jump}
            onChange={(event) => setJump(event.target.value)}
            placeholder={t('readingJumpPlaceholder')}
            aria-label={t('readingJumpLabel')}
            className="composer-input h-9 min-w-0 flex-1"
          />
          <button
            type="submit"
            disabled={jumpBusy || !jump.trim()}
            className="btn btn-primary inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-40"
          >
            {t('readingJumpSubmit')}
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
          </button>
        </div>
        <p className="mt-1 text-[11px] text-fg-faint">{t('readingJumpHint')}</p>
      </form>

      {history.length > 0 ? (
        <div className="mt-4 rounded-xl border border-line bg-raised/60 p-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-medium text-fg-muted">{t('readingContinue')}</h3>
            <span className="text-[11px] text-fg-faint">{t('readingOffline')}</span>
          </div>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {history.map((item) => (
              <li key={`${item.textId}:${item.bookId}:${item.chapter}:${item.translationId}`}>
                <Link
                  href={`/read?text=${item.textId}&book=${encodeURIComponent(item.bookId)}&chapter=${item.chapter}`}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-fg-muted transition-colors hover:bg-panel hover:text-fg"
                >
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 truncate">
                    {item.bookName} {item.chapter}
                  </span>
                  <ChevronRight className="ms-auto h-3.5 w-3.5 shrink-0 rtl:rotate-180" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4">
        <h3 className="text-xs font-medium text-fg-muted">{t('readingChooseTradition')}</h3>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TEXT_IDS.map((id) => {
            const item = count(id);
            const selected = textId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTextId(id);
                  setBookId(null);
                }}
                aria-pressed={selected}
                className={`rounded-xl border px-3 py-2.5 text-start transition-colors ${
                  selected ? 'border-accent bg-accent-soft/50' : 'border-line bg-raised/40 hover:bg-panel'
                }`}
              >
                <span className="block text-sm font-medium">{getTextLabel(id)}</span>
                <span className="mt-0.5 block text-[11px] text-fg-muted">
                  {item
                    ? `${t('readingBooksCount', { count: item.books })} · ${t('readingPassages', { count: item.passages })}`
                    : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {textId ? (
        <div className="mt-5 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{getTextLabel(textId)}</h3>
            <button
              type="button"
              onClick={() => {
                setTextId(null);
                setBookId(null);
              }}
              className="inline-flex items-center gap-1 text-xs text-fg-faint hover:text-fg"
              aria-label={t('readingClose')}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
              {t('readingClose')}
            </button>
          </div>

          {booksLoading ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl border border-line bg-panel/30" />
              ))}
            </div>
          ) : books.length === 0 ? (
            <p className="mt-3 text-sm text-fg-muted">{t('readingNoBooks')}</p>
          ) : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {books.map((book) => (
                <button
                  key={book.id}
                  type="button"
                  onClick={() => setBookId(book.id)}
                  aria-pressed={book.id === bookId}
                  className={`rounded-xl border px-3 py-2.5 text-start transition-colors ${
                    book.id === bookId ? 'border-accent bg-accent-soft/40' : 'border-line bg-raised/30 hover:bg-panel'
                  }`}
                >
                  <span className="block text-sm font-medium">{book.name}</span>
                  {book.nameOriginal ? (
                    <span className="mt-0.5 block text-[11px] text-fg-muted" dir="auto">
                      {book.nameOriginal}
                    </span>
                  ) : null}
                  <span className="mt-1 block text-[11px] text-fg-faint">
                    {book.chapterCount} {t('readingChapters')} · {t('readingVerses', { count: book.verseCount })}
                  </span>
                </button>
              ))}
            </div>
          )}

          {selectedBook ? (
            <div className="mt-4">
              <h4 className="text-xs font-medium text-fg-muted">{t('readingChapters')}</h4>
              <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {Array.from({ length: selectedBook.chapterCount }, (_, index) => index + 1).map((chapter) => (
                  <Link
                    key={chapter}
                    href={`/read?text=${textId}&book=${encodeURIComponent(bookId ?? '')}&chapter=${chapter}`}
                    className="rounded-lg border border-line bg-raised/30 px-2 py-2 text-center text-xs tabular-nums transition-colors hover:border-accent hover:bg-accent-soft/40"
                    aria-label={t('readingChapter', { chapter })}
                  >
                    {chapter}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}