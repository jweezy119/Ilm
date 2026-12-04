import { parseCitation } from '@ilm/shared';
import { CURATED_WORLD_JOURNEYS } from './curated-journeys';

export interface QuickJumpItem {
  id: string;
  kind: 'passage' | 'figure' | 'ask' | 'search' | 'page' | 'journey';
  title: string;
  subtitle: string;
  href: string;
}

const TRACKED_FIGURES: ReadonlyArray<{ slug: string; name: string; aliases: string[] }> = [
  { slug: 'abraham', name: 'Abraham', aliases: ['ibrahim', 'avraham'] },
  { slug: 'moses', name: 'Moses', aliases: ['musa', 'moshe'] },
  { slug: 'jesus', name: 'Jesus', aliases: ['isa', 'yeshua', 'christ'] },
  { slug: 'mary', name: 'Mary', aliases: ['maryam', 'miriam'] },
  { slug: 'noah', name: 'Noah', aliases: ['nuh', 'noach'] },
  { slug: 'adam', name: 'Adam', aliases: [] },
  { slug: 'david', name: 'David', aliases: ['dawud'] },
  { slug: 'joseph', name: 'Joseph', aliases: ['yusuf', 'yosef'] },
  { slug: 'solomon', name: 'Solomon', aliases: ['sulayman', 'shlomo'] },
  { slug: 'gabriel', name: 'Gabriel', aliases: ['jibril', 'gavriel'] },
  { slug: 'enoch', name: 'Enoch', aliases: ['idris', 'chanoch'] },
];

const STATIC_PAGES: ReadonlyArray<QuickJumpItem> = [
  { id: 'page-ask', kind: 'page', title: 'Cross-Examine (/ask)', subtitle: 'Ask one question across all 9 sacred traditions', href: '/ask' },
  { id: 'page-read', kind: 'page', title: 'Read Scripture (/read)', subtitle: 'Browse chapters across all 9 corpora', href: '/read' },
  { id: 'page-journeys', kind: 'page', title: 'Study Journeys (/journeys)', subtitle: 'Guided world-tradition paths & your own notes', href: '/journeys' },
  { id: 'page-figures', kind: 'page', title: 'Shared Figures (/figures)', subtitle: '11 figures across Arabic, Hebrew & Greek', href: '/figures' },
  { id: 'page-library', kind: 'page', title: 'Saved Library (/library)', subtitle: 'Your saved verses & collections', href: '/library' },
];

/**
 * Resolve shorthand references for Wave 1 World Traditions (Gita, Dhammapada, Tao)
 * in addition to `@ilm/shared`'s `parseCitation` (Quran, Torah, OT, NT, Talmud).
 */
export function resolveQuickCitation(input: string): { passageKey: string; label: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const gitaMatch = /^(?:bhagavad\s+)?gita\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (gitaMatch) {
    return {
      passageKey: `gita:bhagavad-gita:${Number(gitaMatch[1])}:${Number(gitaMatch[2])}`,
      label: `Bhagavad Gita ${Number(gitaMatch[1])}:${Number(gitaMatch[2])}`,
    };
  }

  const dhpMatch = /^(?:dhammapada|dhp)\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (dhpMatch) {
    return {
      passageKey: `dhammapada:dhammapada:${Number(dhpMatch[1])}:${Number(dhpMatch[2])}`,
      label: `Dhammapada ${Number(dhpMatch[1])}:${Number(dhpMatch[2])}`,
    };
  }

  const taoMatch = /^(?:tao(?:\s+te\s+ching)?|daodejing)\s+(\d+)$/i.exec(trimmed);
  if (taoMatch) {
    return {
      passageKey: `tao:tao-te-ching:${Number(taoMatch[1])}:1`,
      label: `Tao Te Ching Chapter ${Number(taoMatch[1])}`,
    };
  }

  const parsed = parseCitation(trimmed);
  if (parsed.length > 0 && parsed[0].passageKey) {
    return {
      passageKey: parsed[0].passageKey,
      label: trimmed,
    };
  }

  return null;
}

export function buildQuickJumpItems(rawQuery: string): QuickJumpItem[] {
  const q = rawQuery.trim();
  if (!q) {
    return [
      ...STATIC_PAGES,
      ...CURATED_WORLD_JOURNEYS.slice(0, 3).map((j) => ({
        id: `journey-${j.slug}`,
        kind: 'journey' as const,
        title: j.title,
        subtitle: j.blurb,
        href: '/journeys',
      })),
    ];
  }

  const items: QuickJumpItem[] = [];
  const lower = q.toLowerCase();

  // 1. Direct verse / citation jump
  const cited = resolveQuickCitation(q);
  if (cited) {
    items.push({
      id: `passage-${cited.passageKey}`,
      kind: 'passage',
      title: `Jump to ${cited.label}`,
      subtitle: cited.passageKey,
      href: `/passage/${cited.passageKey.split(':').map(encodeURIComponent).join('/')}`,
    });
  }

  // 2. Always offer Cross-Examine & Unified Search for any 2+ char query
  if (q.length >= 2) {
    items.push({
      id: 'action-ask',
      kind: 'ask',
      title: `Cross-examine “${q}”`,
      subtitle: 'Compare all 9 traditions side-by-side with Silence Test verdicts',
      href: `/ask?q=${encodeURIComponent(q)}`,
    });
    items.push({
      id: 'action-search',
      kind: 'search',
      title: `Search “${q}”`,
      subtitle: 'Full-text + concept-bridged search across all 9 corpora',
      href: `/?q=${encodeURIComponent(q)}`,
    });
  }

  // 3. Matching tracked figures
  for (const fig of TRACKED_FIGURES) {
    if (
      fig.name.toLowerCase().includes(lower) ||
      fig.slug.includes(lower) ||
      fig.aliases.some((a) => a.includes(lower))
    ) {
      items.push({
        id: `figure-${fig.slug}`,
        kind: 'figure',
        title: `${fig.name} across traditions`,
        subtitle: 'Original-script surface forms & primary basis citations',
        href: `/figure/${fig.slug}`,
      });
    }
  }

  // 4. Matching pages
  for (const page of STATIC_PAGES) {
    if (page.title.toLowerCase().includes(lower) || page.subtitle.toLowerCase().includes(lower)) {
      items.push(page);
    }
  }

  return items.slice(0, 8);
}
