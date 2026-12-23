'use client';

import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { getTextLabel, TEXT_IDS } from '@/lib/utils';

/**
 * The quiet reading shelf under the landing proof strip.
 *
 * It is a row of links, not a card grid: eleven texts, each one a direct
 * jump into the Reading Room. The links are server-rendered static markup, so
 * the landing view makes no per-visitor `/api/texts` call; the Reading Room
 * fetches catalogue detail when a reader actually opens a text.
 */
export function ReadingRoomShelf() {
  const t = useTranslations('reading');

  // Static server-rendered links: no counts and no per-visitor /api/texts call
  // on the landing view. The Reading Room itself can fetch catalogue detail when
  // a reader actually opens a text.
  return (
    <section aria-label={t('readingBrowse')} className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">{t('readingRoomHeading')}</h2>
        <Link href="/library" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
          {t('browseAllTexts')}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
        </Link>
      </div>
      <ul className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
        {TEXT_IDS.map((textId) => (
          <li key={textId} className="shrink-0">
            <Link
              href={`/read?text=${textId}`}
              className="flex w-[10.5rem] flex-col rounded-xl border border-line bg-panel/50 p-3 transition-colors hover:border-accent/50 hover:bg-panel"
            >
              <span className="text-[10px] uppercase tracking-wider text-fg-faint" dir="auto">
                {getTextLabel(textId)}
              </span>
              <span className="mt-1 text-sm font-medium leading-tight">{textId}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
