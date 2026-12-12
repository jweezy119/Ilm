'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  HelpCircle,
  Loader2,
  ShieldAlert,
  Sparkles,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { diffQuoteTokens } from '@ilm/shared/constants';
import type {
  CitationVerificationVerdict,
  TextAuditItem,
  TextAuditResult,
  TextId,
} from '@ilm/shared';
import { Page, PageHeader } from '@/components/Shell';
import { PrintHandoutButton } from '@/components/PrintHandoutButton';
import { AuditResultSkeleton } from '@/components/Skeletons';
import { api, ApiError } from '@/lib/api';
import { formatCount, formatPercent } from '@/lib/format';
import { useOnlineStatus } from '@/lib/use-online-status';
import { cn, getLanguageDirection, getScriptFont, getTextChipClass, getTextLabel } from '@/lib/utils';

type PresetKey = 'presetAiAudit' | 'presetComparative' | 'presetHallucination' | 'presetMultilingual';

const PRESETS: Array<{ id: string; labelKey: PresetKey; text: string }> = [
  {
    id: 'ai-audit',
    labelKey: 'presetAiAudit',
    text: [
      'Across major scriptures, mercy and non-retaliation appear repeatedly.',
      'In Quran 2:255, the verse begins, "Allah - there is no deity except Him, the Ever-Living, the Sustainer of all existence."',
      'In Matthew 5:44, Jesus teaches, "Love your enemies, bless them that curse you, do good to them that hate you."',
      'In Bhagavad Gita 2:47, Krishna says, "You have a right to action alone, never to its fruits."',
      'Meanwhile, Genesis 1:1 famously states, "And the stars sang together in the garden of Eden."',
    ].join('\n\n'),
  },
  {
    id: 'comparative',
    labelKey: 'presetComparative',
    text: [
      'On light and creation: compare Genesis 1:3 ("And God said, Let there be light: and there was light"),',
      'John 1:4, Quran 24:35, and Tao Te Ching 1.',
      'On overcoming anger: compare Dhammapada 1:5 with Quran 41:34.',
    ].join(' '),
  },
  {
    id: 'hallucination',
    labelKey: 'presetHallucination',
    text: [
      'As John 3:16 states, "For God so loved the world, that he gave his only begotten Son."',
      'However, Quran 115:9 says, "Seek wisdom even unto the farthest ocean."',
      'And Proverbs 15:1 reminds us, "A soft answer turneth away wrath."',
    ].join('\n'),
  },
  {
    id: 'multilingual',
    labelKey: 'presetMultilingual',
    text: [
      'Compare John 3:16-17 ("For God so loved the world, that he gave his only begotten Son... For God sent not his Son into the world to condemn the world")',
      'with سورة البقرة ٢:٢٥٥ «الله لا إله إلا هو الحي القيوم»',
      'and בראשית 1:1 alongside תהילים 23:1-3.',
    ].join('\n\n'),
  },
];

type VerdictLabelKey =
  | 'verdictExact'
  | 'verdictParaphrase'
  | 'verdictMismatch'
  | 'verdictCitationOnly'
  | 'verdictNotFound';

const VERDICT_META: Record<
  CitationVerificationVerdict,
  { labelKey: VerdictLabelKey; className: string; icon: typeof CheckCircle2 }
> = {
  verified_exact: {
    labelKey: 'verdictExact',
    className: 'bg-status-ok-bg text-status-ok-fg border border-status-ok-border',
    icon: CheckCircle2,
  },
  verified_paraphrase: {
    labelKey: 'verdictParaphrase',
    className: 'bg-status-info-bg text-status-info-fg border border-status-info-border',
    icon: FileCheck2,
  },
  mismatch: {
    labelKey: 'verdictMismatch',
    className: 'bg-status-danger-bg text-status-danger-fg border border-status-danger-border',
    icon: ShieldAlert,
  },
  citation_verified_no_quote: {
    labelKey: 'verdictCitationOnly',
    className: 'bg-status-neutral-bg text-status-neutral-fg border border-status-neutral-border',
    icon: CheckCircle2,
  },
  citation_not_found: {
    labelKey: 'verdictNotFound',
    className: 'bg-status-warn-bg text-status-warn-fg border border-status-warn-border',
    icon: XCircle,
  },
};

