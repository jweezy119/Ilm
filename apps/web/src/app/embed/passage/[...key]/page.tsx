import type { Metadata } from 'next';
import { fetchPassageForMeta } from '@/lib/server-api';
import { getTextChipClass, getTextLabel } from '@/lib/utils';
import { getSiteOrigin } from '@/lib/site';
import { EmbedFrame } from '../../EmbedFrame';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ key: string[] }>;
}): Promise<Metadata> {
  const { key } = await params;
  const passageKey = key.map(decodeURIComponent).join(':');
  return { title: `Ilm · ${passageKey}` };
}

/** One passage, verbatim, with its citation. Small enough for a syllabus or a blog post. */
export default async function EmbedPassagePage({ params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params;
  const passageKey = key.map(decodeURIComponent).join(':');
  const passage = await fetchPassageForMeta(passageKey);

  if (!passage) {
    return (
      <EmbedFrame>
        <p className="rounded-xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
          No passage is stored under <span className="font-mono">{passageKey}</span>.
        </p>
      </EmbedFrame>
    );
  }

  const path = passage.passageKey.split(':').map(encodeURIComponent).join('/');

  return (
    <EmbedFrame>
      <header className="flex items-center justify-between gap-2">
        <span className={getTextChipClass(passage.textId)}>{getTextLabel(passage.textId)}</span>
        <a
          href={`${getSiteOrigin()}/en/passage/${path}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] text-fg-faint hover:text-accent"
        >
          Open full page ↗
        </a>
      </header>

      <article className="rounded-xl border border-line bg-panel/40 p-4">
        <h1 className="text-sm font-semibold text-fg">
          {passage.book} {passage.chapter}:{passage.verse}
        </h1>
        {passage.originalText ? (
          <p dir="auto" className="mt-2 text-sm leading-relaxed text-fg-muted">
            {passage.originalText}
          </p>
        ) : null}
        <p className="mt-2 text-base leading-relaxed text-fg">{passage.translation}</p>
      </article>

      <p className="font-mono text-[10px] text-fg-faint">{passage.passageKey}</p>
    </EmbedFrame>
  );
}
