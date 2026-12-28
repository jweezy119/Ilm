'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  FileText,
  Loader2,
  Printer,
  Route,
  Scale,
  Search,
  Sparkles,
} from 'lucide-react';
import { TRADITION_FAMILIES } from '@ilm/shared/constants';
import { CORPUS_MANIFEST } from '@ilm/shared';
import type { CrossExaminationResponse, TextId, TraditionFamily } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { ShareCardButton } from '@/components/ShareCardButton';
import { SupportBanner } from '@/components/SupportBanner';

const traditions = CORPUS_MANIFEST.traditionsCount;
import { ScoreExplainer } from '@/components/ScoreExplainer';
import { SourceBadge } from '@/components/SourceBadge';
import { SaveButton } from '@/components/SaveButton';
import { CopyQuoteButton } from '@/components/CopyQuoteButton';
import { AddToJourney } from '@/components/AddToJourney';
import { PassageContextDrawer } from '@/components/PassageContextDrawer';
import { useComparisonStore, useJourneysStore } from '@/store';
import { crossExamineToMarkdown, pickTopCrossExamineKeys } from '@/lib/share-export';
import { sendQuerySignal } from '@/lib/signals';
import { cn, getTextChipClass, getTextLabel, percent } from '@/lib/utils';

const STARTER_QUESTIONS = [
  'forgiveness of enemies',
  'grief and suffering',
  'mercy and compassion',
  'charity to the poor',
  'creation of light',
  'seeking wisdom',
  'humility and pride',
  'fasting and restraint',
  'justice for the orphan',
  'honouring parents',
];

const VERDICT_BADGE: Record<string, string> = {
  addressed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  partial: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20',
  unaddressed: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/20',
  unknown: 'bg-panel text-fg-muted border-line',
};

const VERDICT_KEY: Record<string, string> = {
  addressed: 'verdictAddressed',
  partial: 'verdictPartial',
  unaddressed: 'verdictUnaddressed',
  unknown: 'verdictUnknown',
};

