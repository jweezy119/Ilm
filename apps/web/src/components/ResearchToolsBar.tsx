'use client';

import { useState } from 'react';
import { Columns2, ExternalLink } from 'lucide-react';
import type { Passage } from '@ilm/shared';
import { PassageContextDrawer } from '@/components/PassageContextDrawer';

interface ArchiveLink {
  label: string;
  href: string;
}

export function buildPrimaryArchiveLinks(passage: Passage): ArchiveLink[] {
  const { textId, book, chapter, verse } = passage;
  if (textId === 'quran') {
    return [
      { label: 'Quran.com', href: `https://quran.com/${encodeURIComponent(book)}/${verse}` },
      {
        label: 'Corpus.Quran.com (Morphology)',
        href: `https://corpus.quran.com/wordbyword.jsp?chapter=${encodeURIComponent(book)}&verse=${verse}`,
      },
    ];
  }
  if (textId === 'torah' || textId === 'talmud') {
    const sefariaRef = `${book}.${chapter}.${verse}`;
    return [{ label: 'Sefaria Primary Archive', href: `https://www.sefaria.org/${encodeURIComponent(sefariaRef)}` }];
  }
  if (textId === 'ot' || textId === 'nt') {
    const slug = book.toLowerCase().replace(/\s+/g, '_');
    const links: ArchiveLink[] = [
      { label: 'BibleHub Interlinear', href: `https://biblehub.com/interlinear/${slug}/${chapter}-${verse}.htm` },
    ];
    if (textId === 'ot') {
      links.push({
        label: 'Sefaria (Hebrew)',
        href: `https://www.sefaria.org/${encodeURIComponent(`${book}.${chapter}.${verse}`)}`,
      });
    }
    return links;
  }
  return [];
}

/**
 * Independent reader research tools placed directly below a passage:
 *   1. Inline ±3 surrounding verses (`PassageContextDrawer`)
 *   2. Side-by-side translation comparison (revealing where translators diverge)
 *   3. Outbound links to primary morphological & manuscript archives
 */
export function ResearchToolsBar({ passage }: { passage: Passage }) {
  const [showTranslations, setShowTranslations] = useState(false);
  const allTranslations = [
    { name: passage.primaryTranslationName || 'Primary translation', text: passage.translation },
    ...(passage.alternativeTranslations ?? []).map((t) => ({ name: t.translator, text: t.text })),
  ];
  const hasMultipleTranslations = allTranslations.length > 1;
  const archiveLinks = buildPrimaryArchiveLinks(passage);

  return (
    <section className="mt-4 space-y-3" aria-label="Independent research tools">
      <div className="flex flex-wrap items-center gap-2">
        {hasMultipleTranslations ? (
          <button
            type="button"
            onClick={() => setShowTranslations((v) => !v)}
            aria-expanded={showTranslations}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel/60 px-3 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:border-accent hover:text-accent"
          >
            <Columns2 className="h-3.5 w-3.5" aria-hidden />
            <span>
              {showTranslations
                ? 'Hide translation comparison'
                : `Compare ${allTranslations.length} translations side-by-side`}
            </span>
          </button>
        ) : null}

        {archiveLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-fg-muted transition-colors hover:border-accent hover:text-accent"
          >
            <span>{link.label}</span>
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        ))}
      </div>

      {showTranslations && hasMultipleTranslations ? (
        <div className="grid gap-3 rounded-xl border border-line bg-panel/40 p-3.5 md:grid-cols-2">
          {allTranslations.map((tr, idx) => (
            <div key={`${tr.name}-${idx}`} className="rounded-lg border border-line/70 bg-bg p-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                {tr.name}
              </p>
              <p className="text-sm leading-relaxed text-fg">{tr.text}</p>
            </div>
          ))}
        </div>
      ) : null}

      <PassageContextDrawer passageKey={passage.passageKey} windowSize={3} />
    </section>
  );
}
