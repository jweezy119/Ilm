'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { History, RotateCw } from 'lucide-react';
import type { HistoricalClaim, HistoricalContext, Passage } from '@ilm/shared';
import { cn, getTextLabel } from '@/lib/utils';
import { formatRange } from '@/lib/historical';

/**
 * One card for what is known about a passage: its place in the corpus on the
 * front, the sourced historical context on the back.
 *
 * The back is deliberately ranges with a basis and a citation, never a single
 * year and never an unsourced estimate. When nothing is recorded it says so,
 * because an empty panel reads as "this text has no history".
 */

const BASIS_CLASSES: Record<HistoricalClaim['basis'], string> = {
  scholarly_consensus: 'border-ink-300 text-ink-600 dark:border-ink-700 dark:text-ink-400',
  traditional: 'border-ink-300 text-ink-600 dark:border-ink-700 dark:text-ink-400',
  disputed: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  extant_witness: 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300',
};

function SourceLine({ source, sourceUrl }: { source: string; sourceUrl?: string }) {
  const t = useTranslations('provenance');
  return (
    <p className="text-xs text-ink-500">
      {t('source')}:{' '}
      {sourceUrl ? (
        <a href={sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-ink-700 dark:hover:text-ink-300">
          {source}
        </a>
      ) : (
        source
      )}
    </p>
  );
}

export function ProvenanceFlip({
  facts,
  themes = [],
  historical,
}: {
  facts: Array<[string, string]>;
  themes?: Array<{ theme: string }>;
  historical?: HistoricalContext;
}) {
  const t = useTranslations('provenance');
  const [flipped, setFlipped] = useState(false);
  const frontId = useId();
  const backId = useId();

  const shownThemes = themes.slice(0, 3);
  const hasHistory = Boolean(historical && (historical.claims.length > 0 || historical.origin));

  return (
    <section className="mt-6 rounded-xl border border-ink-200 bg-white p-4 dark:border-ink-800 dark:bg-ink-900">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{flipped ? t('historical') : t('about')}</h2>
        <button
          type="button"
          onClick={() => setFlipped((value) => !value)}
          aria-expanded={flipped}
          // Always the face being revealed: that is what expanded describes.
          aria-controls={backId}
          className="inline-flex items-center gap-1.5 rounded-lg border border-ink-300 px-2.5 py-1 text-xs font-medium text-ink-600 transition-colors hover:border-emerald-700 hover:text-emerald-800 dark:border-ink-700 dark:text-ink-400 dark:hover:border-emerald-500 dark:hover:text-emerald-400"
        >
          {flipped ? <RotateCw className="h-3.5 w-3.5" aria-hidden /> : <History className="h-3.5 w-3.5" aria-hidden />}
          {flipped ? t('showFacts') : t('showHistory')}
        </button>
      </div>

      <div className={cn('flip-card', flipped && 'is-flipped')}>
        <div className="flip-inner">
          <div id={frontId} className="flip-face flip-front" aria-hidden={flipped} inert={flipped}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs uppercase tracking-wide text-ink-500">{label}</dt>
                  <dd className="truncate text-ink-900 dark:text-ink-100">{value}</dd>
                </div>
              ))}
            </dl>

            {shownThemes.length > 0 ? (
              <div className="mt-3">
                <p className="text-xs uppercase tracking-wide text-ink-500">{t('themes')}</p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {shownThemes.map((theme) => (
                    <li
                      key={theme.theme}
                      className="rounded-full border border-ink-300 px-2 py-0.5 text-xs dark:border-ink-700"
                    >
                      {theme.theme.replace(/_/g, ' ')}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div id={backId} className="flip-face flip-back" aria-hidden={!flipped} inert={!flipped}>
            {hasHistory && historical ? (
              <>
                <ul className="space-y-3">
                  {historical.claims.map((claim, index) => (
                    <li key={`${claim.kind}-${claim.label}-${index}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm tabular-nums text-ink-900 dark:text-ink-100">
                          {formatRange(claim, t('bce'), t('ce'))}
                        </span>
                        <span className={cn('rounded-full border px-2 py-0.5 text-[11px]', BASIS_CLASSES[claim.basis])}>
                          {t(`basis.${claim.basis}`)}
                        </span>
                        {claim.review.status === 'unreviewed' ? (
                          <span
                            className="rounded-full border border-dashed border-ink-300 px-2 py-0.5 text-[11px] text-ink-500 dark:border-ink-700 dark:text-ink-400"
                            title={t('unreviewedHint')}
                          >
                            {t('unreviewed')}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-sm text-ink-800 dark:text-ink-200">{claim.label}</p>
                      <SourceLine source={claim.source} sourceUrl={claim.sourceUrl} />
                    </li>
                  ))}

                  {historical.origin ? (
                    <li>
                      <p className="text-xs uppercase tracking-wide text-ink-500">{t('origin')}</p>
                      <p className="text-sm text-ink-800 dark:text-ink-200">{historical.origin.place}</p>
                      <SourceLine source={historical.origin.source} sourceUrl={historical.origin.sourceUrl} />
                    </li>
                  ) : null}
                </ul>

                <p className="mt-3 text-xs leading-relaxed text-ink-500">{t('rangeNote')}</p>
              </>
            ) : (
              <p className="text-sm text-ink-500">{t('noDating')}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The passage-page card: facts about the passage, dated context on the back. */
export function ProvenanceCard({ passage }: { passage: Passage }) {
  const t = useTranslations('provenance');
  const facts: Array<[string, string]> = [
    [t('corpus'), getTextLabel(passage.textId)],
    [t('reference'), `${passage.book} ${passage.chapter}:${passage.verse}`],
    [t('language'), passage.metadata.language],
    ...(passage.primaryTranslationName
      ? ([[t('translation'), passage.primaryTranslationName]] as Array<[string, string]>)
      : []),
    ...(passage.metadata.revelationOrder
      ? ([[t('revelationOrder'), String(passage.metadata.revelationOrder)]] as Array<[string, string]>)
      : []),
  ];

  return <ProvenanceFlip facts={facts} themes={passage.themes} historical={passage.historical} />;
}
