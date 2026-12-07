'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { AlertTriangle, ArrowRight, Check, FileText, Loader2, Scale, X } from 'lucide-react';
import type { TextId, WeighEvidence, WeighResponse, WeighTradition } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { Page, PageHeader } from '@/components/Shell';
import { SourceBadge } from '@/components/SourceBadge';
import { ShareCardButton } from '@/components/ShareCardButton';
import { ExportMenu } from '@/components/ExportMenu';
import { SaveButton } from '@/components/SaveButton';
import { PassageContextDrawer } from '@/components/PassageContextDrawer';
import { useComparisonStore } from '@/store';
import { weighToMarkdown } from '@/lib/share-export';
import { TEXT_IDS, cn, getTextChipClass, getTextLabel, percent } from '@/lib/utils';

const STANCE_KEY: Record<string, string> = {
  supports: 'stanceSupports',
  contradicts: 'stanceContradicts',
  qualifies: 'stanceQualifies',
  mentions: 'stanceMentions',
  unrelated: 'stanceUnrelated',
  affirms: 'stanceAffirms',
  denies: 'stanceDenies',
  answers: 'stanceAnswers',
  partial: 'stancePartial',
};

const STANCE_STYLE: Record<string, string> = {
  supports: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  affirms: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  answers: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  contradicts: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  denies: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
  qualifies: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  partial: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  mentions: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  unrelated: 'border-line bg-panel text-fg-muted',
};

const VERDICT_STYLE: Record<string, string> = {
  addressed: 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  partial: 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  unaddressed: 'border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300',
  unknown: 'border-line bg-panel text-fg-muted',
};

const OVERALL_KEY: Record<string, string> = {
  supported: 'overallSupported',
  mixed: 'overallMixed',
  contradicted: 'overallContradicted',
  addressed: 'overallAddressed',
  unaddressed: 'overallUnaddressed',
  unknown: 'overallUnknown',
};

const VERDICT_KEY: Record<string, string> = {
  addressed: 'verdictAddressed',
  partial: 'verdictPartial',
  unaddressed: 'verdictUnaddressed',
  unknown: 'verdictUnknown',
};

const STARTERS = [
  'Forgiving others is required',
  'Is fasting required?',
  'The soul is eternal',
  'What happens after death?',
];

/** Matching stances first, then qualifying, then opposing. Unrelated is only counted. */
const ORDER: Record<string, number> = {
  supports: 0,
  affirms: 0,
  answers: 0,
  qualifies: 1,
  partial: 1,
  mentions: 1,
  contradicts: 2,
  denies: 2,
  unrelated: 3,
};

function passageHref(key: string): string {
  return `/passage/${key.split(':').map(encodeURIComponent).join('/')}`;
}

