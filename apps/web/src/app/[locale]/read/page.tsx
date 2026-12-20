'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { Link } from '@/i18n/navigation';
import { useRouter } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Languages,
  ListTree,
  Loader2,
  Pause,
  Play,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { getTextLabel, getLanguageDirection, getScriptFont, TEXT_IDS, cn, truncate } from '@/lib/utils';
import { useTextBooks } from '@/lib/useTextBooks';
import { useInBookSearch } from '@/lib/useInBookSearch';
import { useInView } from '@/lib/useInView';
import { runWhenIdle } from '@/lib/idle';
import { Page } from '@/components/Shell';
import { usePodcast } from '@/components/PodcastContext';
import { AddToJourney } from '@/components/AddToJourney';
import { ReadingComfortBar, ReadingLeadingBar, READING_LEADING_STYLE, useReadingLeading, useReadingScale } from '@/components/ReadingComfortBar';
import { ProvenanceFlip } from '@/components/ProvenanceCard';
const ShareCardButton = dynamic(
  () => import('@/components/ShareCardButton').then((m) => m.ShareCardButton),
  { ssr: false }
);
import { verseLabel } from '@/lib/reciters';
import { track } from '@/lib/events';
import type { BookMetadata, TextId } from '@ilm/shared';

/**
 * Reading a book, and searching inside it.
 *
 * Two jobs that the app could do separately and did not do at all: opening a book
 * and reading it through, and asking a question of one book rather than all eleven
 * corpora. They live on one page because a reader who is working through a chapter
 * and a reader who is hunting a phrase inside it are doing the same thing, and
 * making them switch pages to change their mind is a tax for no benefit.
 *
 * One chapter at a time. A whole book in one response is a few hundred kilobytes
 * the reader cannot see yet, and it makes turning a page as slow as opening the
 * Psalms.
 */
