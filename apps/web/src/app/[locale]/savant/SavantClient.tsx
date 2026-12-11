'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Columns2,
  Copy,
  Cpu,
  ExternalLink,
  Link2,
  Loader2,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  SavantDeepReadResult,
  SavantEvidenceRole,
  SavantFinding,
  SavantScopeId,
  TextId,
} from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { api, ApiError } from '@/lib/api';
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
    className: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
  },
  metaphor: {
    labelKey: 'roleMetaphor',
    className: 'bg-violet-100 text-violet-900 dark:bg-violet-950/60 dark:text-violet-200',
  },
  narrative: {
    labelKey: 'roleNarrative',
    className: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200',
  },
  counterpoint: {
    labelKey: 'roleCounterpoint',
    className: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  },
  allusion: {
    labelKey: 'roleAllusion',
    className: 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200',
  },
};

function highlightSpan(text: string, span: string | null) {
  if (!span || span.length < 4) return text;
  const idx = text.toLowerCase().indexOf(span.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-accent/15 px-0.5 text-fg underline decoration-accent/50 underline-offset-2">
        {text.slice(idx, idx + span.length)}
      </mark>
      {text.slice(idx + span.length)}
    </>
  );
}

function formatMarkdown(report: SavantDeepReadResult): string {
  const lines = [
    `# Ilm Whole-Canon Deep Read (#BuiltWithSavant — Zero Prose)`,
    '',
    `- **Canon:** ${report.scopeLabel} (${report.telemetry.passagesRead.toLocaleString()} passages read in 1 pass)`,
    `- **Query:** ${report.query}`,
    `- **Verdict:** ${report.verdict} · **Source:** ${report.source}${report.telemetry.model ? ` (${report.telemetry.model})` : ''}`,
    `- **Telemetry:** ${report.telemetry.inputTokens.toLocaleString()} input tokens (${report.telemetry.cachedInputTokens.toLocaleString()} cached) · ${report.telemetry.latencyMs}ms · $${report.telemetry.estimatedCostUsd.toFixed(4)}`,
    '',
  ];
  for (const f of report.findings) {
    lines.push(`## ${f.reference} [${f.role} · ${Math.round(f.confidence * 100)}%]`);
    lines.push(`- **Source:** ${f.url}`);
    lines.push(`- **Verbatim:** "${f.translation}"`);
    lines.push('');
  }
  return lines.join('\n').trim();
}

function FindingCard({ finding }: { finding: SavantFinding }) {
  const t = useTranslations('savant');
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
        <span className="ms-auto font-mono text-xs text-fg-faint tabular-nums">
          {Math.round(finding.confidence * 100)}%
        </span>
        <Link
          href={passagePath}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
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
    </article>
  );
}

export default function SavantClient() {
  const t = useTranslations('savant');
  const [scope, setScope] = useState<SavantScopeId>(PRESETS[0].scope);
  const [query, setQuery] = useState(PRESETS[0].query);
  const [report, setReport] = useState<SavantDeepReadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  async function runDeepRead(nextScope = scope, nextQuery = query) {
    const trimmed = nextQuery.trim();
    if (trimmed.length < 3) return;
    setLoading(true);
    setError(null);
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
    } catch (caught) {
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
    await navigator.clipboard.writeText(formatMarkdown(report));
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  }

  const maxDistCount = report?.distribution.reduce((m, b) => Math.max(m, b.count), 1) ?? 1;
  const compareKeys = report?.findings.slice(0, 6).map((f) => f.passageKey) ?? [];
  const cacheHitPct =
    report && report.telemetry.inputTokens > 0
      ? Math.round((report.telemetry.cachedInputTokens / report.telemetry.inputTokens) * 100)
      : 0;

  return (
    <Page wide>
      <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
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
                  onClick={() => setScope(opt.id)}
                  className={cn(
                    'flex flex-col items-start rounded-xl border p-3 text-start transition-all',
                    selected
                      ? 'border-accent bg-accent/10 shadow-xs'
                      : 'border-line bg-raised hover:border-accent/40'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                    <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden />
                    {opt.label}
                  </span>
                  <span className="mt-1 font-mono text-[11px] text-fg-faint tabular-nums">
                    {t('tokensApprox', {
                      tokens: opt.approxTokensK,
                      passages: opt.approxPassages.toLocaleString(),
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

          <label htmlFor="savant-query" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-fg-faint">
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

      {error ? (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {error}
        </div>
      ) : null}

      {report ? (
        <section className="space-y-4">
          {/* Live SubQ Savant Telemetry Strip */}
          <div className="rounded-2xl border border-line bg-raised p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold',
                    report.source === 'savant'
                      ? 'bg-accent/15 text-accent'
                      : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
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

                <span className="font-mono text-fg-muted tabular-nums">
                  {t('passagesRead', { count: report.telemetry.passagesRead.toLocaleString() })}
                </span>

                {report.telemetry.inputTokens > 0 ? (
                  <>
                    <span className="font-mono text-fg-muted tabular-nums">
                      · {t('inputTokens', { count: report.telemetry.inputTokens.toLocaleString() })}
                    </span>
                    {cacheHitPct > 0 ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-900 tabular-nums dark:bg-emerald-950/60 dark:text-emerald-200">
                        {t('cacheHit', { percent: cacheHitPct })}
                      </span>
                    ) : null}
                    <span className="font-mono text-fg-faint tabular-nums">
                      · {t('estCost', { cost: report.telemetry.estimatedCostUsd.toFixed(4) })}
                    </span>
                  </>
                ) : null}

                <span className="font-mono text-fg-faint tabular-nums">
                  · {t('latency', { ms: report.telemetry.latencyMs.toLocaleString() })}
                </span>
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
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Link2 className="h-3.5 w-3.5" />}
                  {copiedLink ? t('copiedLink') : t('copyShareLink')}
                </button>
                <button
                  type="button"
                  onClick={() => void copyMarkdown()}
                  className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
                >
                  {copiedMd ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedMd ? t('copiedMarkdown') : t('copyMarkdown')}
                </button>
              </div>
            </div>

            {report.fallbackReason ? (
              <p className="mt-2 text-xs text-fg-muted">{report.fallbackReason}</p>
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
                    <span className="w-6 text-end font-mono text-fg-faint tabular-nums">{bucket.count}</span>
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
                <FindingCard key={finding.passageKey} finding={finding} />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </Page>
  );
}