function EvidenceRow({ item }: { item: WeighEvidence }) {
  const t = useTranslations('weigh');
  const { toggle, has } = useComparisonStore();
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);
  const inTray = has(item.passageKey);

  const copyQuote = async () => {
    try {
      await navigator.clipboard.writeText(`“${item.translation}” — ${item.reference} (${item.passageKey})`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  };

  // The tray holds full passages; the weighing only carries the keys, so the
  // passage is fetched once when the reader asks to compare it.
  const toggleCompare = async () => {
    if (picking) return;
    setPicking(true);
    try {
      toggle(await api.passageByKey(item.passageKey));
    } catch {
      // Leave the tray unchanged if the passage cannot be loaded.
    } finally {
      setPicking(false);
    }
  };

  return (
    <li className="space-y-1.5 border-t border-line-soft pt-3 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <Link href={passageHref(item.passageKey)} className="font-medium text-accent hover:underline">
          {item.reference}
        </Link>
        <div className="flex items-center gap-1.5">
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', STANCE_STYLE[item.stance])}>
            {t(STANCE_KEY[item.stance] ?? 'stanceUnrelated')}
          </span>
          <span className="font-mono text-[11px] text-fg-faint" title={t('strength')}>
            {percent(item.strength)}
          </span>
          <SourceBadge source={item.source} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <SaveButton passageKey={item.passageKey} />
        <button
          type="button"
          onClick={() => void toggleCompare()}
          disabled={picking}
          aria-pressed={inTray}
          title={inTray ? t('removeCompare') : t('addCompare')}
          className={cn(
            'rounded border px-1.5 py-0.5 text-[11px] transition-colors disabled:opacity-40',
            inTray ? 'border-accent bg-accent-soft text-accent' : 'border-line text-fg-muted hover:bg-panel'
          )}
        >
          {picking ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <Scale className="h-3 w-3" aria-hidden />}
        </button>
        <button
          type="button"
          onClick={() => void copyQuote()}
          title={copied ? t('copiedQuote') : t('copyQuote')}
          className="rounded border border-line px-1.5 py-0.5 text-[11px] text-fg-muted transition-colors hover:bg-panel"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-600" aria-hidden /> : <FileText className="h-3 w-3" aria-hidden />}
        </button>
        <PassageContextDrawer passageKey={item.passageKey} windowSize={2} compact />
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-line-soft" aria-hidden>
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(item.strength * 100)}%` }} />
      </div>
      <p className="text-sm leading-relaxed text-fg">
        {item.translation.length > 260 ? `${item.translation.slice(0, 260)}…` : item.translation}
      </p>
      {item.originalText ? (
        <p className="text-xs leading-relaxed text-fg-muted" dir="auto">
          {item.originalText.length > 200 ? `${item.originalText.slice(0, 200)}…` : item.originalText}
        </p>
      ) : null}
    </li>
  );
}

function TraditionSection({ tradition }: { tradition: WeighTradition }) {
  const t = useTranslations('weigh');
  const shown = useMemo(
    () =>
      [...tradition.evidence]
        .filter((e) => e.stance !== 'unrelated')
        .sort((a, b) => (ORDER[a.stance] ?? 9) - (ORDER[b.stance] ?? 9) || b.strength - a.strength),
    [tradition.evidence]
  );

  return (
    <section id={`t-${tradition.textId}`} className="scroll-mt-24 rounded-2xl border border-line bg-panel/40 p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <span className={getTextChipClass(tradition.textId)}>{getTextLabel(tradition.textId)}</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-fg-faint" title={t('addressedTitle')}>
            {percent(tradition.addressed)}
          </span>
          <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest', VERDICT_STYLE[tradition.verdict])}>
            {t(VERDICT_KEY[tradition.verdict] ?? 'verdictUnknown')}
          </span>
        </div>
      </header>

      {shown.length > 0 ? (
        <ol className="space-y-3">
          {shown.map((item) => (
            <EvidenceRow key={item.passageKey} item={item} />
          ))}
        </ol>
      ) : (
        <p className="text-sm text-fg-muted">{t('examinedNone', { count: tradition.evidence.length })}</p>
      )}
    </section>
  );
}

function WeighInner() {
  const router = useRouter();
  const params = useSearchParams();
  const locale = useLocale();
  const t = useTranslations('weigh');

  const urlInput = (params.get('input') ?? '').trim();
  const urlTexts = useMemo(
    () =>
      (params.get('texts') ?? '')
        .split(',')
        .map((text) => text.trim())
        .filter((text): text is TextId => (TEXT_IDS as string[]).includes(text)),
    [params]
  );
  const urlTextsKey = urlTexts.join(',');

  const [input, setInput] = useState(urlInput);
  const [selected, setSelected] = useState<Set<TextId>>(new Set(urlTexts.length > 0 ? urlTexts : TEXT_IDS));
  const [result, setResult] = useState<WeighResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const seqRef = useRef(0);

  const run = useCallback(async (value: string, texts: TextId[]) => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.weigh({
        input: trimmed,
        texts: texts.length === TEXT_IDS.length ? undefined : texts,
        limit: 3,
      });
      if (seq === seqRef.current) setResult(data);
    } catch (caught) {
      if (seq !== seqRef.current) return;
      setResult(null);
      setError(caught instanceof ApiError ? caught.message : t('failed'));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  /*
   * The URL is the state.
   *
   * A shared link has to reopen the same weighing, and the result depends on
   * both the input and the chosen traditions. Keeping them in the query string
   * also makes the browser's back button work without extra bookkeeping.
   */
  useEffect(() => {
    const texts = urlTexts.length > 0 ? urlTexts : TEXT_IDS;
    setInput(urlInput);
    setSelected(new Set(texts));
    if (urlInput.length >= 2) void run(urlInput, texts);
    else setResult(null);
    // urlTexts is derived from params; the joined key is its stable identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlInput, urlTextsKey, run]);

  const submit = useCallback(
    (value: string, texts: TextId[]) => {
      const trimmed = value.trim();
      if (trimmed.length < 2) return;
      const textsParam = texts.length === TEXT_IDS.length ? '' : `&texts=${[...texts].join(',')}`;
      router.push(`/weigh?input=${encodeURIComponent(trimmed)}${textsParam}`, { scroll: false });
    },
    [router]
  );

  const clear = () => {
    setInput('');
    setResult(null);
    router.push('/weigh', { scroll: false });
  };

  const toggleText = (textId: TextId) => {
    const next = new Set(selected);
    if (next.has(textId)) next.delete(textId);
    else next.add(textId);
    const effective = next.size === 0 ? new Set(TEXT_IDS) : next;
    setSelected(effective);
    if (result) submit(input, [...effective]);
  };

  const silent = useMemo(() => {
    if (!result) return [];
    const seen = new Set(result.traditions.map((t) => t.textId));
    return [...selected].filter((textId) => !seen.has(textId));
  }, [result, selected]);

  // The strongest passage that actually took a position is the one worth hearing.
  const audioEvidence = useMemo(
    () => result?.traditions.flatMap((tradition) => tradition.evidence).find((item) => item.stance !== 'unrelated'),
    [result]
  );

  const textsParam = selected.size === TEXT_IDS.length ? '' : `&texts=${[...selected].join(',')}`;

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined' || !result) return '';
    return `${window.location.origin}/${locale}/weigh?input=${encodeURIComponent(result.input)}${textsParam}`;
  }, [result, locale, textsParam]);

  const copyMarkdown = useCallback(async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(weighToMarkdown(result, shareUrl || undefined));
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }, [result, shareUrl]);

  const shareText = useMemo(() => {
    if (!result) return '';
    const summary = result.traditions
      .map((tradition) => `${getTextLabel(tradition.textId)} ${tradition.verdict}`)
      .join(' · ');
    return `Weighed “${result.input}” against the sacred texts: ${summary}. Primary sources and scores, no generated prose.`;
  }, [result]);

  return (
    <Page wide>
      <PageHeader
        title={t('title')}
        description={t('intro')}
        action={
          result && shareUrl ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void copyMarkdown()} className="btn btn-secondary">
                {copiedMd ? <Check className="h-4 w-4" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
                {copiedMd ? t('copiedMarkdown') : t('markdown')}
              </button>
              {audioEvidence ? (
                <ExportMenu
                  audioText={audioEvidence.translation}
                  filenameBase={`ilm-weigh-${result.input.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`}
                  title={`Weigh: “${result.input}” · Ilm`}
                  caption={`“${audioEvidence.translation.slice(0, 200)}” — ${audioEvidence.reference}`}
                />
              ) : null}
              <ShareCardButton
                cardUrl={`/og/weigh?input=${encodeURIComponent(result.input)}${textsParam}`}
                filename={`ilm-weigh-${result.input.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`}
                title={`Weigh: “${result.input}” · Ilm`}
                shareText={shareText}
                shareUrl={shareUrl}
              />
            </div>
          ) : undefined
        }
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit(input, [...selected]);
        }}
        className="mb-4 flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Scale className="pointer-events-none absolute inset-y-0 start-3.5 my-auto h-4 w-4 text-fg-faint" aria-hidden />
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t('placeholder')}
            aria-label={t('inputLabel')}
            className="h-11 w-full rounded-xl border border-line bg-panel ps-10 pe-4 text-sm text-fg outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </div>
        <button type="submit" disabled={loading || input.trim().length < 2} className="btn btn-primary h-11 px-5">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
          {t('submit')}
        </button>
        {input || result ? (
          <button
            type="button"
            onClick={clear}
            aria-label={t('clear')}
            title={t('clear')}
            className="btn btn-secondary h-11 px-3"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </form>

      <fieldset className="mb-6">
        <legend className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-fg-faint">
          {t('traditions')}
          <span className="font-mono text-[10px] normal-case tracking-normal">
            {selected.size}/{TEXT_IDS.length}
          </span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {TEXT_IDS.map((textId) => {
            const on = selected.has(textId);
            return (
              <button
                key={textId}
                type="button"
                onClick={() => toggleText(textId)}
                aria-pressed={on}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  on ? getTextChipClass(textId) : 'border-line bg-bg text-fg-faint hover:text-fg'
                )}
              >
                {getTextLabel(textId)}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-fg-faint">{t('traditionHint')}</p>
      </fieldset>

      {error ? (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {!result && !loading ? (
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <p className="mb-3 text-xs font-medium uppercase tracking-wider text-fg-faint">{t('starters')}</p>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => {
                  setInput(starter);
                  submit(starter, [...selected]);
                }}
                className="rounded-full border border-line bg-bg px-3.5 py-1.5 text-sm text-fg transition-colors hover:border-accent/50 hover:bg-panel"
              >
                {starter}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-fg-muted" aria-live="polite" aria-busy="true">
          <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
          {t('analyzing')}
        </div>
      ) : null}

      {result && !loading ? (
        <div className="animate-fade-up space-y-5">
          <section className="glass-surface rounded-2xl border border-line p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">“{result.input}”</span>
                <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest', VERDICT_STYLE[result.overall] ?? VERDICT_STYLE.unknown)}>
                  {t(OVERALL_KEY[result.overall] ?? 'overallUnknown')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-fg-faint">
                <SourceBadge source={result.source} />
                <span className="font-mono">{result.tookMs} ms</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {result.traditions.map((tradition) => (
                <a
                  key={tradition.textId}
                  href={`#t-${tradition.textId}`}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:opacity-90',
                    VERDICT_STYLE[tradition.verdict]
                  )}
                >
                  <span>{getTextLabel(tradition.textId)}</span>
                  <span className="flex items-center gap-1 font-mono text-[10px] opacity-80">
                    {Object.entries(tradition.counts)
                      .filter(([stance]) => stance !== 'unrelated')
                      .map(([stance, count]) => (
                        <span key={stance} title={t(STANCE_KEY[stance] ?? 'stanceUnrelated')}>
                          {stance[0].toUpperCase()}
                          {count}
                        </span>
                      ))}
                  </span>
                </a>
              ))}
              {silent.map((textId) => (
                <span
                  key={textId}
                  className="inline-flex items-center gap-2 rounded-full border border-line bg-panel px-3 py-1 text-xs font-medium text-fg-faint"
                  title={t('silentTitle')}
                >
                  {getTextLabel(textId)}
                  <span className="font-mono text-[10px]">0</span>
                </span>
              ))}
            </div>
          </section>

          {result.traditions.length === 0 ? (
            <p className="rounded-2xl border border-line bg-panel/40 p-6 text-sm text-fg-muted">{t('noMatchBody')}</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {result.traditions.map((tradition) => (
                <TraditionSection key={tradition.textId} tradition={tradition} />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </Page>
  );
}

export function WeighClient() {
  // useSearchParams needs a Suspense boundary during the static render.
  return (
    <Suspense fallback={null}>
      <WeighInner />
    </Suspense>
  );
}
