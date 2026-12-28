'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useTheme } from '@/components/ThemeProvider';
import { Link, useRouter } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Search, X, Loader2, AlertTriangle, ArrowRight, Sparkles, BookOpen } from 'lucide-react';
import { isValidTextId, parseCitation } from '@ilm/shared/constants';
import type { TextId } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { resolveReadingJump } from '@/lib/reading-jump';
import { ReadingRoomShelf } from '@/components/ReadingRoomShelf';
import { CitationJump } from '@/components/CitationJump';
import { InstallApp } from '@/components/InstallApp';
import { Shell, Empty } from '@/components/Shell';
import { SearchResultSkeleton } from '@/components/Skeletons';
import { getShortcutLabel } from '@/lib/shortcut';

/*
 * Loaded on demand, not on arrival.
 *
 * The results card pulls in saving, quote copying, journeying and the score
 * explainer, and none of that can be seen until a search has run; the verdict
 * panel is the same. The first-run invitation and install prompt stay eager
 * because they are visible on the landing state, and a pop-in there would be
 * layout shift for no measurable saving.
 */
const PassageCard = dynamic(() => import('@/components/PassageCard').then((m) => m.PassageCard), { ssr: false });
const VerdictPanel = dynamic(() => import('@/components/VerdictPanel').then((m) => m.VerdictPanel), { ssr: false });
import { useComparisonStore, useSearchStore } from '@/store';
import { usePodcastQueue } from '@/components/PodcastContext';
import { fetchCoverage } from '@/lib/coverage';
import { useSlowConnection } from '@/lib/useSlowConnection';
import { useInView } from '@/lib/useInView';
import { cn, getTextLabel, TEXT_IDS } from '@/lib/utils';
import { track } from '@/lib/events';

/**
 * A seven- or eight-corpus shared link is narrow even though the UI only
 * offers six pills. Comparing against the UI list alone would silently widen
 * it to the reader's last search.
 */
const isNarrow = (texts: TextId[]) =>
  texts.length !== TEXT_IDS.length || texts.some((textId, index) => textId !== TEXT_IDS[index]);

/**
 * The three deep-read scopes offered from the landing page.
 *
 * A short list rather than all six: the landing is a way in, and the Savant page
 * is where the full set belongs. These ids are the API's own scope ids.
 */
const DEEP_READ_SCOPES = [
  { id: 'eastern-enoch', labelKey: 'deepScopeEastern' },
  { id: 'gospels', labelKey: 'deepScopeGospels' },
  { id: 'all-compact', labelKey: 'deepScopeCompact' },
] as const;

/**
 * A row of quick links to the curated topics.
 *
 * A short list, not all twelve: this is the landing state, and a wall of links is
 * the thing a landing page exists to avoid. Six covers the range and the Topics
 * page is one click away. Counts come from the same endpoint that page uses, so a
 * chip can never promise a topic the page would decline to serve.
 */

/**
 * How a result set was judged, stated the way a model picker states the model.
 *
 * The intent is the classification Jev assigned to the question. It is useful and
 * it is diagnostic, but `thematic_study` is not a word a reader wants on screen,
 * so it is humanised and kept in the tooltip.
 */
/**
 * Shown when the search had to fall back to trigram matching.
 *
 * These results resemble the typed term rather than contain it, which is a
 * different kind of claim than the reader made. Saying so is the difference
 * between "no match" and "here is the closest thing, and here is how we found
 * it" — which matters more here than elsewhere, because the ranking is a number
 * the UI is otherwise presenting as fact.
 */
function RelaxedChip() {
  const t = useTranslations('search');
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-panel px-2.5 py-1 text-xs font-medium text-fg-muted"
      title={t('relaxedTitle')}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-fg-faint" />
      {t('relaxedChip')}
    </span>
  );
}

