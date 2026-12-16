'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Cpu,
  ExternalLink,
  Link2,
  Loader2,
  ShieldCheck,
  Sparkles,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  SavantDeepReadResult,
  SavantEvidenceRole,
  SavantFinding,
  SavantQuota,
  SavantScopeId,
  TextId,
} from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { PrintHandoutButton } from '@/components/PrintHandoutButton';
import { SavantResultSkeleton } from '@/components/Skeletons';
import { api, ApiError } from '@/lib/api';
import { formatCostUsd, formatCount, formatPercent } from '@/lib/format';
import { classifySavantFallback } from '@/lib/offline-scope';
import { useOnlineStatus } from '@/lib/use-online-status';
import { cn, getLanguageDirection, getScriptFont, getTextChipClass, getTextLabel } from '@/lib/utils';

interface ScopeOption {
  id: SavantScopeId;
  label: string;
  approxTokensK: number;
  approxPassages: number;
}

const SCOPES: ScopeOption[] = [
  { id: 'eastern-enoch', label: '4 Canons (Eastern + 1 Enoch)', approxTokensK: 85, approxPassages: 2200 },
  { id: 'gospels', label: 'All 4 Gospels', approxTokensK: 115, approxPassages: 3779 },
  { id: 'quran', label: 'Entire Quran (114 Surahs)', approxTokensK: 190, approxPassages: 6236 },
  { id: 'torah', label: 'Entire Torah (5 Books)', approxTokensK: 210, approxPassages: 5850 },
  { id: 'nt', label: 'Entire New Testament', approxTokensK: 240, approxPassages: 7957 },
  { id: 'all-compact', label: '6 Complete Canons Combined', approxTokensK: 390, approxPassages: 12200 },
];

type PresetKey = 'presetSilence' | 'presetWealth' | 'presetLight' | 'presetHumility';

const PRESETS: Array<{ id: string; labelKey: PresetKey; scope: SavantScopeId; query: string }> = [
  {
    id: 'silence',
    labelKey: 'presetSilence',
    scope: 'eastern-enoch',
    query: 'Find every indirect metaphor or teaching praising silence and restraint without using the word silence',
  },
  {
    id: 'wealth',
    labelKey: 'presetWealth',
    scope: 'quran',
    query: 'Find every passage contrasting fleeting material wealth with lasting spiritual value across the entire Quran',
  },
  {
    id: 'light',
    labelKey: 'presetLight',
    scope: 'gospels',
    query: 'Trace every appearance and metaphor of light versus darkness from start to finish across all four Gospels',
  },
  {
    id: 'humility',
    labelKey: 'presetHumility',
    scope: 'all-compact',
    query: 'Where do these six complete sacred canons converge on humility and letting go of ego?',
  },
];

type RoleKey = 'roleDirect' | 'roleMetaphor' | 'roleNarrative' | 'roleCounterpoint' | 'roleAllusion';

const ROLE_META: Record<SavantEvidenceRole, { labelKey: RoleKey; className: string }> = {
  direct: {
    labelKey: 'roleDirect',
    className: 'bg-status-ok-bg text-status-ok-fg border border-status-ok-border',
  },
  metaphor: {
    labelKey: 'roleMetaphor',
    className: 'bg-status-violet-bg text-status-violet-fg border border-status-violet-border',
  },
  narrative: {
    labelKey: 'roleNarrative',
    className: 'bg-status-info-bg text-status-info-fg border border-status-info-border',
  },
  counterpoint: {
    labelKey: 'roleCounterpoint',
    className: 'bg-status-warn-bg text-status-warn-fg border border-status-warn-border',
  },
  allusion: {
    labelKey: 'roleAllusion',
    className: 'bg-status-rose-bg text-status-rose-fg border border-status-rose-border',
  },
};

function highlightSpan(text: string, span: string | null) {
  if (!span || span.length < 4) return text;
  const idx = text.toLowerCase().indexOf(span.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-accent-soft px-0.5 text-fg underline decoration-accent/60 underline-offset-2">
        {text.slice(idx, idx + span.length)}
      </mark>
      {text.slice(idx + span.length)}
    </>
  );
}