function formatAuditMarkdown(
  report: TextAuditResult,
  verdictLabel: (verdict: CitationVerificationVerdict) => string,
  locale: string
): string {
  const { summary, items } = report;
  const lines: string[] = [
    '# Ilm Scripture Citation Audit (Zero Prose)',
    '',
    `- **Citations checked:** ${formatCount(summary.totalCitations, locale)}`,
    `- **Verified exact:** ${formatCount(summary.verifiedExact, locale)}`,
    `- **Paraphrase:** ${formatCount(summary.verifiedParaphrase, locale)}`,
    `- **Quote mismatch:** ${formatCount(summary.mismatch, locale)}`,
    `- **Citation only:** ${formatCount(summary.citationOnly, locale)}`,
    `- **Not found:** ${formatCount(summary.notFound, locale)}`,
    '',
  ];

  for (const item of items) {
    const overlap =
      item.tokenOverlap !== null ? ` (${formatPercent(item.tokenOverlap, locale, 0)} token overlap)` : '';
    lines.push(`## ${item.rawCitation} — ${verdictLabel(item.verdict)}${overlap}`);
    if (item.url) lines.push(`- **Primary source:** ${item.reference ?? item.resolvedPassageKey} — ${item.url}`);
    if (item.claimedQuote) lines.push(`- **Claimed quote:** "${item.claimedQuote}"`);
    if (item.primaryTranslation) lines.push(`- **Verbatim text:** "${item.primaryTranslation}"`);
    lines.push('');
  }

  return lines.join('\n').trim();
}

function AuditCard({ item, locale }: { item: TextAuditItem; locale: string }) {
  const t = useTranslations('verify');
  const meta = VERDICT_META[item.verdict];
  const Icon = meta.icon;
  const passagePath = item.resolvedPassageKey
    ? `/passage/${item.resolvedPassageKey.split(':').map(encodeURIComponent).join('/')}`
    : null;
  const lang =
    item.textId === 'quran'
      ? 'arabic'
      : item.textId === 'torah' || item.textId === 'ot' || item.textId === 'talmud'
        ? 'hebrew'
        : item.textId === 'nt'
          ? 'greek'
          : item.textId === 'gita'
            ? 'sanskrit'
            : item.textId === 'tao'
              ? 'chinese'
              : 'english';

  const diffReference =
    item.matchedTranslationName === 'original' && item.originalText
      ? item.originalText
      : item.primaryTranslation;
  const quoteTokens =
    item.claimedQuote && diffReference && item.verdict !== 'verified_exact'
      ? diffQuoteTokens(item.claimedQuote, diffReference)
      : null;
  const hasDiffHighlights = Boolean(quoteTokens?.some((tok) => tok.isWord && !tok.matched));
  const diffHighlightClass =
    item.verdict === 'mismatch'
      ? 'rounded bg-status-danger-bg px-0.5 text-status-danger-fg underline decoration-status-danger-fg/70 decoration-wavy underline-offset-2'
      : 'rounded bg-status-warn-bg px-0.5 text-status-warn-fg underline decoration-status-warn-fg/70 underline-offset-2';

  const rangeCount = item.resolvedPassageKeys?.length ?? 0;

  return (
    <article className="cv-auto rounded-xl border border-line bg-panel p-4">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium', meta.className)}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {t(meta.labelKey)}
        </span>

        {item.textId ? (
          <span className={getTextChipClass(item.textId as TextId)}>{getTextLabel(item.textId as TextId, true)}</span>
        ) : null}

        <span className="font-mono text-xs font-medium text-fg">{item.rawCitation}</span>

        {rangeCount > 1 ? (
          <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-medium text-fg-muted tabular-nums">
            {t('versesCount', { count: rangeCount })}
          </span>
        ) : null}

        {item.tokenOverlap !== null ? (
          <span className="ms-auto font-mono text-xs text-fg-faint tabular-nums">
            {t('lexicalOverlap', { percent: Math.round(item.tokenOverlap * 100) })}
          </span>
        ) : null}
      </header>

      {item.claimedQuote ? (
        <div className="mb-3 rounded-lg border border-line bg-raised px-3 py-2">
          <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-fg-faint">
              {t('claimedQuote')}
            </p>
            {hasDiffHighlights ? (
              <span className="text-xs text-fg-faint">{t('diffLegend')}</span>
            ) : null}
          </div>
          <p className="text-sm italic text-fg" dir="auto">
            &ldquo;
            {quoteTokens
              ? quoteTokens.map((tok, i) =>
                  tok.isWord && !tok.matched ? (
                    <mark key={i} className={diffHighlightClass}>
                      {tok.text}
                    </mark>
                  ) : (
                    <span key={i}>{tok.text}</span>
                  )
                )
              : item.claimedQuote}
            &rdquo;
          </p>
        </div>
      ) : null}

      {item.primaryTranslation ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-fg-faint">
              {t('verbatimText', { ref: item.reference ?? item.resolvedPassageKey ?? '' })}
            </p>
            {passagePath ? (
              <Link
                href={passagePath}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                {t('openPassage')} <ExternalLink className="h-3 w-3" aria-hidden />
              </Link>
            ) : null}
          </div>
          {item.originalText ? (
            <p dir={getLanguageDirection(lang)} className={cn('text-fg-muted', getScriptFont(lang))}>
              {item.originalText}
            </p>
          ) : null}
          <p className="text-sm leading-relaxed text-fg">{item.primaryTranslation}</p>
        </div>
      ) : (
        <p className="flex items-center gap-1.5 text-sm text-fg-muted">
          <HelpCircle className="h-4 w-4 shrink-0 text-fg-faint" aria-hidden />
          {t('notFoundInCorpora', { citation: item.rawCitation })}
        </p>
      )}
    </article>
  );
}

