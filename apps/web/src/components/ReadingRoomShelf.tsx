'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';
import { ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { TEXT_IDS } from '@/lib/utils';
import type { TextId } from '@ilm/shared';

/**
 * The quiet reading shelf under the landing proof strip.
 *
 * It is a row of links, not a card grid: eleven traditions, each one a direct
 * jump into the Reading Room. Counts come from `/api/texts`, the same endpoint
 * the library and search use, so the shelf cannot advertise a text this
 * deployment does not hold. The fetch is lazy and the links are server-rendered
 * markup; until the counts arrive the row shows its shape, not a loading spinner.
 */
export function ReadingRoomShelf() {
  const t = useTranslations('reading');
  const [items, setItems] = useState<Array<{ textId: TextId; name: string; original: string; books: number; passages: number }> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .corpus()
      .then((corpus) => {
        if (cancelled) return;
        const byId = new Map(corpus.texts.map((text) => [text.textId, text]));
        const rows = TEXT_IDS.map((textId) => {
          const stat = byId.get(textId);
          if (!stat || stat.passageCount === 0) return null;
          return {
            textId,
            name: t(`readingTraditions.${textId}.name`),
            original: t(`readingTraditions.${textId}.original`),
            books: stat.bookCount,
            passages: stat.passageCount,
          };
        }).filter((row): row is NonNullable<typeof row> => row !== null);
        setItems(rows);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
    // The catalogue is keyed by locale and the shelf is mounted once per locale;
    // listing `t` here would refetch on every render if the translator identity
    // is not stable. The server has already chosen the locale for this tree.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (items === null) {
    return (
      <section aria-label={t('readingBrowse')} className="mt-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium">{t('readingRoomHeading')}</h2>
          <span className="h-4 w-24 animate-pulse rounded bg-line" aria-hidden />
        </div>
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {TEXT_IDS.map((id) => (
            <div key={id} className="h-[5.5rem] w-[10.5rem] shrink-0 animate-pulse rounded-xl border border-line bg-panel/40" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t('readingBrowse')} className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">{t('readingRoomHeading')}</h2>
        <Link
          href="/library"
          className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
        >
          {t('browseAllTexts')}
          <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden />
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-fg-muted">{t('readingUnavailable')}</p>
      ) : (
        <ul className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {items.map((item) => (
            <li key={item.textId} className="shrink-0">
              <Link
                href={`/read?text=${item.textId}`}
                className="flex w-[10.5rem] flex-col rounded-xl border border-line bg-panel/50 p-3 transition-colors hover:border-accent/50 hover:bg-panel"
              >
                <span className="text-[10px] uppercase tracking-wider text-fg-faint" dir="auto">
                  {item.original}
                </span>
                <span className="mt-1 text-sm font-medium leading-tight">{item.name}</span>
                <span className="mt-auto pt-2 text-[11px] text-fg-muted">
                  {t('readingBooksCount', { count: item.books })} ·{' '}
                  {t('readingPassages', { count: item.passages })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}