function formatMarkdown(report: SavantDeepReadResult, locale: string): string {
  const lines = [
    `# Ilm Whole-Canon Deep Read (#BuiltWithSavant — Zero Prose)`,
    '',
    `- **Canon:** ${report.scopeLabel} (${formatCount(report.telemetry.passagesRead, locale)} passages read in 1 pass)`,
    `- **Query:** ${report.query}`,
    `- **Verdict:** ${report.verdict} · **Source:** ${report.source}${report.telemetry.model ? ` (${report.telemetry.model})` : ''}`,
    `- **Telemetry:** ${formatCount(report.telemetry.inputTokens, locale)} input tokens (${formatCount(report.telemetry.cachedInputTokens, locale)} cached) · ${formatCount(report.telemetry.latencyMs, locale)}ms · ${formatCostUsd(report.telemetry.estimatedCostUsd, locale)}`,
    '',
  ];
  for (const f of report.findings) {
    lines.push(`## ${f.reference} [${f.role} · ${formatPercent(f.confidence, locale, 0)}]`);
    lines.push(`- **Source:** ${f.url}`);
    lines.push(`- **Verbatim:** "${f.translation}"`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

function FindingCard({ finding, locale }: { finding: SavantFinding; locale: string }) {
  const t = useTranslations('savant');
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const provenanceId = useId();
  const roleMeta = ROLE_META[finding.role];
  const passagePath = `/passage/${finding.passageKey.split(':').map(encodeURIComponent).join('/')}`;
  const lang =
    finding.textId === 'quran'
      ? 'arabic'
      : finding.textId === 'torah' || finding.textId === 'ot' || finding.textId === 'talmud'
        ? 'hebrew'
        : finding.textId === 'nt'
          ? 'greek'
          : finding.textId === 'gita'
            ? 'sanskrit'
            : finding.textId === 'tao'
              ? 'chinese'
              : 'english';

  return (
    <article className="cv-auto rounded-xl border border-line bg-panel p-4">
      <header className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', roleMeta.className)}>
          {t(roleMeta.labelKey)}
        </span>
        <span className={getTextChipClass(finding.textId as TextId)}>
          {getTextLabel(finding.textId as TextId, true)}
        </span>
        <span className="font-mono text-xs font-medium text-fg">{finding.reference}</span>
        <Link
          href={passagePath}
          className="ms-auto inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          {t('openPassage')} <ExternalLink className="h-3 w-3" aria-hidden />
        </Link>
      </header>

      {finding.originalText ? (
        <p dir={getLanguageDirection(lang)} className={cn('mb-1.5 text-fg-muted', getScriptFont(lang))}>
          {finding.originalText}
        </p>
      ) : null}

      <p className="text-sm leading-relaxed text-fg">
        {highlightSpan(finding.translation, finding.matchedSpan)}
      </p>

      {/* Progressive disclosure: "Why this is verified" provenance */}
      <div className="mt-3 border-t border-line-soft pt-2.5">
        <button
          type="button"
          aria-expanded={provenanceOpen}
          aria-controls={provenanceId}
          onClick={() => setProvenanceOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-status-ok-fg" aria-hidden />
          <span>{provenanceOpen ? t('hideVerified') : t('whyVerified')}</span>
          <ChevronDown
            className={cn('h-3.5 w-3.5 transition-transform', provenanceOpen ? 'rotate-180' : '')}
            aria-hidden
          />
        </button>

        {provenanceOpen ? (
          <div
            id={provenanceId}
            className="mt-2 space-y-1.5 rounded-lg border border-line bg-raised p-3 text-xs text-fg-muted"
          >
            <p className="text-fg">{t('verifiedSourceNote')}</p>
            <dl className="flex flex-wrap gap-x-5 gap-y-1">
              <div className="flex items-center gap-1.5">
                <dt className="text-fg-faint">{t('canonicalKeyLabel')}:</dt>
                <dd className="font-mono text-fg" lang="en">
                  {finding.passageKey}
                </dd>
              </div>
              <div className="flex items-center gap-1.5">
                <dt className="text-fg-faint">{t('confidenceLabel')}:</dt>
                <dd className="font-mono tabular-nums text-fg">
                  {formatPercent(finding.confidence, locale, 0)}
                </dd>
              </div>
              {finding.matchedSpan ? (
                <div className="flex items-center gap-1.5">
                  <dt className="text-fg-faint">{t('matchedSpanLabel')}:</dt>
                  <dd className="italic text-fg" dir="auto">
                    &ldquo;{finding.matchedSpan}&rdquo;
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function SavantClient() {
  const t = useTranslations('savant');
  const locale = useLocale();
  const online = useOnlineStatus();
  const telemetryDetailsId = useId();
  const [scope, setScope] = useState<SavantScopeId>(PRESETS[0].scope);
  const [query, setQuery] = useState(PRESETS[0].query);
  const [report, setReport] = useState<SavantDeepReadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [telemetryExpanded, setTelemetryExpanded] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [quota, setQuota] = useState<SavantQuota | null>(null);
  // Set when the API refuses the call for allowance rather than for a bad query.
  const [quotaBlocked, setQuotaBlocked] = useState(false);

  const refreshQuota = useCallback(async () => {
    try {
      setQuota(await api.savantQuota());
    } catch {
      // The allowance line is a courtesy; a failure to read it must not block.
    }
  }, []);

  useEffect(() => {
    void refreshQuota();
  }, [refreshQuota]);

  async function runDeepRead(nextScope = scope, nextQuery = query) {
    const trimmed = nextQuery.trim();
    if (trimmed.length < 3) return;
    setLoading(true);
    setError(null);
    setQuotaBlocked(false);
    setCopiedMd(false);
    setCopiedLink(false);

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('scope', nextScope);
      url.searchParams.set('q', trimmed);
      window.history.replaceState(null, '', url.toString());
    }

    try {
      const result = await api.savantDeepRead(nextScope, trimmed);
      setReport(result);
      void refreshQuota();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'SAVANT_QUOTA_EXHAUSTED') {
        setQuotaBlocked(true);
        void refreshQuota();
      }
      setError(caught instanceof ApiError ? caught.message : t('failed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paramScope = params.get('scope') as SavantScopeId | null;
    const paramQ = params.get('q');
    const validScope = SCOPES.some((s) => s.id === paramScope) ? paramScope! : null;
    if (validScope && paramQ && paramQ.trim().length >= 3) {
      setScope(validScope);
      setQuery(paramQ.trim());
      void runDeepRead(validScope, paramQ.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function copyShareLink() {
    if (typeof window === 'undefined') return;
    await navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  async function copyMarkdown() {
    if (!report) return;
    await navigator.clipboard.writeText(formatMarkdown(report, locale));
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  }

  const maxDistCount = report?.distribution.reduce((m, b) => Math.max(m, b.count), 1) ?? 1;
  const compareKeys = report?.findings.slice(0, 6).map((f) => f.passageKey) ?? [];
  const cacheRatio =
    report && report.telemetry.inputTokens > 0
      ? report.telemetry.cachedInputTokens / report.telemetry.inputTokens
      : 0;

  const compactTelemetryText = report
    ? report.source === 'savant'
      ? cacheRatio > 0
        ? t('compactTelemetry', {
            passages: formatCount(report.telemetry.passagesRead, locale),
            cache: formatPercent(cacheRatio, locale, 1),
            cost: formatCostUsd(report.telemetry.estimatedCostUsd, locale),
          })
        : t('compactTelemetryNoCache', {
            passages: formatCount(report.telemetry.passagesRead, locale),
            cost: formatCostUsd(report.telemetry.estimatedCostUsd, locale),
          })
      : t('compactTelemetryDerived', {
          passages: formatCount(report.telemetry.passagesRead, locale),
        })
    : '';

  return (
    <Page wide>
      <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
        <Zap className="h-3.5 w-3.5" aria-hidden />
        {t('badge')}
      </div>

      <PageHeader title={t('title')} description={t('description')} />

      <section className="mb-6 space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-fg-faint">
            {t('chooseScope')}
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SCOPES.map((opt) => {
              const selected = opt.id === scope;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setScope(opt.id)}
                  className={cn(
                    'flex flex-col items-start rounded-xl border p-3 text-start transition-colors',
                    selected
                      ? 'border-accent bg-accent-soft shadow-xs'
                      : 'border-line bg-raised hover:border-accent/40'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                    <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden />
                    {opt.label}
                  </span>
                  <span className="mt-1 font-mono text-xs text-fg-faint tabular-nums">
                    {t('tokensApprox', {
                      tokens: formatCount(opt.approxTokensK, locale),
                      passages: formatCount(opt.approxPassages, locale),
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-fg-faint">{t('presetsLabel')}</span>
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setScope(preset.scope);
                  setQuery(preset.query);
                  void runDeepRead(preset.scope, preset.query);
                }}
                className="rounded-full border border-line bg-raised px-3 py-1 text-xs text-fg transition-colors hover:border-accent/50 hover:text-accent"
              >
                {t(preset.labelKey)}
              </button>
            ))}
          </div>

          <label
            htmlFor="savant-query"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-fg-faint"
          >
            {t('askLabel')}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="savant-query"
              type="text"
              dir="auto"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !loading && query.trim().length >= 3) {
                  void runDeepRead();
                }
              }}
              maxLength={400}
              placeholder={t('placeholder')}
              className="flex-1 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              disabled={loading || query.trim().length < 3}
              onClick={() => void runDeepRead()}
              className="btn btn-primary inline-flex shrink-0 items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {loading ? t('running') : t('runButton')}
            </button>
          </div>
        </div>
      </section>

      {quota ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-raised px-4 py-2.5 text-xs">
          <span className="text-fg-muted">
            {quota.period === 'lifetime'
              ? t('quotaLifetime', { remaining: quota.remaining, limit: quota.limit })
              : t('quotaMonthly', { remaining: quota.remaining, limit: quota.limit + quota.bonus })}
          </span>
          <span className="font-semibold text-fg-faint">{quota.tier}</span>
        </div>
      ) : null}

      {quota?.exhausted || quotaBlocked ? (
        <div className="mb-6 rounded-xl border border-status-warn-border bg-status-warn-bg p-4 text-xs text-status-warn-fg">
          <p className="font-semibold">{t('quotaExhaustedTitle')}</p>
          <p className="mt-1 opacity-90">{t('quotaExhaustedBody')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/pricing" className="btn btn-primary h-8 px-3 text-xs">
              {t('quotaUpgrade')}
            </Link>
            <Link href="/support" className="btn btn-secondary h-8 px-3 text-xs">
              {t('quotaUnlock')}
            </Link>
          </div>
        </div>
      ) : null}

      {/* Intentional offline notice: assertive alert when browser is offline */}
      {!online ? (
        <div
          role="alert"
          aria-live="assertive"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-warn-border bg-status-warn-bg px-4 py-3 text-xs text-status-warn-fg"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
            {t('offlineBanner')}
          </span>
          <Link href="/offline" className="font-semibold underline underline-offset-2">
            {t('openOfflineScope')}
          </Link>
        </div>
      ) : null}

      {/* Assertive live region reserved strictly for API errors / rate limits */}
      {error ? (
        <div
          role="alert"
          aria-live="assertive"
          className="mb-6 flex items-center gap-2 rounded-xl border border-status-danger-border bg-status-danger-bg px-4 py-3 text-sm text-status-danger-fg"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? <SavantResultSkeleton label={t('loadingAria')} /> : null}

      {!loading && report ? (
        <section className="space-y-4">
          {/* Honest fallback banner: assertive alert distinguishing budget cap, rate limit, or cooldown */}
          {report.source === 'derived' ? (() => {
            const kind = classifySavantFallback(report.fallbackReason);
            const headline =
              kind === 'budget'
                ? t('fallbackBudgetBanner')
                : kind === 'rate_limit'
                  ? t('fallbackRateLimitBanner')
                  : t('coolingDownBanner');
            return (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-2.5 rounded-xl border border-status-warn-border bg-status-warn-bg px-4 py-3 text-xs text-status-warn-fg"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="space-y-0.5">
                  <p className="font-medium">{headline}</p>
                  {report.fallbackReason ? (
                    <p className="opacity-90">{report.fallbackReason}</p>
                  ) : null}
                </div>
              </div>
            );
          })() : null}

          {/* Compact Telemetry Strip with Progressive Disclosure */}
          <div className="rounded-2xl border border-line bg-raised p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold',
                    report.source === 'savant'
                      ? 'border-status-info-border bg-status-info-bg text-status-info-fg'
                      : 'border-status-warn-border bg-status-warn-bg text-status-warn-fg'
                  )}
                >
                  <Cpu className="h-3.5 w-3.5" aria-hidden />
                  {report.source === 'savant'
                    ? t('sourceSavant', { model: report.telemetry.model ?? 'subq-savant-1.4' })
                    : t('sourceDerived')}
                </span>

                <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-medium text-fg">
                  {report.verdict === 'addressed'
                    ? t('verdictAddressed')
                    : report.verdict === 'partial'
                      ? t('verdictPartial')
                      : t('verdictUnaddressed')}
                </span>

                {/* Polite status readout: compact by default */}
                <span
                  role="status"
                  aria-live="polite"
                  className="font-mono text-fg-muted tabular-nums"
                >
                  {compactTelemetryText}
                </span>

                <button
                  type="button"
                  aria-expanded={telemetryExpanded}
                  aria-controls={telemetryDetailsId}
                  onClick={() => setTelemetryExpanded((open) => !open)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft"
                >
                  <span>{telemetryExpanded ? t('detailsHide') : t('detailsToggle')}</span>
                  <ChevronDown
                    className={cn('h-3.5 w-3.5 transition-transform', telemetryExpanded ? 'rotate-180' : '')}
                    aria-hidden
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {compareKeys.length >= 2 ? (
                  <Link
                    href={`/compare?keys=${encodeURIComponent(compareKeys.join(','))}`}
                    className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
                  >
                    <Columns2 className="h-3.5 w-3.5" aria-hidden />
                    {t('compareTop')}
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => void copyShareLink()}
                  className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 text-status-ok-fg" aria-hidden />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {copiedLink ? t('copiedLink') : t('copyShareLink')}
                </button>
                <button
                  type="button"
                  onClick={() => void copyMarkdown()}
                  className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
                >
                  {copiedMd ? (
                    <Check className="h-3.5 w-3.5 text-status-ok-fg" aria-hidden />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {copiedMd ? t('copiedMarkdown') : t('copyMarkdown')}
                </button>
                <PrintHandoutButton className="btn btn-secondary inline-flex items-center gap-1.5 text-xs print:hidden" />
              </div>
            </div>

            {telemetryExpanded ? (
              <dl
                id={telemetryDetailsId}
                className="mt-3 grid gap-2 border-t border-line-soft pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4"
              >
                <div className="rounded-lg border border-line bg-panel px-3 py-2">
                  <dt className="text-fg-faint">{t('modelLabel')}</dt>
                  <dd className="mt-0.5 font-mono text-fg" lang="en">
                    {report.telemetry.model ?? 'derived'}
                  </dd>
                </div>
                <div className="rounded-lg border border-line bg-panel px-3 py-2">
                  <dt className="text-fg-faint">
                    {t('inputTokens', { count: formatCount(report.telemetry.inputTokens, locale) })}
                  </dt>
                  <dd className="mt-0.5 font-mono text-fg tabular-nums">
                    {cacheRatio > 0
                      ? t('cacheHit', { percent: formatPercent(cacheRatio, locale, 1) })
                      : t('passagesRead', { count: formatCount(report.telemetry.passagesRead, locale) })}
                  </dd>
                </div>
                <div className="rounded-lg border border-line bg-panel px-3 py-2">
                  <dt className="text-fg-faint">
                    {t('outputTokens', { count: formatCount(report.telemetry.outputTokens, locale) })}
                  </dt>
                  <dd className="mt-0.5 font-mono text-fg tabular-nums">
                    {t('latency', { ms: formatCount(report.telemetry.latencyMs, locale) })}
                  </dd>
                </div>
                <div className="rounded-lg border border-line bg-panel px-3 py-2">
                  <dt className="text-fg-faint">{t('passagesRead', { count: formatCount(report.telemetry.passagesRead, locale) })}</dt>
                  <dd className="mt-0.5 font-mono text-fg tabular-nums">
                    {formatCostUsd(report.telemetry.estimatedCostUsd, locale)}
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>

          {/* Canon Distribution Strip */}
          {report.distribution.length > 0 ? (
            <div className="rounded-xl border border-line bg-panel p-4">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-fg-faint">
                {t('distributionTitle')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {report.distribution.map((bucket) => (
                  <div key={`${bucket.textId}-${bucket.label}`} className="flex items-center gap-2.5 text-xs">
                    <span className="w-32 shrink-0 truncate font-medium text-fg">{bucket.label}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${Math.max(12, Math.round((bucket.count / maxDistCount) * 100))}%` }}
                      />
                    </div>
                    <span className="w-6 text-end font-mono text-fg-faint tabular-nums">
                      {formatCount(bucket.count, locale)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {report.findings.length === 0 ? (
            <div className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-fg-muted">
              {t('emptyFindings')}
            </div>
          ) : (
            <div className="space-y-3">
              {report.findings.map((finding) => (
                <FindingCard key={finding.passageKey} finding={finding} locale={locale} />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </Page>
  );
}
