'use client';

import { useEffect, useState } from 'react';
import { BookOpen, Loader2, X, Languages, Search } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import type { LexiconLookup, TextId } from '@ilm/shared';
import { api, ApiError } from '@/lib/api';
import { cn, getScriptFont, getTextChipClass, getTextLabel } from '@/lib/utils';
import { tokenizeLookupableText } from '@/lib/lexicon-tokens';
import { useDisclosurePanel } from '@/lib/useDisclosurePanel';

/**
 * Scripts a lexicon in this library covers: Hebrew/Aramaic (Sefaria),
 * Arabic, Greek, Sanskrit & Classical Chinese (Wiktionary), and English
 * (Wiktionary + KJV classical senses).
 */
export const LEXICON_LANGUAGES = new Set(['hebrew', 'aramaic', 'arabic', 'greek', 'sanskrit', 'chinese', 'english']);

/**
 * Text with each word tappable for published dictionary entries.
 * Use `subtle` for long English translations so words highlight on hover
 * without covering the whole paragraph in dotted underlines.
 */
export function LookupableText({
  text,
  className,
  dir,
  subtle = false,
}: {
  text: string;
  className?: string;
  dir?: 'rtl' | 'ltr';
  subtle?: boolean;
}) {
  // Escape closes and focus returns to the word that opened it, which this
  // never did: a keyboard reader could reach the panel and had no way out of it
  // except the close button, and focus was left stranded in the document.
  const { panel: word, panelId, open: setWord, close, isOpen } = useDisclosurePanel<string>();

  const tokens = tokenizeLookupableText(text);

  return (
    <>
      <p dir={dir} className={className}>
        {tokens.map((token, i) =>
          // Whitespace and non-word punctuation (e.g. CJK punctuation, Devanagari
          // dandas/numerals) stay plain so the text wraps naturally and every button
          // resolves to a real dictionary headword.
          !token.clickable ? (
            <span key={i}>{token.text}</span>
          ) : (
            <button
              key={i}
              type="button"
              onClick={(e) => (isOpen(token.text) ? close() : setWord(token.text, e.currentTarget))}
              aria-expanded={isOpen(token.text)}
              aria-controls={isOpen(token.text) ? panelId : undefined}
              className={cn(
                'rounded px-0.5 text-left hover:bg-ink-100 focus:bg-ink-100 dark:hover:bg-ink-800 dark:focus:bg-ink-800',
                subtle
                  ? 'hover:underline hover:decoration-dotted hover:underline-offset-4'
                  : 'underline decoration-dotted underline-offset-4'
              )}
              title={`Look up ${token.text}`}
            >
              {token.text}
            </button>
          )
        )}
      </p>

      {word ? <LexiconPanel id={panelId} word={word} onClose={close} /> : null}
    </>
  );
}