export default function VerifyClient() {
  const t = useTranslations('verify');
  const locale = useLocale();
  const online = useOnlineStatus();
  const [text, setText] = useState(PRESETS[0].text);
  const [report, setReport] = useState<TextAuditResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function runAudit(inputText = text) {
    const trimmed = inputText.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const result = await api.audit(trimmed);
      setReport(result);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('auditFailed'));
    } finally {
      setLoading(false);
    }
  }

  async function copyMarkdown() {
    if (!report) return;
    const md = formatAuditMarkdown(report, (verdict) => t(VERDICT_META[verdict].labelKey), locale);
    await navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Page wide>
      <PageHeader title={t('pageTitle')} description={t('description')} />

      <section className="mb-6 rounded-xl border border-line bg-panel p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-fg-faint">{t('trySample')}</span>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setText(preset.text);
                void runAudit(preset.text);
              }}
              className="rounded-full border border-line bg-raised px-3 py-1 text-xs text-fg transition-colors hover:border-accent/50 hover:text-accent"
            >
              {t(preset.labelKey)}
            </button>
          ))}
        </div>

        <label htmlFor="audit-input" className="sr-only">
          {t('inputLabel')}
        </label>
        <textarea
          id="audit-input"
          rows={7}
          dir="auto"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={30000}
          placeholder={t('placeholder')}
          className="w-full rounded-lg border border-line bg-raised p-3 text-sm leading-relaxed text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-fg-faint tabular-nums">
            {t('charCount', { count: formatCount(text.length, locale) })}
          </span>
          <div className="flex items-center gap-2">
            <Link href="/developers" className="text-xs text-fg-muted hover:text-accent hover:underline">
              {t('useViaMcp')}
            </Link>
            <button
              type="button"
              disabled={loading || !text.trim()}
              onClick={() => void runAudit()}
              className="btn btn-primary inline-flex items-center gap-2"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {loading ? t('auditing') : t('auditButton')}
            </button>
          </div>
        </div>
      </section>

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

      {loading ? <AuditResultSkeleton label={t('loadingAria')} /> : null}

      {!loading && report ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised p-4">
            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-fg tabular-nums">
                {t('citationsFound', { count: report.summary.totalCitations })}
              </span>
              <span className="rounded-full border border-status-ok-border bg-status-ok-bg px-2.5 py-0.5 font-medium text-status-ok-fg tabular-nums">
                {t('summaryExact', { count: report.summary.verifiedExact })}
              </span>
              <span className="rounded-full border border-status-info-border bg-status-info-bg px-2.5 py-0.5 font-medium text-status-info-fg tabular-nums">
                {t('summaryParaphrase', { count: report.summary.verifiedParaphrase })}
              </span>
              <span className="rounded-full border border-status-danger-border bg-status-danger-bg px-2.5 py-0.5 font-medium text-status-danger-fg tabular-nums">
                {t('summaryMismatch', { count: report.summary.mismatch })}
              </span>
              <span className="rounded-full border border-status-neutral-border bg-status-neutral-bg px-2.5 py-0.5 font-medium text-status-neutral-fg tabular-nums">
                {t('summaryCitationOnly', { count: report.summary.citationOnly })}
              </span>
              <span className="rounded-full border border-status-warn-border bg-status-warn-bg px-2.5 py-0.5 font-medium text-status-warn-fg tabular-nums">
                {t('summaryNotFound', { count: report.summary.notFound })}
              </span>
            </div>

            {report.items.length > 0 ? (
              <div className="no-print flex flex-wrap items-center gap-2">
                <PrintHandoutButton className="btn btn-secondary inline-flex items-center gap-1.5 text-xs print:hidden" />
                <button
                  type="button"
                  onClick={() => void copyMarkdown()}
                  className="btn btn-secondary inline-flex items-center gap-1.5 text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-status-ok-fg" aria-hidden />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                  )}
                  {copied ? t('copiedMarkdown') : t('copyMarkdown')}
                </button>
              </div>
            ) : null}
          </div>

          {report.truncated ? <p className="text-xs text-fg-faint">{t('truncated')}</p> : null}

          {report.items.length === 0 ? (
            <div className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-fg-muted">
              {t('emptyState')}
            </div>
          ) : (
            <div className="space-y-3">
              {report.items.map((item, idx) => (
                <AuditCard key={`${item.rawCitation}-${idx}`} item={item} locale={locale} />
              ))}
            </div>
          )}
        </section>
      ) : null}
    </Page>
  );
}
