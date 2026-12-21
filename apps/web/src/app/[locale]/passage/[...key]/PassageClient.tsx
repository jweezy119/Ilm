'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from "react";
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { SaveButton } from '@/components/SaveButton';
import { CopyCitation } from '@/components/CopyCitation';

const FigureNotice = dynamic(
  () => import('@/components/RelatedPanel').then((m) => m.FigureNotice),
  { ssr: false }
);
const RelatedPanel = dynamic(
  () => import('@/components/RelatedPanel').then((m) => m.RelatedPanel),
  { ssr: false }
);
const ResearchToolsBar = dynamic(
  () => import('@/components/ResearchToolsBar').then((m) => m.ResearchToolsBar),
  { ssr: false }
);
const AddToJourney = dynamic(
  () => import('@/components/AddToJourney').then((m) => m.AddToJourney),
  { ssr: false }
);
const ShareCardButton = dynamic(
  () => import('@/components/ShareCardButton').then((m) => m.ShareCardButton),
  { ssr: false }
);
const ExportMenu = dynamic(
  () => import('@/components/ExportMenu').then((m) => m.ExportMenu),
  { ssr: false }
);
import { useParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ArrowRight, Compass, Loader2, Pause, Play, Scale, Sparkles } from 'lucide-react';
import type { CrossRef, Passage } from '@ilm/shared';
import { api, ApiError, type RecommendationExplanation } from '@/lib/api';
import { Page, PageHeader, Empty } from '@/components/Shell';
import { LookupableText, LEXICON_LANGUAGES } from '@/components/LexiconPanel';
const GlossableText = dynamic(
  () => import('@/components/GlossableText').then((m) => m.GlossableText),
  { ssr: false }
);
import { usePodcast } from '@/components/PodcastContext';
import { verseLabel } from '@/lib/reciters';
import { SourceBadge, SOURCE_SENTENCE } from '@/components/SourceBadge';
import { ScoreExplainer } from '@/components/ScoreExplainer';
import { TranslationSwitcher, useTranslationChoice } from '@/components/TranslationSwitcher';
import { ReadingComfortBar, useReadingScale } from '@/components/ReadingComfortBar';
import { ProvenanceCard } from '@/components/ProvenanceCard';
import { useSettingsStore } from '@/store';
import { track } from '@/lib/events';
import { cn, getTextChipClass, getTextDirection, getTextLabel, getScriptFont, percent, truncate, TEXT_STYLES } from '@/lib/utils';

/**
 * What produced a cross-reference, stated plainly.
 *
 * `ngram` is a verbatim text match, and calling it "derived" alongside a score of
 * 100% would misrepresent it — a reader would discount a finding a concordance
 * would confirm. It is a third thing, distinct from both a model's opinion and a
 * local guess, and it is the most checkable of the three because the matched words
 * are in the notes.
 */
const PRODUCED_BY_KEY: Record<string, string> = {
  jev: 'producedBy.jev',
  ngram: 'producedBy.ngram',
  manual: 'producedBy.manual',
  derived: 'producedBy.derived',
};

/**
 * Relationship names in words. `parallel` and `duplicate` are separated from
 * `quotation` deliberately: a text repeating itself, and the same verse appearing
 * in two collections, are not citations, and presenting them as ones would
 * overstate the corpus's lineage.
 */
const REFERENCE_LABEL_KEY: Record<string, string> = {
  quotation: 'referenceLabels.quotation',
  parallel: 'referenceLabels.parallel',
  duplicate: 'referenceLabels.duplicate',
  quote: 'referenceLabels.quotation',
  allusion: 'referenceLabels.allusion',
  thematic: 'referenceLabels.thematic',
  linguistic: 'referenceLabels.linguistic',
  narrative: 'referenceLabels.narrative',
  theological: 'referenceLabels.theological',
  historical: 'referenceLabels.historical',
};

