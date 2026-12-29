'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { AlertTriangle, ArrowRight, Calculator, Check, ChevronDown, ExternalLink, FileText, HelpCircle, Loader2, RotateCcw, Scale, ShieldCheck, SlidersHorizontal, Users, X } from 'lucide-react';
import type {
  TextId,
  WeighEvidence,
  WeighFigureBreakdown,
  WeighReasoning,
  WeighResponse,
  WeighScoringBreakdown,
  WeighTradition,
} from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { Page, PageHeader } from '@/components/Shell';
import { SourceBadge } from '@/components/SourceBadge';
import { useComparisonStore } from '@/store';

/*
 * All five belong to the result view, which cannot appear until the reader has
 * submitted something. Keeping them out of the first load is free: nothing on
 * the landing state renders them.
 */
const ShareCardButton = dynamic(() => import('@/components/ShareCardButton').then((m) => m.ShareCardButton), { ssr: false });
const ExportMenu = dynamic(() => import('@/components/ExportMenu').then((m) => m.ExportMenu), { ssr: false });
const PrintHandoutButton = dynamic(() => import('@/components/PrintHandoutButton').then((m) => m.PrintHandoutButton), { ssr: false });
const SaveButton = dynamic(() => import('@/components/SaveButton').then((m) => m.SaveButton), { ssr: false });
const PassageContextDrawer = dynamic(() => import('@/components/PassageContextDrawer').then((m) => m.PassageContextDrawer), { ssr: false });
import { weighToMarkdown } from '@/lib/share-export';
import {
  DEFAULT_MIXED_THRESHOLD,
  DEFAULT_QUALIFY_WEIGHT,
  recomputeWeighSensitivity,
} from '@/lib/weigh-sensitivity';
import { bandLabelKey, scoreBandOf } from '@/lib/score-explainer';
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

type StarterCategory = 'figures' | 'claims' | 'questions';

const STARTER_KEYS: Record<StarterCategory, string[]> = {
  figures: ['presetMoses', 'presetAbraham', 'presetJesusMary'],
  claims: ['presetForgiving', 'presetSoul', 'presetCharity', 'presetCreation'],
  questions: ['presetFasting', 'presetAfterlife', 'presetInterest'],
};

const DEPTH_OPTIONS = [3, 5] as const;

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
  const toggle = useComparisonStore((s) => s.toggle);
  const inTray = useComparisonStore((s) => s.passageKeys.includes(item.passageKey));
  const [copied, setCopied] = useState(false);
  const [picking, setPicking] = useState(false);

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
          <span
            className="font-mono text-[11px] tabular-nums text-fg-faint"
            title={t('bands.disclaimer')}
          >
            {t('bands.matchReadout', {
              band: t(bandLabelKey(scoreBandOf(item.strength))),
              pct: percent(item.strength),
            })}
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
      {item.calculation ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-fg-faint">
          {typeof item.calculation.rawChoiceProbability === 'number' ? (
            <span>{t('plainMath.stanceConfidence', { pct: percent(item.calculation.rawChoiceProbability) })}</span>
          ) : null}
          {typeof item.calculation.gateProbability === 'number' ? (
            <span>{t('plainMath.topicRelevance', { pct: percent(item.calculation.gateProbability) })}</span>
          ) : null}
          {typeof item.calculation.totalTerms === 'number' && item.calculation.totalTerms > 0 ? (
            <span>
              {t('plainMath.termsMatched', {
                matched: item.calculation.matchedTerms?.length ?? 0,
                total: item.calculation.totalTerms,
              })}
              {item.calculation.matchedTerms && item.calculation.matchedTerms.length > 0
                ? ` (${item.calculation.matchedTerms.slice(0, 4).join(', ')})`
                : ''}
            </span>
          ) : null}
        </p>
      ) : null}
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