function SearchInner() {
  const { resolvedTheme } = useTheme();
  const logoSrc = resolvedTheme === 'dark' ? '/brand/yada-ilm-mark-dark.png' : '/brand/yada-ilm-mark-light.png';
  const router = useRouter();
  const params = useSearchParams();
  const t = useTranslations('search');
  const rt = useTranslations('reading');
  const tSettings = useTranslations('settings');

  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localIndexNotice, setLocalIndexNotice] = useState<string | null>(null);
  // The hero has one bar and two jobs behind a segmented control, rather than a
  // second bordered promo box competing with the search field.
  const [mode, setMode] = useState<'search' | 'read' | 'deepRead'>('search');
  const [jumpLoading, setJumpLoading] = useState(false);
  const [deepScope, setDeepScope] = useState('eastern-enoch');
  const [shortcutLabel, setShortcutLabel] = useState<'⌘K' | 'Ctrl+K'>('Ctrl+K');
  const [semantic, setSemantic] = useState(true);
  const [semanticOverridden, setSemanticOverridden] = useState(false);
  const slowConnection = useSlowConnection();
  // The connection may choose literal ranking, but the reader can always
  // override it. Until they do, the UI shows the ranking that actually ran.
  const effectiveSemantic = semanticOverridden ? semantic : !slowConnection;
  // Which texts this deployment can actually search. Null until it arrives, and
  // the filters stay neutral until then rather than guessing.
  const [unindexed, setUnindexed] = useState<string[] | null>(null);
  // How many passages this deployment can actually search. The verdict claims
  // these texts do not address something, and a claim that broad needs a scope to
  // be checkable against: "45,453 passages" is answerable, "the texts" is not.
  const [searched, setSearched] = useState<number | null>(null);

  const { query, response, activeTexts, setQuery, setResponse, setActiveTexts, toggleText, allTexts, clear, remember } = useSearchStore();
  const coveragePromise = useRef<Promise<unknown> | null>(null);
  const manifestFingerprintRef = useRef<string>('unknown');
  const ensureCoverage = useCallback(() => {
    if (!coveragePromise.current) {
      coveragePromise.current = fetchCoverage().then((corpus) => {
        if (corpus) {
          setUnindexed(corpus.search.unindexedTexts);
          setSearched(corpus.search.passagesIndexed);
          if (corpus.manifest?.fingerprint) manifestFingerprintRef.current = corpus.manifest.fingerprint;
        }
        return corpus;
      });
    }
    return coveragePromise.current;
  }, []);
  const [narrowOpen, setNarrowOpen] = useState(false);
  // A search covering fewer than every text is a narrower claim, so it is named
  // rather than left for the reader to infer from a result count.
  const narrowedFromDefault = activeTexts.length < TEXT_IDS.length;

  const { passageKeys, toggle, has } = useComparisonStore();
  const { segments: podcastSegments } = usePodcastQueue();

  /*
   * Searches can be started from four places: submit, the ?q= deep link, the text
   * pills, and the suggested/recent chips. Two can therefore be in flight at once.
   *
   * Without a guard the slower earlier one lands last and overwrites the newer
   * search's results, its header, and the shareable URL — so the reader sees the
   * previous query's answer under a link that disagrees with what they typed. It
   * is the same shape as the store persisting that stale response to disk.
   *
   * This is the cancelled-flag pattern already used by fetchCoverage below.
   */
  const searchSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastDeepLink = useRef<string | null>(null);
  // In-flight cancellation: a new search/suggest aborts the previous request
  // instead of letting it land stale (see seq guard below for application).
  const searchAbortRef = useRef<AbortController | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const suggestMemoRef = useRef(new Map<string, string[]>());

  const runSearch = useCallback(
    async (term: string, texts: TextId[], useSemantic = effectiveSemantic) => {
      const trimmed = term.trim();
      if (!trimmed) return;

      const seq = ++searchSeq.current;
      const isStale = () => seq !== searchSeq.current;
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setLoading(true);
      setError(null);
      setLocalIndexNotice(null);
      // Coverage is fetched only once a result exists to label (effect below),
      // never on the landing render where the page makes no per-visitor call.

      try {
        let result = null;
        // Opt-in local compact-canon search via Dedicated OPFS Worker (lazy-imported
        // so zero worker/vector bytes are shipped on first paint).
        const localOptIn =
          process.env.NEXT_PUBLIC_ILM_LOCAL_SQLITE === '1' ||
          (typeof window !== 'undefined' &&
            (() => {
              try {
                return window.localStorage.getItem('ilm-local-index-opt-in') === '1';
              } catch {
                return false;
              }
            })());

        if (localOptIn && isNarrow(texts)) {
          const mod = await import('@/lib/local-sqlite');
          // Coordinator enforces compact-only unless the expanded-scope opt-in
          // flag is set, and versions packs by manifest fingerprint.
          result = await mod.tryLocalCompactSearch(
            trimmed,
            texts,
            40,
            {
              fingerprint: manifestFingerprintRef.current,
              semanticOptIn:
                process.env.NEXT_PUBLIC_ILM_SEMANTIC_RERANKER === '1' || mod.getSemanticRerankerOptIn(),
            },
            useSemantic
          );
          if (!result) {
            const st = mod.getLocalIndexState();
            if (st.unavailableReason && st.unavailableReason !== 'feature_disabled') {
              setLocalIndexNotice(tSettings('localIndexUnavailable'));
            }
          }
        }

        // Opt-in client result cache (memory + IndexedDB), keyed by normalized
        // query + manifest fingerprint + options. Lazy-imported and flag-gated.
        let cacheKey: string | null = null;
        let cacheMod: Awaited<typeof import('@/lib/search-result-cache')> | null = null;
        // Gate BEFORE importing so the cache chunk is never downloaded when off.
        const resultCacheEnabled =
          process.env.NEXT_PUBLIC_ILM_SEARCH_RESULT_CACHE === '1' ||
          (() => {
            try {
              return window.localStorage.getItem('ilm-search-result-cache-opt-in') === '1';
            } catch {
              return false;
            }
          })();
        if (!result && resultCacheEnabled) {
          cacheMod = await import('@/lib/search-result-cache');
          if (cacheMod.isSearchResultCacheEnabled()) {
            cacheKey = cacheMod.searchResultCacheKey({
              query: trimmed,
              texts: isNarrow(texts) ? texts : undefined,
              semantic: useSemantic,
              limit: 40,
              fingerprint: manifestFingerprintRef.current,
            });
            result =
              cacheMod.getCachedSearchResult(cacheKey) ??
              (await cacheMod.readPersistedSearchResult(cacheKey));
          } else {
            cacheMod = null;
          }
        }

        if (!result) {
          result = await api.search(
            {
              query: trimmed,
              limit: 40,
              semantic: useSemantic,
              filters: isNarrow(texts) ? { texts } : undefined,
            },
            { signal: controller.signal }
          );
          if (cacheMod && cacheKey) cacheMod.putCachedSearchResult(cacheKey, result);
        }
        if (isStale()) return;
        // The store's query drives the result header and both empty states, so it
        // has to follow the search that just ran.
        setQuery(trimmed);
        setResponse(result);
        track('search');
        remember(trimmed);
        // The scope is part of the answer: "these texts do not address it" is a
        // weaker claim when only one corpus was searched. Put it in the URL so a
        // shared link carries the same claim the reader is looking at.
        const textsValue = isNarrow(texts) ? texts.join(',') : '';
        const literalValue = useSemantic ? '' : '1';
        const scope = textsValue ? `&texts=${texts.map(encodeURIComponent).join(',')}` : '';
        const nextUrl = `/?q=${encodeURIComponent(trimmed)}${literalValue ? '&literal=1' : ''}${scope}`;
        lastDeepLink.current = `${trimmed}|${textsValue}|${literalValue}`;
        // Push when transitioning from the landing page so browser Back returns
        // to the main page; replace when refining an already-active search.
        if (typeof window !== 'undefined' && !new URLSearchParams(window.location.search).get('q')) {
          router.push(nextUrl, { scroll: false });
        } else {
          router.replace(nextUrl, { scroll: false });
        }
      } catch (caught) {
        if (isStale() || controller.signal.aborted) return;
        // A sentinel, not a translated string: `t` is not in the callback's
        // dependencies, and adding it would rebuild the search on every render.
        setError(
          caught instanceof ApiError && caught.status === 429
            ? 'rate-limited'
            : caught instanceof ApiError
              ? caught.message
              : 'search-failed'
        );
        setResponse(null);
      } finally {
        // Only the newest search owns the loading state, or the skeleton clears
        // while the search the reader is actually waiting on is still running.
        if (!isStale()) setLoading(false);
      }
    },
    [setQuery, setResponse, remember, router, effectiveSemantic, tSettings]
  );

  const resetToHome = useCallback(() => {
    searchSeq.current += 1;
    searchAbortRef.current?.abort();
    suggestAbortRef.current?.abort();
    lastDeepLink.current = '||';
    clear();
    setInput('');
    setError(null);
    setLoading(false);
    router.push('/', { scroll: false });
  }, [clear, router]);

  /*
   * Widen a narrow verdict to every text and re-run the search, so the answer
   * on screen and the scope in the URL change together. Changing only the store
   * used to leave `&texts=quran` in the address bar — a link that restored the
   * narrow verdict the reader had just rejected.
   */
  const widenAllTexts = useCallback(() => {
    allTexts();
    if (query) void runSearch(query, TEXT_IDS);
  }, [allTexts, query, runSearch]);

  /*
   * Deep links, in order of specificity:
   *   ?text= / ?url= — a reference shared into Ilm from another app (manifest
   *                    share_target). A passage permalink opens the passage;
   *                    anything else is searched, the same as ?q=.
   *   ?texts=        — the corpus scope of a shared search, so a narrowed verdict
   *                    is not silently widened when the link is opened.
   *   ?q=            — an ordinary search link.
   */
  useEffect(() => {
    const textsParam = params.get('texts');
    // Validate against the schema, not the six-corpus UI list: a link scoped
    // to a hadith corpus must not be silently widened to the reader's last
    // search just because this deployment does not show that pill.
    const fromLink = textsParam ? textsParam.split(',').filter(isValidTextId) : [];
    const scope = fromLink.length ? fromLink : activeTexts;

    const sharedUrl = params.get('url')?.trim();
    // A permalink from Ilm is a navigation, not a question.
    if (sharedUrl) {
      try {
        const match = new URL(sharedUrl, window.location.origin).pathname.match(/\/passage\/(.+)$/);
        if (match) {
          router.push(`/passage/${match[1]}`);
          return;
        }
      } catch {
        // A malformed URL is just text; it falls through to the query below.
      }
    }

    // The OS decides which fields it sends. Prefer its text, then the page
    // title, then what is left of the URL, then an ordinary ?q= link. Without
    // this chain a share that carries only a URL lands on an empty page.
    const q = params.get('q');
    const literalParam = params.get('literal');
    const incoming =
      params.get('text')?.trim() ||
      params.get('title')?.trim() ||
      (sharedUrl ? sharedUrl.replace(/^https?:\/\/[^/]+\//, '').trim() : '') ||
      q;

    // runSearch rewrites the URL to the canonical form. Without this guard the
    // rewrite re-triggers the same deep link forever, and a link that carries a
    // scope or a literal mode would be re-run under the reader's own defaults.
    const signature = `${incoming ?? ''}|${textsParam ?? ''}|${literalParam ?? ''}`;
    if (signature === lastDeepLink.current) return;
    lastDeepLink.current = signature;
    if (fromLink.length) setActiveTexts(fromLink);

    if (incoming?.trim()) {
      const candidate = incoming.trim();
      // A shared citation is a passage, not a search for the words in its
      // reference — the same distinction the composer makes.
      const parsed = parseCitation(candidate);
      if (parsed.length === 1) {
        router.push(`/passage/${parsed[0].passageKey.split(':').map(encodeURIComponent).join('/')}`);
        return;
      }
      setInput(candidate);
      // A literal link must stay literal on the recipient's device, whatever
      // that device's connection prefers.
      const semanticFromLink = literalParam === null ? null : literalParam !== '1';
      if (semanticFromLink !== null) {
        setSemanticOverridden(true);
        setSemantic(semanticFromLink);
      }
      void runSearch(candidate, scope, semanticFromLink ?? effectiveSemantic);
    } else {
      // Clean `/` URL with no query parameters: always return to the main
      // landing page instead of leaving stale results on screen.
      searchSeq.current += 1;
      clear();
      setInput('');
      setError(null);
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // One keyboard shortcut for the one entry point: focus the same field a
  // first-time reader taps. `/` is skipped while typing so ordinary prose and
  // scripture searches are not interrupted.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '');
      const shortcut = (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !typing);
      if (!shortcut) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setShortcutLabel(getShortcutLabel());
  }, []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === 'read') {
      void openReadingRoom(input);
      return;
    }
    void runSearch(input, activeTexts);
  };

  const openReadingRoom = async (term: string) => {
    setJumpLoading(true);
    try {
      router.push(await resolveReadingJump(term));
    } finally {
      setJumpLoading(false);
    }
  };

  // The deep-read mode is a launcher: the Savant page reads ?scope and ?q and
  // runs it there, so the landing does not grow a second copy of that flow.
  const launchDeepRead = () => {
    const params = new URLSearchParams({ scope: deepScope });
    const trimmed = input.trim();
    if (trimmed.length >= 3) params.set('q', trimmed);
    router.push(`/savant?${params.toString()}`);
  };

  const results = response?.results ?? [];
  const hasSearched = Boolean(query) && !loading;

  // Coverage labels a result that exists; fetch it only then, deduplicated.
  useEffect(() => {
    if (response) void ensureCoverage();
  }, [response, ensureCoverage]);

  // Debounce autocomplete: one literal lookup per pause, never per keystroke.
  // In-flight suggest is aborted on the next keystroke; results are memoised
  // per normalized prefix so retyping a prefix costs nothing.
  useEffect(() => {
    const value = input.trim();
    if (value.length < 2 || hasSearched || mode !== 'search') {
      setSuggestions([]);
      return;
    }
    const memoKey = value.toLowerCase().replace(/\s+/g, ' ');
    const memo = suggestMemoRef.current.get(memoKey);
    if (memo) {
      setSuggestions(memo);
      return;
    }
    const timer = setTimeout(() => {
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      api
        .suggest(value, 5, { signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return;
          const memoMap = suggestMemoRef.current;
          memoMap.delete(memoKey);
          memoMap.set(memoKey, result.suggestions);
          while (memoMap.size > 50) {
            const oldest = memoMap.keys().next().value;
            if (oldest === undefined) break;
            memoMap.delete(oldest);
          }
          setSuggestions(result.suggestions);
        })
        .catch((error) => {
          if (controller.signal.aborted || (error instanceof ApiError && error.code === 'ABORTED')) return;
          setSuggestions([]);
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      suggestAbortRef.current?.abort();
    };
  }, [input, hasSearched, mode]);
  const trayFull = passageKeys.length >= 8;

  // Forty result rows are a lot to render at once on a phone. Start with a
  // screenful and grow as the sentinel comes into view; the full result count
  // above still says how many passages matched.
  const [visibleResults, setVisibleResults] = useState(12);
  const { ref: moreResultsRef, inView: moreResultsInView } = useInView<HTMLDivElement>();
  useEffect(() => {
    setVisibleResults(12);
  }, [response]);
  useEffect(() => {
    if (moreResultsInView) setVisibleResults((count) => Math.min(count + 12, results.length));
  }, [moreResultsInView, results.length]);

  // The composer's own text field, duplicated into state that resets on submit so
  // that a sent question leaves the field empty the way a chat composer does.
  /*
   * A reference is offered as a jump, not run as a search.
   *
   * "John 3:16" typed into a full-text box returns ranked matches for the words
   * John, 3 and 16, which is not what anyone typing a reference wants. The offer
   * sits above the input so the reader sees the verse before clicking, and it is
   * dismissible so a phrase that merely looks like a reference is not in the way.
   */
  const composer = (
    <>
    {!hasSearched && input.trim().length > 2 ? (
      <CitationJump value={input} onDismiss={() => setInput(input)} />
    ) : null}
    <form onSubmit={submit} className="composer composer-hero">
      <Search className="h-[18px] w-[18px] shrink-0 text-fg-faint" />
      <input
        value={input}
        onChange={(e) => setInput(e.target.value)}
        ref={inputRef}
        placeholder={mode === 'read' ? rt('jumpPlaceholder') : t('placeholder')}
        aria-label={mode === 'read' ? rt('jumpLabel') : t('heroSearchLabel')}
        className="composer-input"
      />
      {input ? (
        <button
          type="button"
          onClick={() => setInput('')}
          className="icon-btn h-7 w-7"
          aria-label={t('clear')}
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
      {/* The shortcut, inside the field it acts on, rather than orphaned text. */}
      {!hasSearched ? (
        <kbd
          dir="ltr"
          className="hidden shrink-0 rounded-md border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-fg-faint sm:inline-block"
        >
          {shortcutLabel}
        </kbd>
      ) : null}
      <button
        type="submit"
        disabled={loading || jumpLoading || (!input.trim() && mode !== 'read')}
        aria-label={mode === 'read' ? rt('openReadingRoom') : t('searchAction')}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-40"
      >
        {loading || jumpLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === 'read' ? <BookOpen className="h-4 w-4" /> : <ArrowRight className="h-4 w-4 rtl:rotate-180" />}
      </button>
    </form>
    {!hasSearched && suggestions.length > 0 ? (
      <div className="no-scrollbar mt-2 flex flex-nowrap gap-1.5 overflow-x-auto px-1">
        {suggestions.slice(0, 5).map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => {
              setInput(suggestion);
              void runSearch(suggestion, activeTexts);
            }}
            className="toggle-pill shrink-0 snap-start"
          >
            {suggestion}
          </button>
        ))}
      </div>
    ) : null}
    </>
  );

  const textFilters = (
    <div className="no-scrollbar -mx-1 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
      <span className="mr-1 shrink-0 text-[11px] font-medium uppercase tracking-wider text-fg-faint">{t('textsRail')}</span>
      <button
        type="button"
        onClick={() => {
          setActiveTexts(TEXT_IDS);
          if (query) void runSearch(query, TEXT_IDS);
        }}
        className={cn(
          'toggle-pill shrink-0 snap-start',
          activeTexts.length === TEXT_IDS.length ? 'toggle-pill-on' : 'toggle-pill-off'
        )}
      >
        {t('allTexts')}
      </button>
      <button
        type="button"
        onClick={() => {
          const abrahamic: TextId[] = ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch'];
          setActiveTexts(abrahamic);
          if (query) void runSearch(query, abrahamic);
        }}
        className={cn(
          'toggle-pill shrink-0 snap-start',
          activeTexts.length === 6 && !activeTexts.includes('gita') ? 'toggle-pill-on' : 'toggle-pill-off'
        )}
      >
        {t('abrahamic')}
      </button>
      <button
        type="button"
        onClick={() => {
          const dharmic: TextId[] = ['gita', 'dhammapada', 'tao'];
          setActiveTexts(dharmic);
          if (query) void runSearch(query, dharmic);
        }}
        className={cn(
          'toggle-pill shrink-0 snap-start',
          activeTexts.length === 3 && activeTexts.includes('gita') ? 'toggle-pill-on' : 'toggle-pill-off'
        )}
      >
        {t('dharmic')}
      </button>
      <span className="mx-0.5 h-3.5 w-px shrink-0 bg-line" aria-hidden />
      {TEXT_IDS.map((textId) => {
        const on = activeTexts.includes(textId);
        const missing = unindexed?.includes(textId) ?? false;
        return (
          <button
            key={textId}
            type="button"
            disabled={missing}
            onClick={() => {
              toggleText(textId);
              if (query) {
                void runSearch(query, activeTexts.includes(textId) ? activeTexts.filter((t) => t !== textId) : [...activeTexts, textId]);
              }
            }}
            aria-pressed={on}
            title={
              missing ? t('missingTextHint') : undefined
            }
            className={cn(
              'toggle-pill shrink-0 snap-start',
              missing
                ? 'cursor-not-allowed text-fg-faint/60 line-through decoration-fg-faint/40'
                : on
                  ? 'toggle-pill-on'
                  : 'toggle-pill-off'
            )}
          >
            {getTextLabel(textId, true)}
          </button>
        );
      })}
    </div>
  );

  return (
    <Shell landing={!hasSearched}>
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col px-5 pb-40 sm:px-8">
        {/* The landing state. A greeting and a handful of things to try, which is
            what makes the tool usable without reading any instructions. */}
        {!hasSearched ? (
          <div className="hero-ambient relative mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center rounded-3xl py-10 text-center">
            {/* The seal, barely there: a watermark that cannot compete with text. */}
            <Image
              src="/brand/yada-ilm-seal.png"
              alt=""
              aria-hidden
              width={420}
              height={360}
              className="pointer-events-none absolute inset-0 m-auto h-auto w-[70%] max-w-[420px] opacity-[0.04] dark:opacity-[0.06]"
            />

            <div className="relative flex flex-col items-center">
              <Image
                src={logoSrc}
                alt=""
                width={56}
                height={56}
                className="h-14 w-14"
                priority
              />
              <p className="mt-3 flex items-center gap-2 text-sm text-fg-muted" aria-label="ידע · علم · ILM">
                <span dir="rtl" lang="he" className="font-hebrew">ידע</span>
                <span aria-hidden>·</span>
                <span dir="rtl" lang="ar" className="font-arabic">علم</span>
                <span aria-hidden>·</span>
                <span dir="ltr" lang="en">ILM</span>
              </p>

              <h1 className="mt-5 text-balance text-[32px] font-medium tracking-tight sm:text-[40px]">
                {t('heroTitle')}
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-fg-muted sm:text-base">
                {t('heroSubtitle')}
              </p>
            </div>

            <div className="relative mt-8 w-full text-start">
              <div
                role="tablist"
                aria-label={t('modeLabel')}
                className="mx-auto mb-3 flex w-fit rounded-full border border-line bg-panel p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'search'}
                  onClick={() => setMode('search')}
                  className={cn(
                    'rounded-full px-4 py-1.5 text-xs font-medium transition-colors',
                    mode === 'search' ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                  )}
                >
                  {t('modeSearch')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'read'}
                  onClick={() => setMode('read')}
                  className={cn(
                    'rounded-full px-3 py-1.5 text-xs font-medium transition-colors sm:px-4',
                    mode === 'read' ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                  )}
                >
                  {rt('modeRead')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'deepRead'}
                  onClick={() => setMode('deepRead')}
                  className={cn(
                    'rounded-full px-4 py-1.5 text-xs font-medium transition-colors',
                    mode === 'deepRead' ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                  )}
                >
                  {t('modeDeepRead')}
                </button>
              </div>

              {mode === 'search' ? (
                <>
                  {composer}
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => router.push('/library')}
                      className="inline-flex items-center gap-1 text-accent hover:underline"
                    >
                      {rt('readTheTexts')}
                      <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('deepRead')}
                      className="inline-flex items-center gap-1 text-fg-muted hover:text-accent hover:underline"
                    >
                      {t('tryDeepRead')}
                      <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden />
                    </button>
                  </div>
                </>
              ) : mode === 'read' ? (
                composer
              ) : (
                <div className="flex flex-col gap-2 rounded-2xl border border-line bg-raised p-3 shadow-sm sm:flex-row sm:items-center">
                  <label className="sr-only" htmlFor="deep-read-scope">{t('deepReadScope')}</label>
                  <select
                    id="deep-read-scope"
                    value={deepScope}
                    onChange={(event) => setDeepScope(event.target.value)}
                    className="h-10 shrink-0 rounded-xl border border-line bg-bg px-3 text-sm text-fg outline-none focus:border-accent"
                  >
                    {DEEP_READ_SCOPES.map((option) => (
                      <option key={option.id} value={option.id}>{t(option.labelKey)}</option>
                    ))}
                  </select>
                  <input
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') launchDeepRead();
                    }}
                    placeholder={t('deepReadPlaceholder')}
                    aria-label={t('deepReadPlaceholder')}
                    className="h-10 min-w-0 flex-1 rounded-xl bg-transparent px-2 text-sm text-fg outline-none placeholder:text-fg-faint"
                  />
                  <button
                    type="button"
                    onClick={launchDeepRead}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden />
                    {t('runDeepRead')}
                  </button>
                </div>
              )}
            </div>

            {/* Quiet proof instead of three cards. */}
            <ul className="relative mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12px] text-fg-faint">
              {(['trustPrimary', 'trustLanguages', 'trustCitations', 'trustProse'] as const).map((key, i) => (
                <li key={key} className="flex items-center gap-2">
                  {i > 0 ? <span aria-hidden className="h-1 w-1 rounded-full bg-line" /> : null}
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
            <ReadingRoomShelf />
            <Link
              href="/developers"
              className="relative mt-2 text-xs text-fg-muted underline underline-offset-4 hover:text-accent"
            >
              {t('howItWorks')}
            </Link>


            {/*
                Silence by default, explicit when narrowed.

                The text pills used to sit under the input on arrival, which made
                choosing a corpus a step you took before you had seen anything — and
                on a product that searches all eleven, the default is all eleven. Most
                readers never touched them, so most readers were shown a control they
                did not need on the way to the thing they came for.

                Now nothing appears unless the search is genuinely narrowed, and
                then it says so and offers the way back. A narrower search that was
                silently left on from a previous visit is the one case where a
                visible control is the point, so that is the only case that gets one.
            */}
            {narrowedFromDefault ? (
              <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-fg-faint">
                <span>{t('searchingScope', { active: activeTexts.length, total: TEXT_IDS.length })}</span>
                <button
                  type="button"
                  onClick={() => {
                    allTexts();
                    if (query) void runSearch(query, TEXT_IDS);
                  }}
                  className="text-accent underline underline-offset-2"
                >
                  {t('widenFilters')}
                </button>
              </p>
            ) : null}

            {/*
                One entry point on arrival. The suggestions, topics and theme
                chips are all useful, but stacked under the input they turned a
                one-field page into a wall of choices. A native disclosure keeps
                them one tap away without competing with the search box.
            */}
          </div>
        ) : (
          <>
            {/* The question, as a bubble on the right, so the page reads as a
                question and an answer rather than as a report.

                h1 rather than p, because this state replaced the landing page's
                h1 rather than adding to it: without it a screen reader arriving
                here meets an h2 with no h1 above it, and the page has no name
                in the document outline. The styling is unchanged. */}
            <div className="flex items-start gap-2 pt-8">
              <h1 className="bubble text-[15px] font-normal">{query}</h1>
              <button
                type="button"
                onClick={() => {
                  setInput(query);
                  void runSearch(query, activeTexts);
                }}
                className="icon-btn mt-1"
                aria-label={t('searchAgain')}
                title={t('searchAgain')}
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={resetToHome}
                className="icon-btn mt-1"
                aria-label={t('clear')}
                title={t('clear')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!loading && query ? (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Link
                  href={`/ask?q=${encodeURIComponent(query)}`}
                  className="glass-surface inline-flex items-center gap-2 rounded-full border border-accent/30 px-3.5 py-1.5 text-xs font-medium text-accent transition-transform hover:-translate-y-0.5 hover:border-accent/60 active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{t('crossExamineCta')}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                </Link>
              </div>
            ) : null}

            {localIndexNotice ? (
              <p
                role="status"
                aria-live="polite"
                className="mt-4 rounded-xl border border-line bg-status-info-soft px-3.5 py-2.5 text-xs text-status-info"
              >
                {localIndexNotice}
              </p>
            ) : null}

            {error ? (
              <div className="mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="flex-1">
                  {error === 'rate-limited'
                    ? t('rateLimited')
                    : error === 'search-failed'
                      ? t('searchFailed')
                      : error}
                </span>
                {error === 'rate-limited' ? (
                  <button
                    type="button"
                    onClick={() => void runSearch(input, activeTexts, effectiveSemantic)}
                    className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40"
                  >
                    {t('retry')}
                  </button>
                ) : null}
              </div>
            ) : null}

            {trayFull ? <p className="mt-6 text-xs text-fg-muted">{t('trayFull')}</p> : null}

            {loading ? (
              <SearchResultSkeleton label={t('searching')} />
            ) : results.length > 0 ? (
              <>
                <div className="mt-6 flex flex-wrap items-center gap-3 border-b border-line pb-3">
                  {/*
                      Under an `unaddressed` verdict these are not results, and the
                      header calling them results is the same conflation the panel
                      exists to prevent: a reader sees "5 results" above a list they
                      are told does not answer the question, and the count lends them
                      the authority the panel just declined to claim. They are the
                      closest matches, so that is what it says. */}
                  <span className="text-sm text-fg-muted">
                    {response?.verdict === 'unaddressed' ? (
                      <>
                        <span className="font-medium text-fg">{response?.total.toLocaleString()}</span>{' '}
                        {response?.total === 1 ? t('closestMatch') : t('closestMatches')}
                      </>
                    ) : (
                      <>
                        <span className="font-medium text-fg">{response?.total.toLocaleString()}</span> result
                        {response?.total === 1 ? '' : 's'}
                      </>
                    )}
                  </span>
                  {/*
                      Provenance stays; the control does not.

                      "Ranked by meaning" is a disclosure about how this list was
                      produced, and it is one of the few things this product is for, so
                      it stays. It stops being a pill with a background colour and
                      becomes a phrase in the same line as the count, because it is
                      information about the results rather than a control on them.
                  */}
                  <span className="text-xs text-fg-faint">
                    {response?.rerankSource === 'jev' || response?.rerankSource === 'local'
                      ? t('rankedByMeaning')
                      : t('literalRanking')}
                  </span>
                  {response?.matchMode === 'relaxed' ? <RelaxedChip /> : null}
                  <span className="text-xs text-fg-faint tabular-nums">{response?.tookMs}ms</span>
                  <button
                    type="button"
                    onClick={() => setNarrowOpen((v) => !v)}
                    aria-expanded={narrowOpen}
                    className={cn(
                      'ms-auto text-xs text-fg-faint underline-offset-2 transition-colors hover:text-accent hover:underline',
                      narrowedFromDefault && 'text-accent'
                    )}
                  >
                    {narrowedFromDefault ? t('narrowed', { count: activeTexts.length }) : t('narrow')}
                  </button>
                </div>

                {/*
                    The controls, after the results and behind one word.

                    Both of these are worth having and neither is worth interrupting
                    for. Which texts to search is a choice most readers make with the
                    default and never revisit; whether to rank by meaning is a choice
                    for the person who wants exact phrases. So they live here, once
                    there is something on screen to act on, and they say what is
                    currently in effect rather than presenting themselves as a form to
                    fill in.
                */}
                {narrowOpen ? (
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-raised px-3 py-2.5">
                    {textFilters}
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-fg-faint">
                      <input
                        type="checkbox"
                        checked={effectiveSemantic}
                        onChange={(e) => {
                          setSemanticOverridden(true);
                          setSemantic(e.target.checked);
                        }}
                        className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                      />
                      {t('rankByMeaning')}
                    </label>
                    {slowConnection && !semanticOverridden ? (
                      <span className="w-full text-[11px] text-fg-faint">{t('slowNetwork')}</span>
                    ) : null}
                  </div>
                ) : null}

                {/*
                    Both verdicts travel with the results rather than above or below
                    them. `partial` used to be a banner that scrolled off, so by the
                    twentieth result — the one a reader was about to quote — the
                    warning that every result is a lead had left the screen.

                    `unaddressed` is the case that matters most and it was arriving
                    with results, because a corpus that does not address a question
                    still contains its closest words. Those results were being
                    suppressed, which hid exactly the pairing the feature is for:
                    nothing here, and here is the neighbourhood instead. */}
                {response?.verdict === 'unaddressed' || response?.verdict === 'partial' ? (
                  <VerdictPanel
                    className="mt-4"
                    verdict={response.verdict}
                    source={response.rerankSource}
                    searchedPassages={searched ?? undefined}
                    texts={activeTexts}
                    expandedTheme={response.expandedTheme}
                    widenedTerms={response.widenedTerms}
                    suggestions={response.suggestions}
                    narrowed={activeTexts.length < TEXT_IDS.length}
                    hasResults={results.length > 0}
                    onWiden={widenAllTexts}
                    onPick={(term) => {
                      setInput(term);
                      void runSearch(term, activeTexts);
                    }}
                  />
                ) : null}

                <div className="mt-2">
                  {results.slice(0, visibleResults).map((result) => (
                    <PassageCard
                      key={result.passage.id}
                      passage={result.passage}
                      score={result.score}
                      semanticScore={result.semanticScore}
                      textScore={result.textScore}
                      // Which field earned the hit, so a result found in the
                      // Hebrew or Arabic can say so rather than leaving the reader
                      // to wonder why an English paragraph answered a Hebrew word.
                      matchedIn={result.matchedFields}
                      query={query}
                      inComparison={has(result.passage.passageKey)}
                      onToggleCompare={toggle}
                    />
                  ))}
                  {visibleResults < results.length ? (
                    <div ref={moreResultsRef} aria-hidden className="h-1" />
                  ) : null}
                </div>
              </>
            ) : response?.verdict === 'unaddressed' ? (
              /*
               * Unaddressed with nothing to show: the panel alone, and its copy
               * says so rather than promising passages below. Promoted out of
               * `Empty` and given a receipt, because an `Empty` box presents a real
               * answer as a failure to find one — backwards for the one capability
               * no competitor will build, since it costs them a session.
               */
              <VerdictPanel
                className="mt-6"
                verdict="unaddressed"
                source={response.rerankSource}
                searchedPassages={searched ?? undefined}
                texts={activeTexts}
                expandedTheme={response.expandedTheme}
                widenedTerms={response.widenedTerms}
                suggestions={response.suggestions}
                hasResults={false}
                narrowed={activeTexts.length < TEXT_IDS.length}
                onWiden={widenAllTexts}
                onPick={(term) => {
                  setInput(term);
                  void runSearch(term, activeTexts);
                }}
              />
            ) : (
              <div className="mt-8">
                <Empty icon={Search} title={t('nothingMatched')}>
                  {unindexed && unindexed.length > 0
                    ? t('nothingMatchedLimited', {
                        indexed: TEXT_IDS.length - unindexed.length,
                        total: TEXT_IDS.length,
                      })
                    : t('nothingMatchedBody')}
                </Empty>
              </div>
            )}
          </>
        )}
      </div>

      {/* The composer stays within reach once results are on screen, the way it
          does in every chat-shaped tool. Backdrop blur so results remain readable
          underneath it. */}
      {hasSearched ? (
        <div
          className={cn(
            'pointer-events-none fixed inset-x-0 z-30 bg-gradient-to-t from-bg via-bg/95 to-transparent px-5 pb-5 pt-10 sm:px-8',
            // Three fixed controls share the bottom edge. The composer yields
            // to the tray first, and to a playing podcast before that, so the
            // thing the reader is typing into is never covered.
            passageKeys.length > 0 && podcastSegments.length > 0
              ? 'bottom-44'
              : passageKeys.length > 0
                ? 'bottom-24'
                : podcastSegments.length > 0
                  ? 'bottom-32'
                  : 'bottom-0'
          )}
        >
          <div className="pointer-events-auto mx-auto w-full max-w-3xl">
            {composer}
          </div>
        </div>
      ) : null}
      <InstallApp />
    </Shell>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<Shell><div className="mx-auto max-w-3xl px-5 py-16"><div className="skeleton h-8 w-56" /></div></Shell>}>
      <SearchInner />
    </Suspense>
  );
}