/*
 * What each dimension is, matching the labels the API sends in its breakdown.
 *
 * The API words these honestly — "historical connection (not measured here)" and
 * "theological alignment (a subset of thematic resonance)" — because a dimension
 * carrying no weight and a dimension measured by the same classifier as its
 * neighbour both need saying out loud. Rendering the bare key here threw that away
 * in the one place the reader went looking for it.
 */
const DIMENSION_HELP_KEY: Record<string, string> = {
  thematic: 'dimensions.thematic',
  linguistic: 'dimensions.linguistic',
  historical: 'dimensions.historical',
  narrative: 'dimensions.narrative',
  theological: 'dimensions.theological',
};

export default function PassagePage({ initialPassage = null }: { initialPassage?: Passage | null }) {
  const params = useParams<{ key: string[] }>();
  const passageKey = (params?.key ?? []).map(decodeURIComponent).join(':');
  const hasMatchingInitial = Boolean(initialPassage && initialPassage.passageKey === passageKey);

  const [passage, setPassage] = useState<Passage | null>(hasMatchingInitial ? initialPassage : null);

  // One count per passage opened, keyed by the passage itself rather than by
  // the render that showed it.
  const openedPassageKey = passage?.passageKey;
  useEffect(() => {
    if (openedPassageKey) track('passage_open');
  }, [openedPassageKey]);

  /*
   * One call for the passage's figures and related passages. The panels below
   * accept these as initial data and fall back to their own fetch if the bundle
   * is unavailable, so a failure here is not a broken page.
   */
  const [context, setContext] = useState<Awaited<ReturnType<typeof api.passageStudy>> | null>(null);
  useEffect(() => {
    const id = passage?.id;
    if (!id) return;
    let cancelled = false;
    api
      .passageStudy(id)
      .then((bundle) => {
        if (!cancelled) setContext(bundle);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [passage?.id]);
  const copyLabel = useTranslations('library')('takeWithYou');
  const speechT = useTranslations('speech');
  const t = useTranslations('passage');
  const translation = useTranslationChoice(passage);
  const readingScale = useReadingScale();
  const [loading, setLoading] = useState(!hasMatchingInitial);
  const [error, setError] = useState<string | null>(null);
  const { queueId: activeQueueId, isPlaying: playerIsPlaying, playQueue, togglePlayback, setNavigationUrls } = usePodcast();
  const passageQueueId = passage ? `passage:${passage.passageKey}:${translation.active.name}` : null;
  const isThisPassageLoaded = Boolean(passageQueueId && activeQueueId === passageQueueId);
  const isThisPassagePlaying = isThisPassageLoaded && playerIsPlaying;

  useEffect(() => {
    if (!passageKey) return;
    if (initialPassage && initialPassage.passageKey === passageKey) {
      setPassage(initialPassage);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;

    setLoading(true);
    setError(null);

    api
      .passageByKey(passageKey)
      .then((result) => {
        if (cancelled) return;
        setPassage(result);
      })
      .catch((caught) => {
        if (cancelled) return;
        // A sentinel rather than a translated string: `t` is not in the effect's
        // dependencies, and adding it would refetch on every render.
        setError(caught instanceof ApiError ? caught.message : 'load-failed');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [passageKey, initialPassage]);

  if (loading) {
    return (
      <Page>
        <div className="flex items-center gap-2 py-16 text-sm text-ink-500">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('loading')}
        </div>
      </Page>
    );
  }

  if (error || !passage) {
    return (
      <Page>
        <Empty icon={AlertTriangle} title={t('notAvailable')}>
          {error === 'load-failed' ? t('loadError') : (error ?? t('notStored', { key: passageKey }))}{' '}
          <Link href="/" className="underline">
            {t('searchInstead')}
          </Link>
          .
        </Empty>
      </Page>
    );
  }

  return (
    <Page>
      <Link href="/" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-600 hover:underline dark:text-ink-400">
        <ArrowLeft className="h-3.5 w-3.5" /> {t('backToSearch')}
      </Link>

      <PageHeader
        title={`${passage.book} ${passage.chapter}:${passage.verse}`}
        description={getTextLabel(passage.textId)}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {/* The other half of this page. The passages below are the ones that
                link to this verse; this is where the same verse leads outward
                through the themes it carries, grouped by context. */}
            <ShareCardButton
              cardUrl={`/og/passage?key=${encodeURIComponent(passage.passageKey)}`}
              filename={`ilm-${passage.passageKey.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`}
              title={`${passage.book} ${passage.chapter}:${passage.verse} · Ilm`}
              shareText={`“${truncate(translation.active.text, 200)}” — ${passage.book} ${passage.chapter}:${passage.verse}`}
            />
            <ExportMenu
              audioText={translation.active.text}
              storyUrl={`/og/story?key=${encodeURIComponent(passage.passageKey)}`}
              passageKey={passage.passageKey}
              filenameBase={`ilm-${passage.passageKey.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`}
              title={`${passage.book} ${passage.chapter}:${passage.verse} · Ilm`}
              caption={`“${truncate(translation.active.text, 200)}” — ${passage.book} ${passage.chapter}:${passage.verse}`}
            />
            <Link href={`/journey?id=${encodeURIComponent(passage.id)}`} className="btn btn-secondary">
              <Compass className="h-4 w-4" />
              {t('journey')}
            </Link>
            <SaveButton passageKey={passage.passageKey} variant="full" />
            {/* Beside Save rather than inside it: keeping a passage is a bookmark,
                putting it in a journey is a decision about a sequence. */}
            <AddToJourney passageKey={passage.passageKey} />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <article className={cn('rounded-xl border border-ink-200 bg-white p-5 dark:border-ink-800 dark:bg-ink-900', TEXT_STYLES[passage.textId].border.replace('border-l-', 'border-l-4 border-l-'))}>
            <header className="mb-4 flex flex-wrap items-center gap-2">
              <span className={getTextChipClass(passage.textId)}>{getTextLabel(passage.textId)}</span>
              <span className="font-mono text-xs text-ink-500">{passage.passageKey}</span>
              <ReadingComfortBar className="ms-auto" />
            </header>

            {passage.originalText ? (
              <section className="mb-5">
                <h2 className="mb-1 text-xs uppercase tracking-wide text-ink-500">
                  {t('originalHeading', { language: passage.metadata.language })}
                </h2>
                {/* Tap any word for its published dictionary entries. Only offered for
                    scripts covered by LEXICON_LANGUAGES so unsupported scripts do not
                    render dead lookup buttons. */}
                {LEXICON_LANGUAGES.has(passage.metadata.language) ? (
                  <LookupableText
                    text={passage.originalText}
                    className={cn('text-ink-900 dark:text-ink-100', readingScale.classes.original, getScriptFont(passage.metadata.language))}
                    dir={getTextDirection(passage.textId)}
                  />
                ) : (
                  <p dir={getTextDirection(passage.textId)} className={cn('text-ink-900 dark:text-ink-100', readingScale.classes.original, getScriptFont(passage.metadata.language))}>
                    {passage.originalText}
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-ink-500">
                  {LEXICON_LANGUAGES.has(passage.metadata.language) ? t('lexiconHint') : t('lexiconUnavailable')}
                </p>
              </section>
            ) : null}

            <section>
              <h2 className="mb-1 text-xs uppercase tracking-wide text-ink-500">{t('translationHeading')}</h2>
              {/* Driven by the reader's choice, so the text under the heading is
                  always the one the switcher has selected. */}
              {/* Quranic terms in the translation are tappable, the way the
                  original text above is tappable for Hebrew and Aramaic words. The
                  two are separate sources: one is a bundled curated glossary, the
                  other the published Sefaria dictionaries. */}
              {passage.textId === 'quran' ? (
                <>
                  <GlossableText
                    text={translation.active.text}
                    textId={passage.textId}
                    className={cn('text-ink-800 dark:text-ink-200', readingScale.classes.translation)}
                  />
                  <p className="mt-1.5 text-[11px] text-ink-500">
                    {t('glossHint')}
                  </p>
                </>
              ) : (
                <>
                  <LookupableText
                    text={translation.active.text}
                    dir="ltr"
                    subtle
                    className={cn('text-ink-800 dark:text-ink-200', readingScale.classes.translation)}
                  />
                  <p className="mt-1.5 text-[11px] text-ink-500">
                    {t('wordHint')}
                  </p>
                </>
              )}
              <TranslationSwitcher
                options={translation.options}
                activeName={translation.active.name}
                onChoose={translation.choose}
                className="mt-2"
              />
            </section>

            {/* Single unified Listen button — opens this passage in the persistent media player. */}
            <div className="mt-5 border-t border-ink-200 pt-4 dark:border-ink-800">
              <h2 className="mb-2 text-xs uppercase tracking-wide text-ink-500">{speechT('listenHeading')}</h2>
              <button
                type="button"
                onClick={() => {
                  if (isThisPassageLoaded) {
                    togglePlayback();
                    return;
                  }
                  const label = verseLabel(passage.passageKey) || `${passage.book} ${passage.chapter}:${passage.verse}`;
                  setNavigationUrls(null, null);
                  playQueue(
                    [{ passageKey: passage.passageKey, label, text: translation.active.text }],
                    passage.textId,
                    {
                      queueId: passageQueueId ?? `passage:${passage.passageKey}`,
                      title: `${passage.book} ${passage.chapter}:${passage.verse}`,
                      startIndex: 0,
                    }
                  );
                }}
                aria-pressed={isThisPassagePlaying}
                className={cn(
                  'btn',
                  isThisPassagePlaying ? 'bg-accent/15 text-accent border-accent/40' : 'btn-secondary'
                )}
              >
                {isThisPassagePlaying ? (
                  <Pause className="h-4 w-4 fill-current" aria-hidden />
                ) : (
                  <Play className="h-4 w-4 fill-current" aria-hidden />
                )}
                <span>{isThisPassagePlaying ? speechT('pause') : speechT('play')}</span>
              </button>
              {passage.textId === 'quran' ? (
                <p className="mt-1.5 text-[11px] text-ink-500">{speechT('sequenceNote')}</p>
              ) : null}
            </div>
          </article>

          <ProvenanceCard passage={passage} />

          <ResearchToolsBar passage={passage} />

          {/* Take it with you. On a passage page this is the most likely next
              action after reading, and it is the one the app has no way to
              remember on the reader's behalf. */}
          <section className="mt-6">
            <h2 className="mb-2 text-sm font-medium">{copyLabel}</h2>
            <CopyCitation passage={passage} />
          </section>

          {passage.themes.length > 0 ? (
            <section className="mt-4">
              <h2 className="mb-2 text-sm font-medium">Scored themes</h2>
              <ul className="flex flex-wrap gap-1.5">
                {passage.themes.map((theme) => (
                  <li key={theme.theme}>
                    <Link
                      href={`/explore?theme=${theme.theme}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-ink-300 px-2.5 py-1 text-xs hover:border-accent hover:text-accent dark:border-ink-700"
                    >
                      {theme.theme.replace(/_/g, ' ')}
                      <span className="font-mono text-ink-500">{percent(theme.score)}</span>
                      <SourceBadge source={theme.source} className="bg-transparent p-0 text-ink-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <CrossReferences passageId={passage.id} initial={passage.crossReferences as Array<CrossRef & { targetPassageKey?: string }>} />
        </div>

        {/* Related passages, replacing the citations-only panel. Same verbatim
            matches, plus the model relations and shared themes that were
            previously in two other places, each labelled with its kind. */}
        <FigureNotice passageId={passage.id} initial={context?.figures} />
        <RelatedPanel passageId={passage.id} initial={context?.related} />

        <RecommendationPanel passage={passage} />
      </div>
    </Page>
  );
}

/**
 * Cross-references are detected on the first request and stored after that, so
 * this section fills in shortly after the page opens rather than blocking it.
 */
function CrossReferences({ passageId, initial }: { passageId: string; initial: Array<CrossRef & { targetPassageKey?: string }> }) {
  const t = useTranslations('passage');
  const [references, setReferences] = useState(initial);
  const [loading, setLoading] = useState(initial.length === 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial.length > 0) return;
    let cancelled = false;

    api
      .crossReferences(passageId)
      .then((result) => {
        if (!cancelled) setReferences(result.references);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'load-failed');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [passageId, initial.length]);

  if (loading) {
    return (
      <section className="mt-4">
        <h2 className="mb-2 text-sm font-medium">{t('crossReferences')}</h2>
        <p className="flex items-center gap-2 text-xs text-ink-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('lookingForConnections')}
        </p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="mt-4">
        <h2 className="mb-2 text-sm font-medium">{t('crossReferences')}</h2>
        <p className="text-xs text-ink-500">{error === 'load-failed' ? t('crossRefLoadError') : error}</p>
      </section>
    );
  }

  if (references.length === 0) return null;

  return (
    <section className="mt-4">
      <h2 className="mb-2 text-sm font-medium">{t('crossReferences')}</h2>
      <ul className="space-y-1.5">
        {references.map((ref) => {
          const key = (ref as CrossRef & { targetPassageKey?: string }).targetPassageKey;
          return (
            <li key={`${ref.targetPassageId}-${ref.type}`} className="flex flex-wrap items-center gap-2 text-sm">
              <span className={getTextChipClass(ref.targetText)}>{getTextLabel(ref.targetText, true)}</span>
              {/*
                The link names the passage being cited, and never the note.
                It used to prefer the note, which meant a detected quotation
                rendered as "Longest verbatim run 8 words" where the reader needed
                to see Hosea 1:10 — the one thing the citation is for. The note
                carries the evidence and belongs in the tooltip.
              */}
              {key ? (
                <a
                  href={`/passage/${key.split('/').map(encodeURIComponent).join('/')}`}
                  className="font-medium hover:underline"
                  title={ref.notes ?? undefined}
                >
                  {/* Drop the leading corpus id (`ot:Hosea:1:10` -> `Hosea:1:10`) so
                      the book is named. The corpus is already on the chip beside it. */}
                  {key.split(':').slice(1).join(':')}
                </a>
              ) : (
                <span className="font-mono text-xs text-ink-500">{ref.targetPassageId.slice(0, 18)}</span>
              )}
              <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] dark:bg-ink-800">
                {REFERENCE_LABEL_KEY[ref.type] ? t(REFERENCE_LABEL_KEY[ref.type]) : ref.type.replace(/_/g, ' ')}
              </span>
              <span className="font-mono text-xs text-ink-500">{percent(ref.strength)}</span>
              <span className="text-[11px] text-ink-400">
                {PRODUCED_BY_KEY[ref.detectedBy] ? t(PRODUCED_BY_KEY[ref.detectedBy]) : 'derived'}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecommendationPanel({ passage }: { passage: Passage }) {
  const t = useTranslations('passage');
  const weights = useSettingsStore((s) => s.weights);
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; message?: string; data?: Awaited<ReturnType<typeof api.recommendations>> }>({ status: 'loading' });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [excludeSameText, setExcludeSameText] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });

    api
      .recommendations({
        passageId: passage.id,
        weights,
        limit: 8,
        excludeTexts: excludeSameText ? [passage.textId] : undefined,
        minScore: 0.15,
      })
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch((caught) => {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 429) {
          // 429 is a transient throttle, not a broken page: show the retry
          // affordance and re-run the same request without a blank panel.
          setRetryKey((value) => value + 1);
          setState({ status: 'error', message: 'rate-limited' });
          return;
        }
        setState({ status: 'error', message: caught instanceof ApiError ? caught.message : 'load-failed' });
      });

    return () => {
      cancelled = true;
    };
  }, [passage.id, passage.textId, weights, excludeSameText, retryKey]);

  return (
    <aside className="rounded-xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
      <header className="mb-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-ink-400" /> {t('closestRelations')}
        </h2>
        <p className="mt-0.5 text-xs text-ink-500">
          {t('closestHelpBefore')}{' '}
          <Link href="/settings" className="underline">
            {t('settings')}
          </Link>{' '}
          {t('closestHelpAfter')}
        </p>
        {state.status === 'ready' && state.data ? (
          <div className="mt-1 flex items-center gap-1 text-[11px] text-ink-500">
            <span>
              {SOURCE_SENTENCE[state.data.source]}
              {state.data.cachedCount > 0 ? `, ${t('fromCache', { count: state.data.cachedCount })}` : ''}.
            </span>
            <ScoreExplainer source={state.data.source} />
          </div>
        ) : null}
        <label className="mt-2 flex items-center gap-2 text-xs text-ink-600 dark:text-ink-400">
          <input type="checkbox" checked={excludeSameText} onChange={(e) => setExcludeSameText(e.target.checked)} />
          {t('hideCorpusResults', { corpus: getTextLabel(passage.textId, true) })}
        </label>
      </header>

      {state.status === 'loading' ? (
        <p className="flex items-center gap-2 py-6 text-sm text-ink-500">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('scoringCandidates')}
        </p>
      ) : null}

      {state.status === 'error' ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-300">
          <span>
            {state.message === 'rate-limited'
              ? t('rateLimited')
              : state.message === 'load-failed'
                ? t('recommendationsLoadError')
                : state.message}
          </span>
          {state.message === 'rate-limited' ? (
            <button
              type="button"
              onClick={() => setRetryKey((value) => value + 1)}
              className="rounded-lg border border-red-300 px-2.5 py-1 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40"
            >
              {t('retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      {state.status === 'ready' ? (
        state.data && state.data.recommendations.length > 0 ? (
          <ul className="space-y-2">
            {state.data.recommendations.map((rec) => {
              return (
              <li key={rec.passageId} className="rounded-lg border border-ink-200 p-3 dark:border-ink-800">
                <div className="mb-1 flex items-center gap-2">
                  <span className={getTextChipClass(rec.textId)}>{getTextLabel(rec.textId, true)}</span>
                  <Link href={`/passage/${rec.passageKey.split('/').map(encodeURIComponent).join('/')}`} className="text-sm font-medium hover:underline">
                    {rec.book} {rec.chapter}:{rec.verse}
                  </Link>
                  {/* Provenance per row. Without it every number here reads as model
                      output, which is false when the pair fell back or was cached. */}
                  <SourceBadge source={rec.source} className="px-1 py-0.5 text-[10px]" />
                </div>

                <p className="line-clamp-2 text-sm text-ink-700 dark:text-ink-300">{truncate(rec.preview, 180)}</p>

                {rec.matchedThemes.length > 0 ? (
                  <ul className="mt-2 flex flex-wrap gap-1">
                    {rec.matchedThemes.map((theme) => (
                      <li key={theme} className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                        {theme}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {/*
                    The five bars and the composite used to be here, above the text.

                    They were the same numbers the disclosure below produces, in a
                    form that took eleven lines of vertical space on every row. A
                    reader came to this page for a relation and had to read past a
                    small dashboard to get to the passage, and the one number that
                    mattered — which of these is closest — is already the order the
                    list is in. So they moved into the disclosure rather than being
                    deleted: the arithmetic is still there, still one click away,
                    and now it costs nothing to skip.
                */}
                <p className="mt-2 text-[11px] text-ink-500">{rec.reasoning}</p>

                {/* The two things a reader actually wants from a relation: go there,
                    or put it beside this passage. */}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Link
                    href={`/passage/${rec.passageKey.split('/').map(encodeURIComponent).join('/')}`}
                    className="inline-flex items-center gap-1 rounded border border-ink-300 px-2 py-0.5 text-[11px] hover:border-ink-500 dark:border-ink-700"
                  >
                    <ArrowRight className="h-3 w-3" /> {t('openThisPassage')}
                  </Link>
                  {/*
                      Additive, and a link rather than a button.

                      The label promised adjacency and the mechanism was a tray: click
                      it and nothing appeared beside anything, a counter went up on
                      another page, and a second click was needed to see the result.
                      For a reader mid-way through one passage that is the most
                      frictionful interaction on the page.

                      `/compare?keys=` already exists and takes precedence over the
                      tray, so this is a plain link to the two passages side by side.
                      It is also shareable now, which the tray was not — the same
                      pair in a message is the same pair in a URL.
                  */}
                  <Link
                    href={`/compare?keys=${encodeURIComponent(`${passage.passageKey},${rec.passageKey}`)}`}
                    className="inline-flex items-center gap-1 rounded border border-ink-300 px-2 py-0.5 text-[11px] hover:border-ink-500 dark:border-ink-700"
                  >
                    <Scale className="h-3 w-3" />
                    {t('compareBeside')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === rec.passageId ? null : rec.passageId)}
                    className="text-[11px] text-accent underline"
                  >
                    {expanded === rec.passageId ? t('hideEvidence') : t('whyThisPassage')}
                  </button>
                </div>

                {expanded === rec.passageId ? <Explanation sourceId={passage.id} targetId={rec.passageId} /> : null}
              </li>
              );
            })}
          </ul>
        ) : (
          <Empty title={t('noRelations')}>{t('noRelationsHelp')}</Empty>
        )
      ) : null}
    </aside>
  );
}

function Explanation({ sourceId, targetId }: { sourceId: string; targetId: string }) {
  const t = useTranslations('passage');
  const [data, setData] = useState<RecommendationExplanation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);

    api
      .explain(sourceId, targetId)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((caught) => {
        if (!cancelled) setError(caught instanceof ApiError ? caught.message : 'load-failed');
      });

    return () => {
      cancelled = true;
    };
  }, [sourceId, targetId]);

  if (error) {
    return (
      <p className="mt-2 text-[11px] text-red-600 dark:text-red-400">
        {error === 'load-failed' ? t('breakdownLoadError') : error}
      </p>
    );
  }
  if (!data) return <p className="mt-2 text-[11px] text-ink-500">{t('loadingBreakdown')}</p>;

  return (
    <div className="mt-2 rounded border border-ink-200 p-2 text-[11px] dark:border-ink-800">
      <p className="mb-1.5 text-ink-600 dark:text-ink-400">{data.summary}</p>
      <p className="mb-1.5 font-mono text-ink-600 dark:text-ink-400">
        {t('composite')} {percent(data.scores.composite)}
      </p>
      <table className="w-full text-left">
        <tbody>
          {data.breakdown.map((row) => (
            <tr key={row.dimension}>
              {/* The API's label, which says when a dimension is not measured and
                  which one overlaps which. The bare key did not, so the honest part
                  of the disclosure was the part least likely to be read. */}
              <td className="py-0.5 ps-2 text-ink-500">
                {DIMENSION_HELP_KEY[row.dimension.toLowerCase()]
                  ? t(DIMENSION_HELP_KEY[row.dimension.toLowerCase()])
                  : row.dimension}
              </td>
              <td className="py-0.5 ps-2 font-mono">{percent(row.score)}</td>
              <td className="py-0.5 ps-2 font-mono text-ink-500">×{row.weight.toFixed(2)}</td>
              <td className="py-0.5 font-mono">{percent(row.contribution)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.breakdown.some((row) => row.evidence.length > 0) ? (
        <ul className="mt-2 space-y-1">
          {data.breakdown
            .filter((row) => row.evidence.length > 0)
            .map((row) => (
              <li key={row.dimension}>
                <span className="text-ink-500">{row.dimension}:</span>{' '}
                {row.evidence.slice(0, 5).join(', ')}
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