function LexiconPanel({ id, word, onClose }: { id: string; word: string; onClose: () => void }) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; message?: string; data?: LexiconLookup }>({
    status: 'loading',
  });
  const [concordance, setConcordance] = useState<{
    status: 'idle' | 'loading' | 'ready';
    data?: Awaited<ReturnType<typeof api.concordance>>;
  }>({ status: 'idle' });
  const [showSamples, setShowSamples] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    setConcordance({ status: 'loading' });
    setShowSamples(false);

    api
      .lexicon(word)
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch((caught) => {
        if (!cancelled) {
          setState({ status: 'error', message: caught instanceof ApiError ? caught.message : 'Lookup failed.' });
        }
      });

    api
      .concordance(word, 5)
      .then((data) => {
        if (!cancelled) setConcordance({ status: 'ready', data });
      })
      .catch(() => {
        if (!cancelled) setConcordance({ status: 'idle' });
      });

    return () => {
      cancelled = true;
    };
  }, [word]);

  const lang = state.data?.language ?? 'hebrew';
  const isRtlWord = lang === 'hebrew' || lang === 'aramaic' || lang === 'arabic';
  const wordFont = lang === 'english' ? '' : getScriptFont(lang);

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[1px] md:hidden"
        onClick={onClose}
        aria-hidden
      />
      <aside
        id={id}
        className="animate-sheet-up fixed inset-x-0 bottom-0 z-50 max-h-[75dvh] overflow-y-auto rounded-t-2xl border-t border-ink-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-ink-800 dark:bg-ink-900 md:static md:z-auto md:mt-4 md:max-h-none md:overflow-visible md:rounded-xl md:border md:pb-4 md:shadow-none md:animate-fade-up"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink-300 dark:bg-ink-700 md:hidden" aria-hidden />
        <header className="mb-3 flex items-start gap-2">
        <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">
            <span dir={isRtlWord ? 'rtl' : 'ltr'} className={cn('text-lg', wordFont)}>
              {word}
            </span>
          </h2>
          <p className="text-[11px] text-ink-500">Published dictionary entries, not a generated gloss.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close dictionary" className="grid h-6 w-6 place-items-center rounded hover:bg-ink-100 dark:hover:bg-ink-800">
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      {state.status === 'loading' ? (
        <p className="flex items-center gap-2 py-4 text-sm text-ink-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Looking in the lexicons…
        </p>
      ) : null}

      {state.status === 'error' ? <p className="text-sm text-red-700 dark:text-red-300">{state.message}</p> : null}

      {state.status === 'ready' && state.data ? (
        state.data.entries.length === 0 ? (
          <p className="text-sm text-ink-500">
            No dictionary in this library carries that word. It may be a particle, an inflected form, or a proper name.
          </p>
        ) : (
          <>
            <ul className="space-y-3">
              {state.data.entries.map((entry, i) => (
                <li key={`${entry.lexicon}-${entry.headword}-${i}`} className="border-t border-ink-200 pt-3 first:border-0 first:pt-0 dark:border-ink-800">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[11px] text-ink-700 dark:bg-ink-800 dark:text-ink-300">
                      {entry.lexicon}
                    </span>
                    <span
                      dir={entry.language === 'hebrew' || entry.language === 'aramaic' || entry.language === 'arabic' ? 'rtl' : 'ltr'}
                      className={cn('text-sm', entry.language !== 'english' && getScriptFont(entry.language))}
                    >
                      {entry.headword}
                    </span>
                    {entry.transliteration ? <span className="text-xs italic text-ink-500">{entry.transliteration}</span> : null}
                    {entry.morphology ? <span className="font-mono text-[11px] text-ink-500">{entry.morphology}</span> : null}
                    {entry.strongNumber ? (
                      <span className="rounded bg-ilm-100 px-1.5 py-0.5 font-mono text-[11px] text-ilm-800 dark:bg-ilm-800 dark:text-ilm-100">
                        Strong&rsquo;s {entry.strongNumber}
                      </span>
                    ) : null}
                  </div>

                  <ul className="space-y-1">
                    {entry.senses.map((sense, j) => (
                      <li key={j} className="text-sm text-ink-700 dark:text-ink-300">
                        {sense.definition}
                      </li>
                    ))}
                  </ul>

                  {entry.source ? <p className="mt-1 text-[11px] text-ink-500">Source: {entry.source}</p> : null}
                </li>
              ))}
            </ul>
            {state.data.cognates && state.data.cognates.length > 0 ? (
              <div className="mt-3 rounded-lg border border-ink-200 bg-ink-50/60 p-3 dark:border-ink-800 dark:bg-ink-950/50">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-500">
                  <Languages className="h-3.5 w-3.5" aria-hidden />
                  Semitic cognate roots
                </div>
                <ul className="space-y-1.5 text-xs">
                  {state.data.cognates.map((c) => (
                    <li key={`${c.arabicRoot}-${c.hebrewRoot}`} className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/?q=${encodeURIComponent(c.arabicForm)}`}
                        className="rounded bg-white px-1.5 py-0.5 font-[family-name:var(--font-arabic)] text-sm hover:underline dark:bg-ink-900"
                        dir="rtl"
                      >
                        {c.arabicRoot} ({c.arabicForm})
                      </Link>
                      <span className="text-ink-400">↔</span>
                      <Link
                        href={`/?q=${encodeURIComponent(c.hebrewForm)}`}
                        className="rounded bg-white px-1.5 py-0.5 font-[family-name:var(--font-hebrew)] text-sm hover:underline dark:bg-ink-900"
                        dir="rtl"
                      >
                        {c.hebrewRoot} ({c.hebrewForm})
                      </Link>
                      <span className="text-ink-500">— {c.gloss}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className={cn('mt-3 text-[11px] text-ink-500', state.data.cached && 'opacity-70')}>
              {state.data.cached ? 'From cache.' : 'Fetched from published lexicon.'} Different dictionaries disagree; that is the
              point of showing more than one.
            </p>
          </>
        )
      ) : null}

      {concordance.status === 'ready' && concordance.data && concordance.data.totalOccurrences > 0 ? (
        <div className="mt-3 rounded-lg border border-ink-200 bg-ink-50/50 p-3 dark:border-ink-800 dark:bg-ink-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-500">
              <Search className="h-3.5 w-3.5" aria-hidden />
              Usage across the texts ({concordance.data.totalOccurrences.toLocaleString()} occurrences)
            </span>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowSamples((v) => !v)}
                className="font-medium text-accent hover:underline"
              >
                {showSamples ? 'Hide sample verses' : `See ${concordance.data.samples.length} in context`}
              </button>
              <Link
                href={`/?q=${encodeURIComponent(concordance.data.word)}`}
                className="text-ink-500 hover:text-accent hover:underline"
              >
                Search all →
              </Link>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {concordance.data.countsByCorpus.map((c) => (
              <Link
                key={c.textId}
                href={`/?q=${encodeURIComponent(concordance.data!.word)}&texts=${encodeURIComponent(c.textId)}`}
                className={cn(getTextChipClass(c.textId as TextId), 'hover:opacity-85')}
              >
                {getTextLabel(c.textId as TextId, true)} · {c.count}
              </Link>
            ))}
          </div>

          {showSamples ? (
            <ul className="mt-2.5 space-y-2 border-t border-ink-200 pt-2.5 dark:border-ink-800">
              {concordance.data.samples.map((s) => (
                <li key={s.passageKey} className="text-xs leading-relaxed">
                  <Link
                    href={`/passage/${s.passageKey.split(':').map(encodeURIComponent).join('/')}`}
                    className="font-medium text-accent hover:underline"
                  >
                    {getTextLabel(s.textId, true)} · {s.reference}
                  </Link>
                  <p className="mt-0.5 text-ink-700 dark:text-ink-300">
                    {s.translation.length > 200 ? `${s.translation.slice(0, 200)}…` : s.translation}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      </aside>
    </>
  );
}