function AskInner() {
  const router = useRouter();
  const params = useSearchParams();
  const locale = useLocale();
  const t = useTranslations('crossExamine');
  const { toggle, has } = useComparisonStore();
  const createJourney = useJourneysStore((s) => s.create);

  const urlQuery = (params.get('q') ?? '').trim();
  const [input, setInput] = useState(urlQuery);
  const [result, setResult] = useState<CrossExaminationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [launchingJourney, setLaunchingJourney] = useState(false);
  const [familyFilter, setFamilyFilter] = useState<'all' | TraditionFamily>('all');
  const seqRef = useRef(0);

  const run = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setResult(null);
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.crossExamine(trimmed);
      if (seq !== seqRef.current) return;
      setResult(data);
    } catch (caught) {
      if (seq !== seqRef.current) return;
      setResult(null);
      setError(caught instanceof ApiError ? caught.message : t('failed'));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    setInput(urlQuery);
    if (urlQuery.length >= 2) {
      void run(urlQuery);
    } else {
      setResult(null);
    }
  }, [urlQuery, run]);

  const submitQuery = useCallback(
    (q: string) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) return;
      router.push(`/ask?q=${encodeURIComponent(trimmed)}`, { scroll: false });
    },
    [router]
  );

  const topKeys = useMemo(() => pickTopCrossExamineKeys(result, 8), [result]);
  const compareHref = useMemo(
    () => (topKeys.length >= 2 ? `/compare?keys=${topKeys.map(encodeURIComponent).join(',')}` : null),
    [topKeys]
  );
  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined' || !urlQuery) return '';
    return `${window.location.origin}/${locale}/ask?q=${encodeURIComponent(urlQuery)}`;
  }, [locale, urlQuery]);

  const copyMarkdown = useCallback(async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(crossExamineToMarkdown(result, shareUrl || undefined));
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  }, [result, shareUrl]);

  const corpusEntries = useMemo(() => {
    if (!result) return [];
    const all = Object.entries(result.resultsByCorpus).filter(([, c]) => c && c.passages.length > 0);
    if (familyFilter === 'all') return all;
    const allowed = new Set<string>(TRADITION_FAMILIES[familyFilter].texts);
    return all.filter(([textId]) => allowed.has(textId));
  }, [result, familyFilter]);

  const silentCorpora = useMemo(
    () => corpusEntries.filter(([, c]) => c.verdict === 'unaddressed').map(([id]) => id as TextId),
    [corpusEntries]
  );

  const startJourneyFromAsk = useCallback(async () => {
    if (!result || launchingJourney) return;
    const keys = corpusEntries
      .map(([, c]) => c.passages[0]?.passage.passageKey)
      .filter((k): k is string => Boolean(k))
      .slice(0, 9);
    if (keys.length === 0) return;

    setLaunchingJourney(true);
    try {
      const title = `Ask: ${result.query}`.slice(0, 76);
      // One batch call, not one request per passage: the store's create already
      // sends the initial keys through the batch endpoint.
      const created = await createJourney(title, `Cross-examined across ${keys.length} texts in ${traditions} traditions.`, keys);
      router.push(`/journeys/${encodeURIComponent(created.id)}?mode=walk`);
    } catch {
      setError('Could not create a Journey from these results.');
    } finally {
      setLaunchingJourney(false);
    }
  }, [result, launchingJourney, corpusEntries, createJourney, router]);

  return (
    <Page wide>
      <PageHeader
        title={t('title')}
        description={t('intro')}
        action={
          result && shareUrl ? (
            <div className="flex flex-wrap items-center gap-2">
              {corpusEntries.length > 0 ? (
                <button
                  type="button"
                  disabled={launchingJourney}
                  onClick={() => void startJourneyFromAsk()}
                  className="btn btn-primary"
                >
                  {launchingJourney ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Route className="h-4 w-4" aria-hidden />
                  )}
                  Start a Journey ({Math.min(corpusEntries.length, 9)})
                </button>
              ) : null}
              {compareHref ? (
                <Link href={compareHref} className="btn btn-secondary">
                  <Scale className="h-4 w-4" aria-hidden />
                  Compare top {topKeys.length}
                </Link>
              ) : null}
              {topKeys.length > 0 ? (
                <Link href={`/brief?q=${encodeURIComponent(result.query)}`} className="btn btn-primary">
                  <FileText className="h-4 w-4" aria-hidden />
                  Brief
                </Link>
              ) : null}
              {topKeys.length > 0 ? (
                <AddToJourney
                  passageKeys={topKeys}
                  defaultNewName={result.query}
                  align="end"
                />
              ) : null}
              <button
                type="button"
                onClick={() => void copyMarkdown()}
                className="btn btn-secondary"
              >
                {copiedMd ? <Check className="h-4 w-4" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                {copiedMd ? 'Copied Markdown' : 'Markdown'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="btn btn-secondary print:hidden"
              >
                <Printer className="h-4 w-4" aria-hidden />
                Print / PDF
              </button>
              <ShareCardButton
                cardUrl={`/og/ask?q=${encodeURIComponent(result.query)}`}
                filename={`ilm-ask-${result.query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`}
                title={`Cross-Examine: “${result.query}” · Ilm`}
                shareText={`How ${traditions} sacred traditions address “${result.query}” — primary sources side by side, zero generated prose.`}
                shareUrl={shareUrl}
              />
            </div>
          ) : undefined
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuery(input);
        }}
        className="mb-6 flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute inset-y-0 start-3.5 my-auto h-4 w-4 text-fg-faint" aria-hidden />
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('placeholder')}
            aria-label={t('title')}
            className="h-11 w-full rounded-xl border border-line bg-panel ps-10 pe-4 text-sm text-fg outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </div>
        <button
          type="submit"
          disabled={loading || input.trim().length < 2}
          className="btn btn-primary h-11 px-5"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
          {t('ask')}
        </button>
      </form>

      {!urlQuery && !loading ? (
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <p className="mb-3 text-xs font-medium uppercase tracking-wider text-fg-faint">
            Starter questions
          </p>
          <div className="flex flex-wrap gap-2">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => submitQuery(q)}
                className="rounded-full border border-line bg-bg px-3.5 py-1.5 text-sm text-fg transition-colors hover:border-accent/50 hover:bg-panel"
              >
                {q}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {error ? (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-4 py-4" aria-live="polite" aria-busy="true">
          <div className="flex items-center gap-2 text-sm text-fg-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
            {t('analyzing')}
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3 rounded-2xl border border-line bg-bg p-4">
                <div className="flex items-center justify-between">
                  <div className="skeleton h-5 w-24" />
                  <div className="skeleton h-5 w-16 rounded-full" />
                </div>
                <div className="skeleton h-3.5 w-full" />
                <div className="skeleton h-3.5 w-5/6" />
                <div className="skeleton h-3.5 w-2/3" />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {result && !loading ? (
        <div className="animate-fade-up space-y-6">
          {/* Verdict Summary Strip */}
          <section className="glass-surface rounded-2xl border border-line p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent" aria-hidden />
                <span className="text-sm font-semibold">“{result.query}”</span>
                <div className="ms-1 inline-flex rounded-full border border-line bg-bg p-0.5 text-[11px]">
                  {(['all', 'abrahamic', 'dharmic_eastern'] as const).map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      onClick={() => setFamilyFilter(fam)}
                      className={cn(
                        'rounded-full px-2.5 py-0.5 font-medium transition-colors',
                        familyFilter === fam ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                      )}
                    >
                      {fam === 'all' ? 'All traditions' : TRADITION_FAMILIES[fam].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-fg-faint">
                <SourceBadge source={result.source} />
                <ScoreExplainer source={result.source} />
              </div>
            </div>

            {corpusEntries.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {corpusEntries.map(([textId, corpus]) => (
                  <a
                    key={textId}
                    href={`#corpus-${textId}`}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:opacity-90',
                      VERDICT_BADGE[corpus.verdict] ?? VERDICT_BADGE.unknown
                    )}
                  >
                    <span>{getTextLabel(textId as TextId)}</span>
                    <span className="uppercase tracking-wider opacity-80">
                      {t(VERDICT_KEY[corpus.verdict] ?? 'verdictUnknown')}
                    </span>
                  </a>
                ))}
              </div>
            ) : null}

            {silentCorpora.length > 0 ? (
              <p className="mt-3 border-t border-line/60 pt-2.5 text-xs text-fg-muted">
                <strong className="font-medium text-fg">Silence Test:</strong>{' '}
                {silentCorpora.map((id) => getTextLabel(id, true)).join(', ')}{' '}
                {silentCorpora.length === 1 ? 'was' : 'were'} judged <span className="font-mono">unaddressed</span> — Ilm reports silence honestly instead of forcing a weak match.
              </p>
            ) : null}
          </section>

          {corpusEntries.length === 0 ? (
            <Empty icon={Copy} title={t('noAnswer')}>
              Try broadening your phrasing or switching to{' '}
              <Link href={`/?q=${encodeURIComponent(result.query)}`} className="underline">
                unified search
              </Link>
              .
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {corpusEntries.map(([textId, corpus]) => (
                <section
                  id={`corpus-${textId}`}
                  key={textId}
                  className="float-tile flex flex-col rounded-2xl border border-line p-4"
                >
                  <header className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-2.5">
                    <span className={getTextChipClass(textId as TextId)}>
                      {getTextLabel(textId as TextId)}
                    </span>
                    <span
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest',
                        VERDICT_BADGE[corpus.verdict] ?? VERDICT_BADGE.unknown
                      )}
                    >
                      {t(VERDICT_KEY[corpus.verdict] ?? 'verdictUnknown')}
                    </span>
                  </header>

                  <ol className="flex-1 space-y-4">
                    {corpus.passages.slice(0, 3).map(({ passage, score }) => {
                      const href = `/passage/${passage.passageKey.split(':').map(encodeURIComponent).join('/')}`;
                      const inTray = has(passage.passageKey);
                      return (
                        <li key={passage.passageKey} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <Link
                              href={href}
                              onClick={() => sendQuerySignal(result.query, passage.passageKey, 'click')}
                              className="font-medium text-accent hover:underline"
                            >
                              {passage.book} {passage.chapter}:{passage.verse}
                            </Link>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-fg-faint">
                                {percent(score)}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!inTray) sendQuerySignal(result.query, passage.passageKey, 'compare');
                                  toggle(passage);
                                }}
                                aria-pressed={inTray}
                                title={inTray ? 'Remove from compare' : 'Add to compare'}
                                className={cn(
                                  'rounded border px-1.5 py-0.5 text-[11px] transition-colors',
                                  inTray
                                    ? 'border-accent bg-accent-soft text-accent'
                                    : 'border-line text-fg-muted hover:bg-panel'
                                )}
                              >
                                <Scale className="h-3 w-3" aria-hidden />
                              </button>
                              <CopyQuoteButton passage={passage} className="h-6 w-6" />
                              <SaveButton passageKey={passage.passageKey} />
                            </div>
                          </div>
                          <p className="text-sm leading-relaxed text-fg">
                            {passage.translation.length > 260
                              ? `${passage.translation.slice(0, 260)}…`
                              : passage.translation}
                          </p>
                          <PassageContextDrawer passageKey={passage.passageKey} windowSize={2} compact />
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ))}
            </div>
          )}
          <SupportBanner />
          <p className="text-center text-xs text-fg-faint">
            Ilm is an open-source, zero-prose library growing carefully one verified primary-source text at a time. Missing a tradition?{' '}
            <a
              href="https://github.com/jweezy119/Ilm/issues/new"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-accent"
            >
              Request or contribute a verified public-domain text on GitHub
            </a>
            .
          </p>
        </div>
      ) : null}
    </Page>
  );
}

export function AskClient() {
  return (
    <Suspense fallback={null}>
      <AskInner />
    </Suspense>
  );
}