function FigureBreakdownCard({ figure }: { figure: WeighFigureBreakdown }) {
  const t = useTranslations('weigh');
  return (
    <section
      aria-label={t('figureTitle', { name: figure.name })}
      className="rounded-2xl border border-line bg-panel/60 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-accent" aria-hidden />
          <h2 className="text-sm font-semibold text-fg">{t('figureTitle', { name: figure.name })}</h2>
          <span className="rounded-full border border-line bg-bg px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-muted">
            {t('figureTotal', { count: figure.totalMentions })}
          </span>
        </div>
        <Link
          href={`/figure/${encodeURIComponent(figure.slug)}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          {t('figureViewFull')}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        </Link>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {figure.corpora.map((corpus) => (
          <div key={corpus.textId} className="rounded-xl border border-line bg-bg/80 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className={getTextChipClass(corpus.textId)}>{getTextLabel(corpus.textId)}</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-fg">
                {corpus.mentions}{' '}
                <span className="font-sans text-[11px] font-normal text-fg-faint">
                  {corpus.unit === 'surah' ? t('unitSurah') : t('unitVerse')}
                </span>
              </span>
            </div>
            {corpus.forms.length > 0 ? (
              <p className="mt-2 flex flex-wrap gap-1 text-xs text-fg-muted" dir="auto">
                {corpus.forms.slice(0, 4).map((form) => (
                  <span
                    key={form}
                    className="rounded border border-line-soft bg-panel px-1.5 py-0.5 text-[11px] text-fg"
                  >
                    {form}
                  </span>
                ))}
              </p>
            ) : null}
          </div>
        ))}
      </div>
      <p className="mt-2.5 text-[11px] text-fg-faint">{t('figureUnitNote')}</p>
    </section>
  );
}

function ScoreBreakdownPanel({
  scoring,
  result,
}: {
  scoring: WeighScoringBreakdown;
  result: WeighResponse;
}) {
  const t = useTranslations('weigh');
  const [open, setOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [mixedThreshold, setMixedThreshold] = useState(scoring.mixedThreshold || DEFAULT_MIXED_THRESHOLD);
  const [qualifyWeight, setQualifyWeight] = useState(DEFAULT_QUALIFY_WEIGHT);

  const totalWeight = scoring.supportTotal + scoring.contradictTotal + scoring.qualifyTotal + scoring.mentionTotal;
  const pct = (v: number) => (totalWeight > 0 ? Math.round((v / totalWeight) * 100) : 0);

  const sensitivity = useMemo(
    () =>
      recomputeWeighSensitivity(result.inputKind, result.traditions, result.overall, {
        mixedThreshold,
        qualifyWeight,
      }),
    [result.inputKind, result.traditions, result.overall, mixedThreshold, qualifyWeight]
  );

  const isModified =
    Math.abs(mixedThreshold - DEFAULT_MIXED_THRESHOLD) > 0.001 ||
    Math.abs(qualifyWeight - DEFAULT_QUALIFY_WEIGHT) > 0.001;

  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-controls="weigh-scoring-breakdown"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
        >
          <Calculator className="h-3.5 w-3.5" aria-hidden />
          <span>{t('howCalculated')}</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>

        <button
          type="button"
          onClick={() => setLegendOpen((prev) => !prev)}
          aria-expanded={legendOpen}
          aria-controls="weigh-score-legend"
          className="no-print inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg hover:underline"
        >
          <HelpCircle className="h-3.5 w-3.5" aria-hidden />
          <span>{legendOpen ? t('legend.close') : t('legend.trigger')}</span>
        </button>
      </div>

      {legendOpen ? (
        <div
          id="weigh-score-legend"
          role="region"
          aria-label={t('legend.trigger')}
          className="mt-3 grid gap-2.5 rounded-xl border border-line bg-bg/70 p-3.5 text-xs sm:grid-cols-3"
        >
          <div>
            <div className="font-semibold text-fg">{t('legend.bandsTitle')}</div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">{t('legend.bandsBody')}</p>
          </div>
          <div>
            <div className="font-semibold text-fg">{t('legend.sourcesTitle')}</div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">{t('legend.sourcesBody')}</p>
          </div>
          <div>
            <div className="font-semibold text-fg">{t('legend.alignmentTitle')}</div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-fg-muted">{t('legend.alignmentBody')}</p>
          </div>
        </div>
      ) : null}

      {open ? (
        <div
          id="weigh-scoring-breakdown"
          className="mt-3 space-y-3 rounded-xl border border-line bg-bg/70 p-3.5 text-xs"
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-line-soft bg-panel/60 p-2">
              <div className="text-[11px] text-fg-faint">{t('calcSupportSum')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-status-ok">
                {scoring.supportTotal.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-line-soft bg-panel/60 p-2">
              <div className="text-[11px] text-fg-faint">{t('calcContradictSum')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-status-danger">
                {scoring.contradictTotal.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-line-soft bg-panel/60 p-2">
              <div className="text-[11px] text-fg-faint">{t('calcQualifySum')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-status-warn">
                {scoring.qualifyTotal.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg border border-line-soft bg-panel/60 p-2">
              <div className="text-[11px] text-fg-faint">{t('calcMentionSum')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-status-info">
                {scoring.mentionTotal.toFixed(2)}
              </div>
            </div>
          </div>

          {totalWeight > 0 ? (
            <div className="flex h-2 overflow-hidden rounded-full bg-line-soft" aria-hidden>
              {scoring.supportTotal > 0 ? (
                <div className="bg-status-ok" style={{ width: `${pct(scoring.supportTotal)}%` }} />
              ) : null}
              {scoring.qualifyTotal > 0 ? (
                <div className="bg-status-warn" style={{ width: `${pct(scoring.qualifyTotal)}%` }} />
              ) : null}
              {scoring.mentionTotal > 0 ? (
                <div className="bg-status-info" style={{ width: `${pct(scoring.mentionTotal)}%` }} />
              ) : null}
              {scoring.contradictTotal > 0 ? (
                <div className="bg-status-danger" style={{ width: `${pct(scoring.contradictTotal)}%` }} />
              ) : null}
            </div>
          ) : null}

          <dl className="grid gap-1.5 text-[11px] text-fg-muted sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-faint">{t('calcMethodLabel')}</dt>
              <dd className="font-mono text-fg">
                {scoring.method === 'jev_choice_noul'
                  ? t('calcMethodJev')
                  : scoring.method === 'laya_choice_noul'
                    ? t('calcMethodLaya')
                    : t('calcMethodDerived')}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-fg-faint">{t('calcExaminedLabel')}</dt>
              <dd className="font-mono tabular-nums text-fg">
                {t('calcExaminedValue', {
                  passages: scoring.passagesExamined,
                  traditions: scoring.traditionsAddressed,
                })}
              </dd>
            </div>
          </dl>

          <p className="text-xs leading-relaxed text-fg-muted">
            {scoring.formula === 'literal_term_overlap'
              ? t('plainMath.derivedRule')
              : `${t('plainMath.summaryJev')} ${t('plainMath.mixedThreshold', { threshold: scoring.mixedThreshold.toFixed(2) })}`}
          </p>

          {/* Interactive classroom sensitivity simulator (client-side what-if math) */}
          <div className="no-print space-y-2.5 border-t border-line-soft pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
                <SlidersHorizontal className="h-3.5 w-3.5 text-accent" aria-hidden />
                {t('simTitle')}
              </span>
              {isModified ? (
                <button
                  type="button"
                  onClick={() => {
                    setMixedThreshold(DEFAULT_MIXED_THRESHOLD);
                    setQualifyWeight(DEFAULT_QUALIFY_WEIGHT);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden />
                  {t('simReset')}
                </button>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-fg-muted">
                  <span>{t('simThresholdLabel')}</span>
                  <span className="font-mono tabular-nums text-fg">{mixedThreshold.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={0.6}
                  step={0.05}
                  value={mixedThreshold}
                  onChange={(e) => setMixedThreshold(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </label>

              <label className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-fg-muted">
                  <span>{t('simQualifyLabel')}</span>
                  <span className="font-mono tabular-nums text-fg">{qualifyWeight.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.05}
                  value={qualifyWeight}
                  onChange={(e) => setQualifyWeight(Number(e.target.value))}
                  className="w-full accent-accent"
                />
              </label>
            </div>

            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft bg-panel/60 px-3 py-2 text-[11px]"
            >
              <span className="text-fg-muted">
                {t('simSimulatedVerdict')}{' '}
                <strong className="font-semibold text-fg">
                  {t(OVERALL_KEY[sensitivity.simulatedOverall] ?? 'overallUnknown')}
                </strong>
              </span>
              <span className="font-mono tabular-nums text-fg-faint">
                {sensitivity.changedFromOfficial
                  ? t('simChangedNote', { official: t(OVERALL_KEY[result.overall] ?? 'overallUnknown') })
                  : t('simUnchangedNote')}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const POLARITIES_ARTIFACT_URL =
  'https://github.com/jweezy119/Ilm/blob/master/apps/api/src/services/weigh-reasoning/polarities.json';

function ReasoningStrip({ reasoning }: { reasoning: WeighReasoning }) {
  const t = useTranslations('weigh');
  const [expanded, setExpanded] = useState(false);

  const claimTypeKey = `reasoningType_${reasoning.claimStructure}`;
  const { supporting, opposing, qualified, silent } = reasoning.traditionAlignment;

  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span
            title={t('reasoningAlignmentTooltip')}
            className="inline-flex items-center gap-1.5 rounded-full border border-status-info-border bg-status-info-bg px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-status-info-fg"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('reasoningAlignmentLabel', { pct: percent(reasoning.traditionAlignmentScore) })}
          </span>
          <span className="rounded-full border border-line bg-bg px-2.5 py-0.5 text-[11px] font-medium text-fg-muted">
            {t(claimTypeKey)}
          </span>
          {reasoning.counterSearchTerms.length > 0 ? (
            <span className="inline-flex flex-wrap items-center gap-1 text-[11px] text-fg-faint">
              <span>{t('reasoningCounterChecked')}</span>
              <span className="opacity-80">{t('reasoningSearchTermsQualifier')}</span>
              {reasoning.counterSearchTerms.map((term) => (
                <code
                  key={term}
                  lang="en"
                  dir="ltr"
                  className="rounded border border-line-soft bg-panel px-1.5 py-0.5 font-mono text-[10px] text-fg"
                >
                  {term}
                </code>
              ))}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls="weigh-reasoning-details"
          className="no-print inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          <span>{expanded ? t('reasoningHideDetails') : t('reasoningShowDetails')}</span>
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded && 'rotate-180')} aria-hidden />
        </button>
      </div>

      {expanded ? (
        <div
          id="weigh-reasoning-details"
          className="mt-3 space-y-3 rounded-xl border border-line bg-bg/70 p-3.5 text-xs"
        >
          <p className="text-[11px] text-fg-faint">{t('reasoningAlignmentTooltip')}</p>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-status-ok-border bg-status-ok-bg px-2.5 py-2 text-status-ok-fg">
              <div className="text-[10px] uppercase tracking-wider opacity-80">{t('reasoningBucketSupporting')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums">{supporting.length}</div>
            </div>
            <div className="rounded-lg border border-status-danger-border bg-status-danger-bg px-2.5 py-2 text-status-danger-fg">
              <div className="text-[10px] uppercase tracking-wider opacity-80">{t('reasoningBucketOpposing')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums">{opposing.length}</div>
            </div>
            <div className="rounded-lg border border-status-warn-border bg-status-warn-bg px-2.5 py-2 text-status-warn-fg">
              <div className="text-[10px] uppercase tracking-wider opacity-80">{t('reasoningBucketQualified')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums">{qualified.length}</div>
            </div>
            <div className="rounded-lg border border-line bg-panel px-2.5 py-2 text-fg-muted">
              <div className="text-[10px] uppercase tracking-wider opacity-80">{t('reasoningBucketSilent')}</div>
              <div className="font-mono text-sm font-semibold tabular-nums">{silent.length}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {reasoning.strongestFor ? (
              <Link
                href={passageHref(reasoning.strongestFor.passageKey)}
                className="inline-flex items-center gap-1.5 rounded-full border border-status-ok-border bg-status-ok-bg px-3 py-1 text-[11px] font-medium text-status-ok-fg hover:opacity-90"
              >
                <span>{t('reasoningPrimaryAnchorFor')}</span>
                <span className="font-mono">{reasoning.strongestFor.reference}</span>
                <span className="font-mono tabular-nums opacity-80">({percent(reasoning.strongestFor.strength)})</span>
              </Link>
            ) : null}
            {reasoning.strongestAgainst ? (
              <Link
                href={passageHref(reasoning.strongestAgainst.passageKey)}
                className="inline-flex items-center gap-1.5 rounded-full border border-status-danger-border bg-status-danger-bg px-3 py-1 text-[11px] font-medium text-status-danger-fg hover:opacity-90"
              >
                <span>{t('reasoningPrimaryAnchorAgainst')}</span>
                <span className="font-mono">{reasoning.strongestAgainst.reference}</span>
                <span className="font-mono tabular-nums opacity-80">({percent(reasoning.strongestAgainst.strength)})</span>
              </Link>
            ) : reasoning.counterSearchTerms.length > 0 ? (
              <span className="text-[11px] text-fg-faint">{t('reasoningNoOpposingFound')}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2 text-[11px] text-fg-faint">
            <span>
              {t('reasoningPolaritySource', { version: reasoning.polarityVersion ?? '1.0.0' })}
            </span>
            <a
              href={POLARITIES_ARTIFACT_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
            >
              <span>polarities.json</span>
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function WeighInner() {
  const router = useRouter();
  const params = useSearchParams();
  const locale = useLocale();
  const t = useTranslations('weigh');

  const urlInput = (params.get('input') ?? '').trim();
  const urlLimit = params.get('limit') === '5' ? 5 : 3;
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
  const [depth, setDepth] = useState<3 | 5>(urlLimit);
  const [starterCategory, setStarterCategory] = useState<StarterCategory>('figures');
  const [result, setResult] = useState<WeighResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const seqRef = useRef(0);

  const run = useCallback(async (value: string, texts: TextId[], limit: 3 | 5) => {
    const trimmed = value.trim();
    if (trimmed.length < 2) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.weigh({
        input: trimmed,
        texts: texts.length === TEXT_IDS.length ? undefined : texts,
        limit,
      });
      if (seq === seqRef.current) setResult(data);
    } catch (caught) {
      if (seq !== seqRef.current) return;
      setResult(null);
      setError(caught instanceof ApiError ? caught.message : t('failed'));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [t]);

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
    setDepth(urlLimit);
    if (urlInput.length >= 2) void run(urlInput, texts, urlLimit);
    else setResult(null);
    // urlTexts is derived from params; the joined key is its stable identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlInput, urlTextsKey, urlLimit, run]);

  const submit = useCallback(
    (value: string, texts: TextId[], nextLimit: 3 | 5 = depth) => {
      const trimmed = value.trim();
      if (trimmed.length < 2) return;
      const textsParam = texts.length === TEXT_IDS.length ? '' : `&texts=${[...texts].join(',')}`;
      const limitParam = nextLimit === 5 ? '&limit=5' : '';
      router.push(`/weigh?input=${encodeURIComponent(trimmed)}${textsParam}${limitParam}`, { scroll: false });
    },
    [router, depth]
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
            <div className="no-print flex flex-wrap items-center gap-2">
              <PrintHandoutButton />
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
                cardUrl={`/og/weigh?input=${encodeURIComponent(result.input)}&locale=${encodeURIComponent(locale)}${textsParam}`}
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
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-fg-faint">{t('traditionHint')}</p>
          <div className="inline-flex items-center gap-1 rounded-full border border-line bg-bg p-0.5 text-[11px]">
            <span className="px-2 text-fg-faint">{t('depthLabel')}</span>
            {DEPTH_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                aria-pressed={depth === opt}
                onClick={() => {
                  setDepth(opt);
                  if (result) submit(input, [...selected], opt);
                }}
                className={cn(
                  'rounded-full px-2.5 py-0.5 font-medium transition-colors',
                  depth === opt ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:text-fg'
                )}
              >
                {opt === 3 ? t('depthStandard') : t('depthDeep')}
              </button>
            ))}
          </div>
        </div>
      </fieldset>

      {error ? (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {!result && !loading ? (
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-fg-faint">{t('starters')}</p>
            <div role="tablist" aria-label={t('starters')} className="inline-flex flex-wrap gap-1">
              {(['figures', 'claims', 'questions'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={starterCategory === cat}
                  onClick={() => setStarterCategory(cat)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    starterCategory === cat
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-bg text-fg-muted hover:text-fg'
                  )}
                >
                  {t(`cat_${cat}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {STARTER_KEYS[starterCategory].map((key) => {
              const starter = t(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setInput(starter);
                    submit(starter, [...selected]);
                  }}
                  className="rounded-full border border-line bg-bg px-3.5 py-1.5 text-start text-sm text-fg transition-colors hover:border-accent/50 hover:bg-panel"
                >
                  {starter}
                </button>
              );
            })}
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

            {result.reasoning ? <ReasoningStrip reasoning={result.reasoning} /> : null}
            {result.scoring ? <ScoreBreakdownPanel scoring={result.scoring} result={result} /> : null}
          </section>

          {result.figureBreakdown ? <FigureBreakdownCard figure={result.figureBreakdown} /> : null}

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
