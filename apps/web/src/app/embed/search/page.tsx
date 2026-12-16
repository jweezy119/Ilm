import type { Metadata } from 'next';
import { fetchSearchForMeta } from '@/lib/server-api';
import { getTextChipClass, getTextLabel, percent } from '@/lib/utils';
import { getSiteOrigin } from '@/lib/site';
import { EmbedFrame } from '../EmbedFrame';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const { q } = await searchParams;
  return { title: q ? `Ilm · ${q}` : 'Ilm search widget' };
}

/** A small ranked list for a fixed query: useful for a reading list or a syllabus. */
export default async function EmbedSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; texts?: string }>;
}) {
  const { q, texts: rawTexts } = await searchParams;
  const query = (q ?? '').trim();
  const texts = (rawTexts ?? '').split(',').map((text) => text.trim()).filter(Boolean);

  const result = query ? await fetchSearchForMeta(query, texts) : null;

  return (
    <EmbedFrame>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-sm font-semibold text-fg">
          {query ? <>“{query}”</> : 'Search the texts'}
        </h1>
        {result ? (
          <span className="text-[11px] text-fg-faint">
            {result.total} matches · {result.matchMode === 'exact' ? 'literal' : result.matchMode}
          </span>
        ) : null}
      </header>

      {!query ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          Add a query to the widget URL, for example <span className="font-mono">?q=mercy</span>.
        </p>
      ) : !result ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          Search is unavailable right now.
        </p>
      ) : result.results.length === 0 ? (
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          No passage matched those words. The widget reports literal matches only; try fewer words.
        </p>
      ) : (
        <ol className="space-y-3">
          {result.results.map((hit) => {
            const path = hit.passage.passageKey.split(':').map(encodeURIComponent).join('/');
            return (
              <li key={hit.passage.passageKey} className="rounded-xl border border-line bg-panel/40 p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <a
                    href={`${getSiteOrigin()}/en/passage/${path}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    {hit.passage.book} {hit.passage.chapter}:{hit.passage.verse}
                  </a>
                  <span className="flex items-center gap-1.5">
                    <span className={getTextChipClass(hit.passage.textId)}>{getTextLabel(hit.passage.textId)}</span>
                    <span className="font-mono text-[10px] text-fg-faint">{percent(hit.score)}</span>
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-fg">{hit.passage.translation}</p>
              </li>
            );
          })}
        </ol>
      )}
    </EmbedFrame>
  );
}
