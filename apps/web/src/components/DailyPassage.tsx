import { getLocale, getTranslations } from 'next-intl/server';
import { dailyPassageFor, passagePath } from '@/lib/passage-of-day';

/**
 * Server-rendered "Today's passage".
 *
 * This is deliberately not a client component: the manifest is bundled, the
 * date is UTC, and the HTML is static/ISR. There is no fetch and no browser storage write on this view. The original script keeps its own direction
 * and language; the translation is set as left-to-right English.
 */
export async function DailyPassage() {
  const [locale, t] = await Promise.all([getLocale(), getTranslations('search')]);
  const passage = dailyPassageFor();
  const hasOriginal = passage.originalText.trim().length > 0;

  return (
    <section
      aria-labelledby="passage-of-day-heading"
      className="mb-8 rounded-2xl border border-emerald-900/15 bg-[#f4efe3] p-5 text-charcoal shadow-sm dark:border-emerald-100/15 dark:bg-[#10201a] dark:text-[#e8e2d4]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-800 dark:text-emerald-200">
          {t('passageOfDayLabel')}
        </p>
        <p className="font-mono text-[11px] text-stone-600 dark:text-stone-400">
          {passage.dateKey} · UTC
        </p>
      </div>

      <h2 id="passage-of-day-heading" className="mt-2 text-lg font-semibold tracking-tight">
        {passage.book} {passage.chapter}:{passage.verse}
      </h2>

      {hasOriginal ? (
        <>
          <p className="mt-3 text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
            {t('passageOfDayOriginal')}
          </p>
          <blockquote
          lang={passage.originalLanguage}
          dir={passage.originalDirection}
          className="mt-3 whitespace-pre-line font-serif text-lg leading-loose text-emerald-950 dark:text-emerald-100"
        >
          {passage.originalText}
        </blockquote>
        </>
      ) : null}

      <p className="mt-2 text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-stone-400">
        {t('passageOfDayTranslation')}
      </p>
      <blockquote lang={passage.translationLanguage} dir={passage.translationDirection} className="mt-2 text-[15px] leading-relaxed text-stone-800 dark:text-stone-300">
        “{passage.translation}”
      </blockquote>

      <p className="mt-2 text-[11px] leading-relaxed text-stone-600 dark:text-stone-400">
        <span className="font-medium text-stone-800 dark:text-stone-200">{passage.translator}</span>
        {passage.year ? `, ${passage.year}` : ''} · {passage.license.replace('_', ' ')} ·{' '}
        <a
          href={passagePath(locale, passage.passageKey)}
          className="underline decoration-emerald-700/40 underline-offset-2 hover:decoration-emerald-700"
        >
          {t('passageOfDayRead')}
        </a>
        {' · '}
        <a href={passage.sourceUrl} className="underline decoration-emerald-700/40 underline-offset-2 hover:decoration-emerald-700">
          {t('passageOfDaySource')}
        </a>
      </p>
    </section>
  );
}
