'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { AlertTriangle, ArrowRight, Loader2, Scale } from 'lucide-react';
import type { TextId, WeighEvidence, WeighResponse, WeighTradition } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { Page, PageHeader } from '@/components/Shell';
import { SourceBadge } from '@/components/SourceBadge';
import { TEXT_IDS, cn, getTextChipClass, getTextLabel, percent } from '@/lib/utils';

const STANCE_LABEL: Record<string, string> = {
  supports: 'Supports',
  contradicts: 'Contradicts',
  qualifies: 'Qualifies',
  mentions: 'Mentions',
  unrelated: 'Unrelated',
  affirms: 'Affirms',
  denies: 'Denies',
  answers: 'Answers',
  partial: 'Partly answers',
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

const OVERALL_LABEL: Record<string, string> = {
  supported: 'Supported',
  mixed: 'Mixed',
  contradicted: 'Contradicted',
  addressed: 'Addressed',
  unaddressed: 'Not addressed',
  unknown: 'Undecided',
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
  return (
    <li className="space-y-1.5 border-t border-line-soft pt-3 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <Link href={passageHref(item.passageKey)} className="font-medium text-accent hover:underline">
          {item.reference}
        </Link>
        <div className="flex items-center gap-1.5">
          <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider', STANCE_STYLE[item.stance])}>
            {STANCE_LABEL[item.stance] ?? item.stance}
          </span>
          <span className="font-mono text-[11px] text-fg-faint" title="Strength">
            {percent(item.strength)}
          </span>
          <SourceBadge source={item.source} />
        </div>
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
          <span className="font-mono text-[11px] text-fg-faint" title="Probability this tradition addresses the input">
            {percent(tradition.addressed)}
          </span>
          <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest', VERDICT_STYLE[tradition.verdict])}>
            {tradition.verdict}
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
        <p className="text-sm text-fg-muted">
          {tradition.evidence.length} passages examined, none support or oppose it.
        </p>
      )}
    </section>
  );
}

export function WeighClient() {
  const [input, setInput] = useState('');
  const [selected, setSelected] = useState<Set<TextId>>(new Set(TEXT_IDS));
  const [result, setResult] = useState<WeighResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const toggleText = (textId: TextId) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(textId)) next.delete(textId);
      else next.add(textId);
      return next.size === 0 ? new Set(TEXT_IDS) : next;
    });
  };

  const run = useCallback(
    async (value: string) => {
      const trimmed = value.trim();
      if (trimmed.length < 2) return;
      const seq = ++seqRef.current;
      setLoading(true);
      setError(null);
      try {
        const data = await api.weigh({
          input: trimmed,
          texts: selected.size === TEXT_IDS.length ? undefined : [...selected],
          limit: 3,
        });
        if (seq === seqRef.current) setResult(data);
      } catch (caught) {
        if (seq !== seqRef.current) return;
        setResult(null);
        setError(caught instanceof ApiError ? caught.message : 'Could not reach the API. Try again.');
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [selected]
  );

  const silent = useMemo(() => {
    if (!result) return [];
    const seen = new Set(result.traditions.map((t) => t.textId));
    return [...selected].filter((textId) => !seen.has(textId));
  }, [result, selected]);

  return (
    <Page wide>
      <PageHeader
        title="Weigh a claim"
        description="Type a statement or a question. Ilm reports, tradition by tradition, which passages support it, which oppose it, and where the texts say nothing."
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(input);
        }}
        className="mb-4 flex flex-col gap-2 sm:flex-row"
      >
        <div className="relative flex-1">
          <Scale className="pointer-events-none absolute inset-y-0 start-3.5 my-auto h-4 w-4 text-fg-faint" aria-hidden />
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="e.g. Forgiving others is required, or: Is fasting required?"
            aria-label="Statement or question"
            className="h-11 w-full rounded-xl border border-line bg-panel ps-10 pe-4 text-sm text-fg outline-none transition-colors focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </div>
        <button type="submit" disabled={loading || input.trim().length < 2} className="btn btn-primary h-11 px-5">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
          Weigh
        </button>
      </form>

      <fieldset className="mb-6">
        <legend className="mb-2 text-xs font-medium uppercase tracking-wider text-fg-faint">Traditions</legend>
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
      </fieldset>

      {error ? (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {!result && !loading ? (
        <section className="rounded-2xl border border-line bg-panel/40 p-6">
          <p className="mb-3 text-xs font-medium uppercase tracking-wider text-fg-faint">Try one</p>
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => {
                  setInput(starter);
                  void run(starter);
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
          Reading each tradition…
        </div>
      ) : null}

      {result && !loading ? (
        <div className="animate-fade-up space-y-5">
          <section className="glass-surface rounded-2xl border border-line p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">“{result.input}”</span>
                <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest', VERDICT_STYLE[result.overall] ?? VERDICT_STYLE.unknown)}>
                  {OVERALL_LABEL[result.overall] ?? result.overall}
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
                        <span key={stance} title={STANCE_LABEL[stance] ?? stance}>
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
                  title="No matching passage was found in this tradition"
                >
                  {getTextLabel(textId)}
                  <span className="font-mono text-[10px]">0</span>
                </span>
              ))}
            </div>
          </section>

          {result.traditions.length === 0 ? (
            <p className="rounded-2xl border border-line bg-panel/40 p-6 text-sm text-fg-muted">
              No passage in the selected traditions matched. Try different wording or fewer traditions.
            </p>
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