function ReadInner() {
  const router = useRouter();
  const params = useSearchParams();
  const t = useTranslations('read');

  const textId = (params.get('text') ?? 'quran') as TextId;
  const bookId = params.get('book');
  const chapter = Number(params.get('chapter') ?? '1') || 1;
  const translation = params.get('translation') ?? undefined;

  const [query, setQuery] = useState('');
  const [showOriginal, setShowOriginal] = useState(true);
  const [searching, setSearching] = useState(false);
  const { books, loading: booksLoading } = useTextBooks(textId);
  const { results, run, clear, searching: inBookSearching } = useInBookSearch();

  const setParams = useCallback(
    (next: { book?: string | null; chapter?: number; translation?: string | null }) => {
      const sp = new URLSearchParams(params.toString());
      if (next.book !== undefined) {
        if (next.book) sp.set('book', next.book);
        else sp.delete('book');
      }
      if (next.chapter !== undefined) sp.set('chapter', String(next.chapter));
      if (next.translation !== undefined) {
        if (next.translation) sp.set('translation', next.translation);
        else sp.delete('translation');
      }
      router.replace(`/read?${sp.toString()}`, { scroll: false });
    },
    [params, router]
  );

  /*
   * A book is always in hand, so the page is never empty.
   *
   * This used to be the first book or nothing at all: arriving at /read rendered
   * the book list and no scripture, with no message saying what to do, so the route
   * read as broken rather than as a picker. The Quran is 114 books, so what you got
   * was a wall of surah names ending abruptly at An-Nas.
   *
   * Falls back to the corpus's first book rather than writing it into the URL, so
   * the address still says what the reader actually chose, and an explicit choice
   * always wins.
   */
  const effectiveBookId = bookId ?? (books.length > 0 ? books[0].id : undefined);

  // Changing text invalidates the book, so a book id from another corpus would be
  // requested against this one and 404. Clearing it is the honest response.
  useEffect(() => {
    if (bookId && books.length > 0 && !books.some((b) => b.id === bookId)) setParams({ book: null });
  }, [books, bookId, setParams]);

  // The picker sits above the text, so on a book change the new chapter is below
  // the fold. router.replace passes scroll: false, which is right for a text swap
  // and wrong for a book swap: you click Al-Baqarah, the list of surah names stays
  // exactly where it was, and nothing appears to have happened.
  const scrollToText = useCallback(() => {
    requestAnimationFrame(() => {
      document.getElementById('reading-pane')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  }, []);

  const pickBook = useCallback(
    (id: string) => {
      setParams({ book: id, chapter: 1 });
      scrollToText();
    },
    [setParams, scrollToText]
  );

  const goToChapter = useCallback(
    (delta: number) => {
      setParams({ chapter: Math.max(1, chapter + delta) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [chapter, setParams]
  );

  /*
   * Switching corpus drops the book, and the chapter with it.
   *
   * This handler was inline at the one call site that had a book, so on arrival —
   * before any book was chosen — the corpus pills were rendered with no handler
   * wired to them and did nothing at all. The controls looked live because they were
   * buttons with the right styling, which is worse than their absence.
   */
  const onText = useCallback(
    (next: string) => {
      router.replace(`/read?text=${next}`, { scroll: false });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [router]
  );

  const onSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!effectiveBookId || !query.trim()) return;
    setSearching(true);
    run(textId, effectiveBookId, query.trim());
    setSearching(false);
  };

  if (!effectiveBookId) {
    return (
      <Page>
        <BookPicker
          textId={textId}
          books={books}
          loading={booksLoading}
          onPick={pickBook}
          onText={onText}
        />
      </Page>
    );
  }

  return (
    <Page>
      <BookPicker
        textId={textId}
        bookId={effectiveBookId}
        books={books}
        loading={booksLoading}
        onPick={pickBook}
        onText={onText}
      />
      <div id="reading-pane">
      <ReadingPane
        textId={textId}
        bookId={effectiveBookId}
        chapter={chapter}
        translation={translation}
        showOriginal={showOriginal}
        onToggleOriginal={() => setShowOriginal((v) => !v)}
        onTranslation={(id) => setParams({ translation: id })}
        onChapter={(n) => setParams({ chapter: n })}
        onPrev={() => goToChapter(-1)}
        onNext={() => goToChapter(1)}
      />
      </div>

      {/* Search within this book, and only this book. */}
      <section className="mt-10 border-t border-line pt-6">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-medium">
          <Search className="h-4 w-4 text-fg-muted" /> {t('searchHeading')}
        </h2>
        <p className="mb-3 text-xs text-fg-muted">{t('searchScope')}</p>
        <form onSubmit={onSearch} className="composer max-w-xl">
          <Search className="h-[18px] w-[18px] shrink-0 text-fg-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchWithinBook')}
            className="composer-input"
          />
          {query ? (
            <button type="button" onClick={() => { setQuery(''); clear(); }} className="icon-btn h-7 w-7" aria-label={t('clear')}>
              <X className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="submit"
            disabled={!query.trim() || inBookSearching}
            aria-label={t('searchInBook')}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-40"
          >
            {inBookSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        {searching && !results ? <p className="mt-4 text-sm text-fg-muted">{t('searching')}</p> : null}

        {results ? (
          results.length === 0 ? (
            <p className="mt-4 text-sm text-fg-muted">{t('nothingMatches', { query: query.trim() })}</p>
          ) : (
            <ul className="mt-5 max-w-2xl">
              {results.map((result) => {
                return (
                  <li key={result.passage.passageKey} className="result-row">
                    <div className="mb-1 flex items-baseline gap-2">
                      <span className="ref">
                        {result.passage.chapter}:{result.passage.verse}
                      </span>
                      <span className="text-xs text-fg-faint">
                        {result.passage.primaryTranslationName ?? t('english')}
                      </span>
                      {/* Safe to show here, unlike the corpus search: useInBookSearch
                          sends `semantic: false`, so the list is ordered by this
                          score and the number is the reason for its position.
                          Reading inside one book is a lookup, not a judgement. */}
                      {result.score !== undefined ? (
                        <span className="ms-auto font-mono text-[11px] text-fg-faint">
                          {Math.round(result.score * 100)}%
                        </span>
                      ) : null}
                    </div>
                    <p dir="ltr" className="text-[15px] leading-relaxed">
                      {highlight(result.passage.translation, query.trim())}
                    </p>
                    <Link
                      href={`/passage/${result.passage.passageKey.split('/').map(encodeURIComponent).join('/')}`}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      {t('openPassage')}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
      </section>
    </Page>
  );
}

/** The book rail and header: pick a corpus, pick a book. */
function BookPicker({
  textId,
  bookId,
  books,
  loading,
  onPick,
  onText,
}: {
  textId: TextId;
  bookId?: string;
  books: BookMetadata[];
  loading: boolean;
  onPick: (bookId: string) => void;
  /**
   * Required, for the reason VerdictPanel's onPick is: an optional prop called as
   * `onText?.(id)` renders a control that does nothing when it is absent, and that
   * is exactly what happened here — the corpus pills were rendered by a call site
   * that did not pass it, so selecting a corpus silently did nothing while looking
   * entirely live. Required means the next omission is a type error.
   */
  onText: (textId: string) => void;
}) {
  const t = useTranslations('read');
  /*
   * A filter, only where the list is long enough to need one.
   *
   * The strip scrolls, which fixes the wall, but scrolling 114 surahs sideways on a
   * phone is its own wall: the finger goes across the screen many times and there is
   * nothing to aim at. The Quran is the only corpus where this matters — the others
   * are 5 to 39 books — so the field appears only there rather than adding a control
   * to a five-book picker, which is the friction this whole change set has been
   * about removing.
   *
   * Matches on the transliterated name and the Arabic, so typing either finds it.
   */
  const [filter, setFilter] = useState('');
  const needsFilter = books.length > 40;
  const needle = filter.trim().toLowerCase();
  const visible = !needle
    ? books
    : books.filter(
        (b) =>
          b.name.toLowerCase().includes(needle) ||
          (b.nameOriginal ?? '').toLowerCase().includes(needle) ||
          b.id.toLowerCase().includes(needle)
      );

  return (
    <section className="mb-8">
      <div className="no-scrollbar -mx-1 mb-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        <span className="shrink-0 text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('corpusRail')}</span>
        {TEXT_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onText(id)}
            aria-pressed={id === textId}
            className={cn('toggle-pill shrink-0 snap-start', id === textId ? 'toggle-pill-on' : 'toggle-pill-off')}
          >
            {getTextLabel(id, true)}
          </button>
        ))}
      </div>

      {/*
          One row, scrolled sideways.

          This wrapped, so the Quran rendered 114 surah names as a wall of full-width
          lines that pushed the scripture itself off the bottom of the page. A book
          switcher is a strip, not a list, and this is the one control in the app
          where the number of options was the problem: the other ten corpora are 1
          to 97 books and wrapped harmlessly, which is probably why it went unnoticed
          until the Quran made it impossible to miss.

          overflow-x-auto rather than a carousel, so a trackpad and a keyboard's
          arrow keys both work and nothing hides behind a control. The selected book
          is scrolled into view, so opening a deep chapter does not leave the strip
          showing the first few books.
      */}
      {loading ? (
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="skeleton h-7 w-20 rounded-full" />
          ))}
        </div>
      ) : (
        <>
        {needsFilter ? (
          <div className="mb-2 flex items-center gap-2">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t('findBook')}
              aria-label={t('findBook')}
              className="w-full max-w-[220px] rounded-lg border border-line bg-bg px-2.5 py-1 text-sm outline-none focus:border-accent"
            />
            {needle ? (
              <button type="button" onClick={() => setFilter('')} className="text-[12px] text-fg-faint hover:text-accent">
                {t('clear')}
              </button>
            ) : null}
            {needle && visible.length === 0 ? (
              <span className="text-[12px] text-fg-faint">{t('noBookMatches')}</span>
            ) : null}
          </div>
        ) : null}

        <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <div className="flex w-max gap-1.5">
            {visible.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => onPick(book.id)}
                aria-pressed={book.id === bookId}
                ref={book.id === bookId ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'center' }) : undefined}
                title={t('bookMeta', { verses: book.verseCount, chapters: book.chapterCount })}
                className={cn('toggle-pill shrink-0', book.id === bookId ? 'toggle-pill-on' : 'toggle-pill-off')}
              >
                {book.name}
                {book.nameOriginal ? <span className="ml-1.5 text-fg-faint" dir="auto">{book.nameOriginal}</span> : null}
              </button>
            ))}
          </div>
        </div>
        </>
      )}
    </section>
  );
}

type ChapterData = Awaited<ReturnType<typeof import('@/lib/api').api.readBook>>;

/**
 * A tiny cache of adjacent chapters, populated only while the browser is idle.
 * It holds one screen of reading at a time, never a search answer.
 */
const CHAPTER_CACHE_MAX = 12;
const chapterCache = new Map<string, ChapterData>();
/** LRU-ish: reading a chapter refreshes it, and the cap stops a long session growing. */
function cachedChapter(key: string): ChapterData | undefined {
  const value = chapterCache.get(key);
  if (value !== undefined) {
    chapterCache.delete(key);
    chapterCache.set(key, value);
  }
  return value;
}
function rememberChapter(key: string, value: ChapterData): void {
  chapterCache.delete(key);
  chapterCache.set(key, value);
  while (chapterCache.size > CHAPTER_CACHE_MAX) {
    const oldest = chapterCache.keys().next().value;
    if (oldest === undefined) break;
    chapterCache.delete(oldest);
  }
}
const chapterKey = (textId: TextId, bookId: string, chapter: number, translation?: string) =>
  `${textId}:${bookId}:${chapter}:${translation ?? ''}`;

/** The chapter itself. */
function ReadingPane({
  textId,
  bookId,
  chapter,
  translation,
  showOriginal,
  onToggleOriginal,
  onTranslation,
  onChapter,
  onPrev,
  onNext,
}: {
  textId: TextId;
  bookId: string;
  chapter: number;
  translation?: string;
  showOriginal: boolean;
  onToggleOriginal: () => void;
  onTranslation: (id: string) => void;
  onChapter: (chapter: number) => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const [data, setData] = useState<ChapterData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [visibleVerses, setVisibleVerses] = useState(20);
  const { ref: moreVersesRef, inView: moreVersesInView } = useInView<HTMLDivElement>();
  const {
    queueId: activeQueueId,
    activeIndex: activePlayerIndex,
    isPlaying: playerIsPlaying,
    playQueue,
    togglePlayback,
    syncChapter,
    setNavigationUrls,
  } = usePodcast();

  const t = useTranslations('read');
  const rt = useTranslations('reading');
  const { leading, setLeading } = useReadingLeading();
  const [tocOpen, setTocOpen] = useState(false);
  const currentQueueId = data ? `${textId}:${bookId}:${data.chapter}:${data.translationId}` : null;
  const chapterTitle = data
    ? data.chapterCount > 1
      ? t('chapterTitle', { book: data.bookName, chapter: data.chapter })
      : data.bookName
    : '';
  const isThisChapterLoaded = Boolean(currentQueueId && activeQueueId === currentQueueId);
  const isThisChapterPlaying = isThisChapterLoaded && playerIsPlaying;

  const chapterSegments = useMemo(
    () =>
      (data?.verses ?? [])
        .filter((v) => (v.text ?? '').trim().length > 0)
        .map((v) => ({
          passageKey: v.passageKey,
          label: verseLabel(v.passageKey) ?? `${v.chapter}:${v.verse}`,
          text: v.text,
        })),
    [data]
  );

  // One lookup per verse instead of a scan of every segment per verse, which
  // made rendering a chapter quadratic and repeated it on every playback tick.
  const segmentIndexByKey = useMemo(
    () => new Map(chapterSegments.map((segment, i) => [segment.passageKey, i])),
    [chapterSegments]
  );

  const chapterNavUrls = useCallback(() => {
    if (!data || typeof window === 'undefined') return { nextUrl: null, prevUrl: null };
    const searchParams = new URLSearchParams(window.location.search);
    const baseUrl = window.location.pathname;
    let nextUrl: string | null = null;
    let prevUrl: string | null = null;

    if (data.chapter < data.chapterCount) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('chapter', String(data.chapter + 1));
      nextUrl = `${baseUrl}?${nextParams.toString()}`;
    } else if (data.next) {
      nextUrl = `${baseUrl}?text=${textId}&book=${encodeURIComponent(data.next.bookId)}`;
    }

    if (data.chapter > 1) {
      const prevParams = new URLSearchParams(searchParams);
      prevParams.set('chapter', String(data.chapter - 1));
      prevUrl = `${baseUrl}?${prevParams.toString()}`;
    } else if (data.previous) {
      prevUrl = `${baseUrl}?text=${textId}&book=${encodeURIComponent(data.previous.bookId)}`;
    }

    return { nextUrl, prevUrl };
  }, [data, textId]);

  // Keep the persistent media player synced when advancing to a DIFFERENT chapter
  // while open; `syncChapter` no-ops if `currentQueueId` is already loaded.
  useEffect(() => {
    if (!data || !currentQueueId || chapterSegments.length === 0 || !activeQueueId) return;
    const { nextUrl, prevUrl } = chapterNavUrls();
    syncChapter(currentQueueId, chapterTitle, chapterSegments, textId, nextUrl, prevUrl);
  }, [data, currentQueueId, chapterTitle, chapterSegments, activeQueueId, textId, chapterNavUrls, syncChapter]);

  const startFromVerse = useCallback(
    (verseIndex: number) => {
      if (!currentQueueId || chapterSegments.length === 0) return;
      const { nextUrl, prevUrl } = chapterNavUrls();
      setNavigationUrls(nextUrl, prevUrl);
      playQueue(chapterSegments, textId, {
        queueId: currentQueueId,
        title: chapterTitle,
        startIndex: verseIndex,
      });
    },
    [currentQueueId, chapterSegments, chapterNavUrls, setNavigationUrls, playQueue, textId, chapterTitle]
  );

  const handleHeaderListen = useCallback(() => {
    if (isThisChapterLoaded) {
      togglePlayback();
      return;
    }
    startFromVerse(0);
  }, [isThisChapterLoaded, togglePlayback, startFromVerse]);

  /*
   * Left/right turn the chapter; Escape closes the table of contents.
   *
   * These are browser-level shortcuts, not buttons, so they must not fire while
   * the reader is typing a book search or a translation select. The guard is
   * the target, not the event phase: a keystroke in an input belongs to the
   * input. When the contents drawer is open it owns Escape and the chapter
   * shortcuts still work, which is useful when the TOC is long.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '');
      if (typing) return;
      if (event.key === 'Escape' && tocOpen) {
        setTocOpen(false);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNext();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tocOpen, onNext, onPrev]);

  useEffect(() => {
    let cancelled = false;
    const key = chapterKey(textId, bookId, chapter, translation);
    const cached = cachedChapter(key);
    setData(cached ?? null);
    setVisibleVerses(20);
    setError(null);
    if (cached) return;

    void import('@/lib/api')
      .then(({ api }) => api.readBook(textId, bookId, { chapter, translation }))
      .then((result) => {
        rememberChapter(key, result);
        if (!cancelled) {
          setData(result);
          track('read_open');
        }
      })
      .catch((caught) => {
        // A sentinel rather than a translated string here: `t` is not in the
        // effect's dependencies, and adding it would refetch on every render.
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'load-failed');
      });
    return () => {
      cancelled = true;
    };
  }, [textId, bookId, chapter, translation]);

  // Turning the page should feel immediate. Fetch the next chapter only when
  // the reader has stopped interacting, and give up quietly on a weak link.
  useEffect(() => {
    if (!data) return;
    const key = chapterKey(textId, bookId, chapter + 1, translation);
    if (chapterCache.has(key)) return;
    return runWhenIdle(() => {
      void import('@/lib/api')
        .then(({ api }) => api.readBook(textId, bookId, { chapter: chapter + 1, translation }))
        .then((result) => rememberChapter(key, result))
        .catch(() => undefined);
    });
  }, [data, textId, bookId, chapter, translation]);

  useEffect(() => {
    if (moreVersesInView) setVisibleVerses((count) => Math.min(count + 20, data?.verses.length ?? 0));
  }, [moreVersesInView, data?.verses.length]);

  const hasOriginal = useMemo(() => data?.verses.some((v) => v.originalText && v.originalText !== v.text) ?? false, [data]);
  const readingScale = useReadingScale();
  const provenanceT = useTranslations('provenance');

  if (error) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error === 'load-failed' ? t('chapterLoadError') : error}
      </p>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-8 w-52" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-5 w-full" />
        ))}
      </div>
    );
  }

  const activeTranslation = data.translations.find((item) => item.id === data.translationId);

  return (
    <article>
      <header className="mb-6 border-b border-line pb-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-2xl font-medium tracking-tight">{data.bookName}</h1>
          {data.bookNameOriginal ? (
            <span className="text-lg text-fg-muted" dir="auto">
              {data.bookNameOriginal}
            </span>
          ) : null}
          <span className="text-sm text-fg-muted">
            {data.chapterCount > 1
              ? t('chapterOf', { chapter: data.chapter, count: data.chapterCount })
              : t('chapterHeading', { chapter: data.chapter })}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {data.translations.length > 1 ? (
            <label className="flex items-center gap-1.5 text-xs text-fg-muted">
              <Languages className="h-3.5 w-3.5" />
              <select
                value={data.translationId}
                onChange={(e) => onTranslation(e.target.value)}
                aria-label={t('translation')}
                className="rounded-md border border-line bg-raised px-2 py-1 text-xs text-fg outline-none focus:border-accent"
              >
                {data.translations.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          ) : data.translations[0] ? (
            <span className="text-xs text-fg-faint">
              {data.translations[0].name}
              {data.translations[0].year ? ` · ${data.translations[0].year}` : ''}
            </span>
          ) : null}

          {hasOriginal ? (
            <button
              type="button"
              onClick={onToggleOriginal}
              aria-pressed={showOriginal}
              className={cn('toggle-pill', showOriginal ? 'toggle-pill-on' : 'toggle-pill-off')}
            >
              {t('originalText')}
            </button>
          ) : null}

          <ReadingLeadingBar value={leading} onChange={setLeading} />
          <ReadingComfortBar />
          <button
            type="button"
            onClick={() => setTocOpen(true)}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel/70 px-2.5 py-1 text-[11px] text-fg-muted transition-colors hover:bg-panel hover:text-fg"
          >
            <ListTree className="h-3.5 w-3.5" aria-hidden />
            {rt('readingToc')}
          </button>
          {data.verses[0] ? (
            <ShareCardButton
              cardUrl={`/og/passage?key=${encodeURIComponent(data.verses[0].passageKey)}`}
              filename={`ilm-${data.textId}-${data.bookId.replace(/[^a-z0-9]+/gi, '-')}-ch${data.chapter}.png`}
              title={`${data.bookName} ${data.chapter} · ${getTextLabel(data.textId)}`}
              shareText={`“${truncate(data.verses[0].text, 220)}” — ${data.bookName} ${data.chapter}`}
            />
          ) : null}

          <span className="ms-auto flex items-center gap-1">
            <button
              type="button"
              onClick={onPrev}
              disabled={data.chapter <= 1}
              className="icon-btn"
              aria-label={t('previousChapter')}
              title={t('previousChapter')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={data.chapter >= data.chapterCount}
              className="icon-btn"
              aria-label={t('nextChapter')}
              title={t('nextChapter')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </span>
        </div>

        {/* Single unified Listen trigger — opens and controls the persistent bottom media player. */}
        {chapterSegments.length ? (
          <div className="mt-4">
            <button
              type="button"
              onClick={handleHeaderListen}
              aria-pressed={isThisChapterPlaying}
              className={cn(
                'inline-flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors',
                isThisChapterPlaying
                  ? 'border-accent/40 bg-accent/10 text-accent hover:bg-accent/15'
                  : 'border-line bg-panel/60 text-fg hover:bg-panel'
              )}
            >
              {isThisChapterPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden />
              ) : (
                <Play className="h-4 w-4 fill-current" aria-hidden />
              )}
              <span>
                {isThisChapterPlaying
                  ? t('pauseAt', { label: chapterSegments[activePlayerIndex]?.label ?? '' })
                  : isThisChapterLoaded
                    ? t('resumeAt', { label: chapterSegments[activePlayerIndex]?.label ?? '' })
                    : textId === 'quran'
                      ? t('listenBilingual')
                      : t('listen')}
              </span>
              <span className="ms-1 text-xs font-normal text-fg-muted">
                {t('verseCount', { count: chapterSegments.length })}
              </span>
            </button>
          </div>
        ) : null}
      </header>

      {/* Dating is book-level, so it is shown once here rather than on every verse. */}
      <div className="mb-6">
        <ProvenanceFlip
          facts={[
            [provenanceT('corpus'), getTextLabel(data.textId)],
            [provenanceT('reference'), `${data.bookName} ${data.chapter}`],
            ...(activeTranslation
              ? ([[provenanceT('translation'), activeTranslation.name]] as Array<[string, string]>)
              : []),
            ...(data.verses[0]?.language
              ? ([[provenanceT('language'), data.verses[0].language]] as Array<[string, string]>)
              : []),
          ]}
          historical={data.historical}
        />
      </div>

      {/* Chapter jump, when a book has enough of them to be worth listing. */}
      {data.chapterCount > 3 ? (
        <div className="mb-6 flex flex-wrap gap-1">
          {data.chapters.map((c) => (
            <button
              key={c.chapter}
              type="button"
              onClick={() => onChapter(c.chapter)}
              aria-current={c.chapter === data.chapter ? 'true' : undefined}
              className={cn(
                'h-7 min-w-7 rounded-md px-1.5 text-xs tabular-nums transition-colors',
                c.chapter === data.chapter
                  ? 'bg-accent text-accent-fg'
                  : 'text-fg-muted hover:bg-panel hover:text-fg'
              )}
            >
              {c.chapter}
            </button>
          ))}
        </div>
      ) : null}

      <div className="max-w-2xl">
        {data.verses.slice(0, visibleVerses).map((verse) => {
          // The original reads in its own script's direction, not its corpus's.
          const direction = getLanguageDirection(verse.language);
          const segIndex = segmentIndexByKey.get(verse.passageKey) ?? -1;
          const isCurrentVerse = isThisChapterLoaded && segIndex !== -1 && segIndex === activePlayerIndex;
          return (
            <div
              key={verse.passageKey}
              id={`v-${verse.verse}`}
              className={cn(
                'border-b border-line-soft py-3 last:border-b-0 transition-colors',
                isCurrentVerse && ' -mx-2 rounded-lg bg-accent/5 px-2 ring-1 ring-accent/20'
              )}
            >
              {showOriginal && verse.originalText && verse.originalText !== verse.text ? (
                <p
                  dir={direction}
                  style={READING_LEADING_STYLE[leading]}
                  className={cn('mb-1.5 text-fg-muted', readingScale.classes.original, getScriptFont(verse.language))}
                >
                  {verse.originalText}
                </p>
              ) : null}
              {/*
                Always left to right. The corpus direction describes the original
                language, not this line: applying RTL to an English translation of a
                Quranic verse reversed its punctuation and right-aligned it, which
                reads as a rendering fault rather than as a translation.
              */}
              <p dir="ltr" style={READING_LEADING_STYLE[leading]} className={readingScale.classes.translation}>
                {segIndex !== -1 ? (
                  <button
                    type="button"
                    onClick={() => (isCurrentVerse && isThisChapterPlaying ? togglePlayback() : startFromVerse(segIndex))}
                    aria-label={
                      isCurrentVerse && isThisChapterPlaying
                        ? t('pauseVerse', { verse: verse.verse })
                        : t('playFromVerse', { verse: verse.verse })
                    }
                    title={
                      isCurrentVerse && isThisChapterPlaying
                        ? t('pauseVerse', { verse: verse.verse })
                        : t('playFromVerse', { verse: verse.verse })
                    }
                    className={cn(
                      'mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full align-text-bottom transition-colors',
                      isCurrentVerse
                        ? 'bg-accent text-accent-fg'
                        : 'text-fg-faint hover:bg-panel hover:text-accent'
                    )}
                  >
                    {isCurrentVerse && isThisChapterPlaying ? (
                      <Volume2 className="h-3 w-3" aria-hidden />
                    ) : (
                      <Play className="h-2.5 w-2.5 fill-current" aria-hidden />
                    )}
                  </button>
                ) : null}
                <sup className="mr-2 select-none font-mono text-[11px] text-fg-faint tabular-nums">{verse.verse}</sup>
                {verse.text}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {verse.themes.map((theme) => (
                  <Link
                    key={theme}
                    href={`/explore?theme=${encodeURIComponent(theme)}`}
                    className="rounded bg-panel px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-accent-soft hover:text-accent"
                  >
                    {theme}
                  </Link>
                ))}
                <div className="ms-auto flex items-center gap-1.5">
                  <ShareCardButton
                    cardUrl={`/og/passage?key=${encodeURIComponent(verse.passageKey)}`}
                    filename={`ilm-${data.textId}-${data.bookId.replace(/[^a-z0-9]+/gi, '-')}-v${verse.verse}.png`}
                    title={`${data.bookName} ${verse.chapter}:${verse.verse} · ${getTextLabel(data.textId)}`}
                    shareText={`“${truncate(verse.text, 220)}” — ${data.bookName} ${verse.chapter}:${verse.verse}`}
                    shareUrl={`/passage/${verse.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                    className="h-8 w-8 shrink-0 px-0 sm:hidden"
                  />
                  <Link
                    href={`/passage/${verse.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                    className="text-[11px] text-fg-faint hover:text-accent hover:underline"
                  >
                    {data.bookName} {verse.chapter}:{verse.verse}
                  </Link>
                  <AddToJourney passageKey={verse.passageKey} compact align="end" />
                </div>
              </div>
            </div>
          );
        })}
        {visibleVerses < data.verses.length ? (
          <div ref={moreVersesRef} aria-hidden className="h-1" />
        ) : null}
      </div>

      <nav className="mt-8 flex items-center justify-between border-t border-line pt-4" aria-label={t('bookNavigation')}>
        {data.previous ? (
          <Link
            href={`/read?text=${textId}&book=${encodeURIComponent(data.previous.bookId)}`}
            className="inline-flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg"
          >
            <ArrowLeft className="h-4 w-4" />
            {data.previous.name}
          </Link>
        ) : (
          <span />
        )}
        {data.next ? (
          <Link
            href={`/read?text=${textId}&book=${encodeURIComponent(data.next.bookId)}`}
            className="inline-flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg"
          >
            {data.next.name}
            <ArrowRight className="h-4 w-4" />
          </Link>
        ) : (
          <span />
        )}
      </nav>

      {tocOpen ? (
        <div
          className="fixed inset-0 z-50 bg-bg/60 backdrop-blur-sm"
          onClick={() => setTocOpen(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={rt('readingToc')}
            onClick={(event) => event.stopPropagation()}
            className="absolute inset-y-0 start-0 flex w-80 max-w-[85vw] flex-col border-e border-line bg-panel shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-medium">{rt('readingToc')}</h2>
              <button
                type="button"
                onClick={() => setTocOpen(false)}
                className="icon-btn"
                aria-label={rt('readingClose')}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="overflow-y-auto p-2">
              {data.chapters.map((chapter) => (
                <button
                  key={chapter.chapter}
                  type="button"
                  onClick={() => {
                    onChapter(chapter.chapter);
                    setTocOpen(false);
                  }}
                  aria-current={chapter.chapter === data.chapter ? 'true' : undefined}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-sm transition-colors ${
                    chapter.chapter === data.chapter
                      ? 'bg-accent-soft text-accent'
                      : 'text-fg-muted hover:bg-panel hover:text-fg'
                  }`}
                >
                  <span className="tabular-nums">{chapter.chapter}</span>
                  <span className="text-[11px] text-fg-faint">
                    {chapter.verseCount} {rt('readingVerses', { count: chapter.verseCount })}
                  </span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      ) : null}
    </article>
  );
}

/** Minimal highlight, so a found phrase is visible without pulling in the passage highlighter. */
function highlight(text: string, term: string) {
  const needle = term.trim();
  if (!needle) return text;
  const pattern = new RegExp(`(${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return text.split(pattern).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="rounded bg-amber-100 px-0.5 text-amber-950 dark:bg-amber-500/25 dark:text-amber-200">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export default function ReadPage() {
  return (
    <Suspense
      fallback={
        <Page>
          <div className="skeleton h-8 w-56" />
        </Page>
      }
    >
      <ReadInner />
    </Suspense>
  );
}
