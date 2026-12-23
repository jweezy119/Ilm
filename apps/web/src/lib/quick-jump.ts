import { parseCitation, CORPUS_TEXT_COUNT, CORPUS_TRADITION_COUNT } from '@ilm/shared/constants';
import type { SavantScopeId } from '@ilm/shared';
import { CURATED_WORLD_JOURNEYS } from './curated-journeys';

export interface QuickJumpItem {
  id: string;
  kind: 'passage' | 'figure' | 'ask' | 'search' | 'page' | 'journey' | 'command' | 'recent';
  title: string;
  subtitle: string;
  href: string;
}

export type QuickJumpSectionId =
  | 'command'
  | 'citation'
  | 'recent'
  | 'actions'
  | 'figures'
  | 'pages'
  | 'journeys';

export interface QuickJumpSection {
  id: QuickJumpSectionId;
  items: QuickJumpItem[];
}

export const SECTION_CAP_DEFAULT = 5;

const SAVANT_SCOPE_LIST: ReadonlyArray<{ id: SavantScopeId; label: string; tokens: string }> = [
  { id: 'eastern-enoch', label: '4 Canons (Eastern + 1 Enoch)', tokens: '~85K tokens' },
  { id: 'gospels', label: 'All 4 Gospels', tokens: '~115K tokens' },
  { id: 'quran', label: 'Entire Quran (114 Surahs)', tokens: '~190K tokens' },
  { id: 'torah', label: 'Entire Torah (5 Books)', tokens: '~210K tokens' },
  { id: 'nt', label: 'Entire New Testament', tokens: '~240K tokens' },
  { id: 'all-compact', label: '6 Complete Canons Combined', tokens: '~390K tokens' },
];

const TRACKED_FIGURES: ReadonlyArray<{ slug: string; name: string; aliases: string[] }> = [
  { slug: 'abraham', name: 'Abraham', aliases: ['ibrahim', 'avraham', 'إبراهيم', 'אברהם'] },
  { slug: 'moses', name: 'Moses', aliases: ['musa', 'moshe', 'موسى', 'משה'] },
  { slug: 'jesus', name: 'Jesus', aliases: ['isa', 'yeshua', 'christ', 'عيسى', 'ישו'] },
  { slug: 'mary', name: 'Mary', aliases: ['maryam', 'miriam', 'مريم', 'מרים'] },
  { slug: 'noah', name: 'Noah', aliases: ['nuh', 'noach', 'نوح', 'נח'] },
  { slug: 'adam', name: 'Adam', aliases: ['آدم', 'אדם'] },
  { slug: 'david', name: 'David', aliases: ['dawud', 'داود', 'דוד'] },
  { slug: 'joseph', name: 'Joseph', aliases: ['yusuf', 'yosef', 'يوسف', 'יוסף'] },
  { slug: 'solomon', name: 'Solomon', aliases: ['sulayman', 'shlomo', 'سليمان', 'שלמה'] },
  { slug: 'gabriel', name: 'Gabriel', aliases: ['jibril', 'gavriel', 'جبريل', 'גבריאל'] },
  { slug: 'enoch', name: 'Enoch', aliases: ['idris', 'chanoch', 'إدريس', 'חנוך'] },
];

const STATIC_PAGES: ReadonlyArray<QuickJumpItem> = [
  { id: 'page-savant', kind: 'page', title: 'Whole-Canon Deep Read (/savant)', subtitle: 'Zero-RAG whole-canon research powered by SubQ Savant', href: '/savant' },
  { id: 'page-verify', kind: 'page', title: 'Citation Auditor (/verify)', subtitle: `Verify every scripture citation & quote across ${CORPUS_TEXT_COUNT} texts in ${CORPUS_TRADITION_COUNT} traditions`, href: '/verify' },
  { id: 'page-weigh', kind: 'page', title: 'Weigh a Claim (/weigh)', subtitle: 'Score supporting & counter passages per tradition', href: '/weigh' },
  { id: 'page-ask', kind: 'page', title: 'Cross-Examine (/ask)', subtitle: `Ask one question across all ${CORPUS_TEXT_COUNT} texts in ${CORPUS_TRADITION_COUNT} traditions`, href: '/ask' },
  { id: 'page-read', kind: 'page', title: 'Read Scripture (/read)', subtitle: 'Browse chapters across all eleven corpora', href: '/read' },
  { id: 'page-journeys', kind: 'page', title: 'Study Journeys (/journeys)', subtitle: 'Guided world-tradition paths & your own notes', href: '/journeys' },
  { id: 'page-figures', kind: 'page', title: 'Shared Figures (/figures)', subtitle: '11 figures across Arabic, Hebrew & Greek', href: '/figures' },
  { id: 'page-library', kind: 'page', title: 'Saved Library (/library)', subtitle: 'Your saved verses & collections', href: '/library' },
];

const ARABIC_SURAH_QUICK: Record<string, number> = {
  فاتحه: 1, بقره: 2, 'ال عمران': 3, نساء: 4, مائده: 5, انعام: 6,
  يوسف: 12, ابراهيم: 14, كهف: 18, مريم: 19, نور: 24, يس: 36,
  رحمن: 55, ملك: 67, اخلاص: 112, فلق: 113, ناس: 114,
};

const HEBREW_BOOK_QUICK: Record<string, string> = {
  בראשית: 'Genesis',
  שמות: 'Exodus',
  ויקרא: 'Leviticus',
  במדבר: 'Numbers',
  דברים: 'Deuteronomy',
  תהילים: 'Psalms',
  תהלים: 'Psalms',
  משלי: 'Proverbs',
  ישעיהו: 'Isaiah',
  ישעיה: 'Isaiah',
  קהלת: 'Ecclesiastes',
};

function normalizeDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

function foldArabic(input: string): string {
  return input
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export { getShortcutLabel } from './shortcut';

export interface ResolvedQuickCitation {
  passageKey: string | null;
  href: string;
  label: string;
  subtitle: string;
}

/**
 * Resolve full, abbreviated, partial-chapter, and Arabic/Hebrew references:
 *   - "En 10:134", "1 En 1:1", "Enoch 10"
 *   - "Dhammapada 10", "Dhammapada 10:134", "Dhp 10:134"
 *   - "Tao 56", "Tao Te Ching 56", "Daodejing 1"
 *   - "Gita 2:47", "BG 2:47", "Gita 2"
 *   - "سورة البقرة ٢:٢٥٥", "البقرة 2:255", "בראשית 1:1", "תהילים 23:1"
 *   - plus all Quran, Torah, OT, NT, and Talmud citations via `@ilm/shared`.
 */
export function resolveQuickCitation(input: string): ResolvedQuickCitation | null {
  const trimmed = normalizeDigits(input.trim());
  if (!trimmed) return null;

  // 1 Enoch ("En 10:134", "1 En 1:1", "Enoch 1:1", "En 10")
  const enochVerse = /^(?:1\s+|first\s+)?(?:enoch|en\.?)\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (enochVerse) {
    const ch = Number(enochVerse[1]);
    const vs = Number(enochVerse[2]);
    const key = `enoch:enoch:${ch}:${vs}`;
    return {
      passageKey: key,
      href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
      label: `1 Enoch ${ch}:${vs}`,
      subtitle: key,
    };
  }
  const enochChapter = /^(?:1\s+|first\s+)?(?:enoch|en\.?)\s+(\d+)$/i.exec(trimmed);
  if (enochChapter) {
    const ch = Number(enochChapter[1]);
    return {
      passageKey: null,
      href: `/read?text=enoch&book=enoch&chapter=${ch}`,
      label: `1 Enoch Chapter ${ch}`,
      subtitle: `Read 1 Enoch ${ch}`,
    };
  }

  // Bhagavad Gita ("Gita 2:47", "BG 2:47", "Bhagavad Gita 2:47", "Gita 2")
  const gitaVerse = /^(?:(?:bhagavad[\s-]+)?gita|bg\.?)\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (gitaVerse) {
    const ch = Number(gitaVerse[1]);
    const vs = Number(gitaVerse[2]);
    const key = `gita:bhagavad-gita:${ch}:${vs}`;
    return {
      passageKey: key,
      href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
      label: `Bhagavad Gita ${ch}:${vs}`,
      subtitle: key,
    };
  }
  const gitaChapter = /^(?:(?:bhagavad[\s-]+)?gita|bg\.?)\s+(\d+)$/i.exec(trimmed);
  if (gitaChapter) {
    const ch = Number(gitaChapter[1]);
    return {
      passageKey: null,
      href: `/read?text=gita&book=bhagavad-gita&chapter=${ch}`,
      label: `Bhagavad Gita Chapter ${ch}`,
      subtitle: `Read Bhagavad Gita ${ch}`,
    };
  }

  // Dhammapada ("Dhammapada 10:134", "Dhp 10:134", "Dhammapada 10")
  const dhpVerse = /^(?:dhammapada|dhp\.?)\s+(\d+)[:.\s]+(\d+)$/i.exec(trimmed);
  if (dhpVerse) {
    const ch = Number(dhpVerse[1]);
    const vs = Number(dhpVerse[2]);
    const key = `dhammapada:dhammapada:${ch}:${vs}`;
    return {
      passageKey: key,
      href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
      label: `Dhammapada ${ch}:${vs}`,
      subtitle: key,
    };
  }
  const dhpChapter = /^(?:dhammapada|dhp\.?)\s+(\d+)$/i.exec(trimmed);
  if (dhpChapter) {
    const ch = Number(dhpChapter[1]);
    return {
      passageKey: null,
      href: `/read?text=dhammapada&book=dhammapada&chapter=${ch}`,
      label: `Dhammapada Chapter ${ch}`,
      subtitle: `Read Dhammapada ${ch}`,
    };
  }

  // Tao Te Ching ("Tao 56", "Tao Te Ching 56", "Daodejing 1")
  const taoMatch = /^(?:tao(?:\s+te\s+ching)?|daodejing)\s+(?:ch(?:apter)?\.?\s*)?(\d+)(?:[:.](\d+))?$/i.exec(trimmed);
  if (taoMatch) {
    const ch = Number(taoMatch[1]);
    const vs = taoMatch[2] ? Number(taoMatch[2]) : 1;
    const key = `tao:tao-te-ching:${ch}:${vs}`;
    return {
      passageKey: key,
      href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
      label: `Tao Te Ching Chapter ${ch}`,
      subtitle: key,
    };
  }

  // Arabic Quran ("سورة البقرة 2:255", "القرآن 2:255", "البقرة 2:255")
  const arPrefix = /^(?:سورة|سوره|القرآن|القران|قرآن|قران)(?:\s+[\u0600-\u06ff]{2,20}){0,2}\s+(\d{1,3})\s*:\s*(\d{1,3})$/.exec(
    trimmed
  );
  if (arPrefix) {
    const surah = Number(arPrefix[1]);
    const ayah = Number(arPrefix[2]);
    if (surah >= 1 && surah <= 114 && ayah >= 1) {
      const key = `quran:${surah}:1:${ayah}`;
      return {
        passageKey: key,
        href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
        label: `Quran ${surah}:${ayah}`,
        subtitle: key,
      };
    }
  }
  const arNamed = /^([\u0600-\u06ff\s]{2,24})\s+(\d{1,3})\s*:\s*(\d{1,3})$/.exec(trimmed);
  if (arNamed) {
    const folded = foldArabic(arNamed[1]);
    const stripped = folded.startsWith('ال') ? folded.slice(2) : folded;
    const surahNum = ARABIC_SURAH_QUICK[folded] ?? ARABIC_SURAH_QUICK[stripped];
    if (surahNum && surahNum === Number(arNamed[2])) {
      const ayah = Number(arNamed[3]);
      const key = `quran:${surahNum}:1:${ayah}`;
      return {
        passageKey: key,
        href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
        label: `Quran ${surahNum}:${ayah}`,
        subtitle: key,
      };
    }
  }

  // Hebrew Torah/Tanakh ("בראשית 1:1", "בבראשית 1:1", "תהילים 23:1")
  const heMatch = /^([\u0590-\u05ff]{2,15})\s+(\d{1,3})\s*:\s*(\d{1,3})$/.exec(trimmed);
  if (heMatch) {
    const raw = heMatch[1].replace(/[\u0591-\u05c7]/g, '');
    const stripped = raw.replace(/^(?:וב|וכ|ול|ומ|ו|ב|כ|ל|מ)/, '');
    const engBook = HEBREW_BOOK_QUICK[raw] ?? HEBREW_BOOK_QUICK[stripped];
    if (engBook) {
      const parsedHe = parseCitation(`${engBook} ${heMatch[2]}:${heMatch[3]}`);
      const preferredHe = parsedHe.find((m) => m.textId === 'torah' && m.passageKey) ?? parsedHe[0];
      if (preferredHe?.passageKey) {
        const key = preferredHe.passageKey;
        return {
          passageKey: key,
          href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
          label: `${engBook} ${heMatch[2]}:${heMatch[3]}`,
          subtitle: key,
        };
      }
    }
  }

  const parsed = parseCitation(trimmed);
  if (parsed.length > 0 && parsed[0].passageKey) {
    const key = parsed[0].passageKey;
    return {
      passageKey: key,
      href: `/passage/${key.split(':').map(encodeURIComponent).join('/')}`,
      label: trimmed,
      subtitle: key,
    };
  }

  return null;
}

/**
 * Parse command palette commands prefixed with `>`:
 *   - `> deep-read eastern-enoch "silence"`
 *   - `> deep-read quran wealth`
 *   - `> verify`
 *   - `> weigh forgiveness of enemies`
 *   - `> ask mercy`
 */
export function resolveQuickCommand(input: string): QuickJumpItem[] {
  const trimmed = input.trim();
  if (!trimmed.startsWith('>')) return [];
  const body = trimmed.slice(1).trim();

  // `> deep-read [scope] [query]`
  const drMatch = /^deep-?read(?:\s+([a-z-]+))?(?:\s+(.+))?$/i.exec(body);
  if (drMatch) {
    const rawScope = drMatch[1]?.toLowerCase() ?? '';
    const rawQuery = (drMatch[2] ?? '').trim().replace(/^["“”'«״]+|["“”'»״]+$/g, '');
    const matchingScopes = rawScope
      ? SAVANT_SCOPE_LIST.filter((s) => s.id.startsWith(rawScope) || s.id === rawScope)
      : SAVANT_SCOPE_LIST;
    const scopesToShow = matchingScopes.length > 0 ? matchingScopes : SAVANT_SCOPE_LIST;

    return scopesToShow.map((s) => ({
      id: `cmd-deep-read-${s.id}`,
      kind: 'command',
      title: rawQuery ? `Deep Read ${s.id}: “${rawQuery}”` : `Deep Read ${s.label}`,
      subtitle: `${s.label} (${s.tokens})`,
      href: rawQuery
        ? `/savant?scope=${encodeURIComponent(s.id)}&q=${encodeURIComponent(rawQuery)}`
        : `/savant?scope=${encodeURIComponent(s.id)}`,
    }));
  }

  // `> verify`
  if (/^verify\b/i.test(body)) {
    return [
      {
        id: 'cmd-verify',
        kind: 'command',
        title: 'Open Citation Auditor (/verify)',
        subtitle: `Deterministically verify citations & quotes across ${CORPUS_TEXT_COUNT} texts in ${CORPUS_TRADITION_COUNT} traditions`,
        href: '/verify',
      },
    ];
  }

  // `> weigh [claim]`
  const weighMatch = /^weigh(?:\s+(.+))?$/i.exec(body);
  if (weighMatch) {
    const claim = (weighMatch[1] ?? '').trim().replace(/^["“”']+|["“”']+$/g, '');
    return [
      {
        id: 'cmd-weigh',
        kind: 'command',
        title: claim ? `Weigh: “${claim}”` : 'Open Statement Weighing (/weigh)',
        subtitle: 'Score supporting & counter passages per tradition',
        href: claim ? `/weigh?input=${encodeURIComponent(claim)}` : '/weigh',
      },
    ];
  }

  // `> ask [query]`
  const askMatch = /^ask(?:\s+(.+))?$/i.exec(body);
  if (askMatch) {
    const q = (askMatch[1] ?? '').trim().replace(/^["“”']+|["“”']+$/g, '');
    return [
      {
        id: 'cmd-ask',
        kind: 'command',
        title: q ? `Cross-Examine: “${q}”` : 'Open Cross-Examine (/ask)',
        subtitle: `Compare all ${CORPUS_TEXT_COUNT} texts across ${CORPUS_TRADITION_COUNT} traditions side by side with silence verdicts`,
        href: q ? `/ask?q=${encodeURIComponent(q)}` : '/ask',
      },
    ];
  }

  // Default command suggestions when user types `>` or partial command
  const allCommands: QuickJumpItem[] = [
    {
      id: 'cmd-hint-deep-read',
      kind: 'command',
      title: '> deep-read eastern-enoch "silence"',
      subtitle: 'Run a Zero-RAG Whole-Canon Deep Read via SubQ Savant',
      href: '/savant?scope=eastern-enoch&q=Find%20every%20indirect%20metaphor%20or%20teaching%20praising%20silence%20and%20restraint%20without%20using%20the%20word%20silence',
    },
    {
      id: 'cmd-hint-verify',
      kind: 'command',
      title: '> verify',
      subtitle: 'Audit every scripture citation and quote in a draft',
      href: '/verify',
    },
    {
      id: 'cmd-hint-weigh',
      kind: 'command',
      title: '> weigh',
      subtitle: `Weigh a claim across all ${CORPUS_TEXT_COUNT} texts in ${CORPUS_TRADITION_COUNT} traditions`,
      href: '/weigh',
    },
    {
      id: 'cmd-hint-ask',
      kind: 'command',
      title: '> ask',
      subtitle: `Cross-examine all ${CORPUS_TEXT_COUNT} texts across ${CORPUS_TRADITION_COUNT} traditions on a question`,
      href: '/ask',
    },
  ];

  const lowerBody = body.toLowerCase();
  if (!lowerBody) return allCommands;
  return allCommands.filter((c) => c.title.toLowerCase().includes(lowerBody) || c.subtitle.toLowerCase().includes(lowerBody));
}

export function buildQuickJumpSections(
  rawQuery: string,
  recentSearches: readonly string[] = []
): QuickJumpSection[] {
  const q = rawQuery.trim();
  const sections: QuickJumpSection[] = [];

  if (!q) {
    if (recentSearches.length > 0) {
      sections.push({
        id: 'recent',
        items: recentSearches.map((term, idx) => ({
          id: `recent-${idx}-${term}`,
          kind: 'recent',
          title: term,
          subtitle: 'Recent search',
          href: `/?q=${encodeURIComponent(term)}`,
        })),
      });
    }
    sections.push({ id: 'pages', items: [...STATIC_PAGES] });
    sections.push({
      id: 'journeys',
      items: CURATED_WORLD_JOURNEYS.map((j) => ({
        id: `journey-${j.slug}`,
        kind: 'journey',
        title: j.title,
        subtitle: j.blurb,
        href: '/journeys',
      })),
    });
    return sections;
  }

  // Command mode (`> ...`)
  if (q.startsWith('>')) {
    const cmds = resolveQuickCommand(q);
    if (cmds.length > 0) {
      sections.push({ id: 'command', items: cmds });
    }
    return sections;
  }

  const lower = q.toLowerCase();

  // 1. Direct verse / chapter citation jump
  const cited = resolveQuickCitation(q);
  if (cited) {
    sections.push({
      id: 'citation',
      items: [
        {
          id: `passage-${cited.passageKey ?? cited.href}`,
          kind: 'passage',
          title: `Jump to ${cited.label}`,
          subtitle: cited.subtitle,
          href: cited.href,
        },
      ],
    });
  }

  // 2. Primary actions (Cross-Examine, Search, Whole-Canon Deep Read)
  if (q.length >= 2) {
    sections.push({
      id: 'actions',
      items: [
        {
          id: 'action-ask',
          kind: 'ask',
          title: `Cross-examine “${q}”`,
          subtitle: `Compare all ${CORPUS_TEXT_COUNT} texts across ${CORPUS_TRADITION_COUNT} traditions side by side with silence verdicts`,
          href: `/ask?q=${encodeURIComponent(q)}`,
        },
        {
          id: 'action-search',
          kind: 'search',
          title: `Search “${q}”`,
          subtitle: 'Full-text + concept-bridged search across all eleven corpora',
          href: `/?q=${encodeURIComponent(q)}`,
        },
        {
          id: 'action-savant',
          kind: 'command',
          title: `Deep Read “${q}”`,
          subtitle: 'Zero-RAG whole-canon scan powered by SubQ Savant',
          href: `/savant?scope=eastern-enoch&q=${encodeURIComponent(q)}`,
        },
      ],
    });
  }

  // 3. Matching recent searches
  const matchingRecent = recentSearches.filter((term) => term.toLowerCase().includes(lower));
  if (matchingRecent.length > 0) {
    sections.push({
      id: 'recent',
      items: matchingRecent.map((term, idx) => ({
        id: `recent-match-${idx}-${term}`,
        kind: 'recent',
        title: term,
        subtitle: 'Recent search',
        href: `/?q=${encodeURIComponent(term)}`,
      })),
    });
  }

  // 4. Matching shared figures (including Arabic & Hebrew aliases)
  const matchingFigures = TRACKED_FIGURES.filter(
    (f) => f.name.toLowerCase().includes(lower) || f.aliases.some((a) => a.toLowerCase().includes(lower))
  );
  if (matchingFigures.length > 0) {
    sections.push({
      id: 'figures',
      items: matchingFigures.map((f) => ({
        id: `figure-${f.slug}`,
        kind: 'figure',
        title: f.name,
        subtitle: 'Shared figure across Arabic, Hebrew & Greek',
        href: `/figure/${f.slug}`,
      })),
    });
  }

  // 5. Matching static pages
  const matchingPages = STATIC_PAGES.filter(
    (p) => p.title.toLowerCase().includes(lower) || p.subtitle.toLowerCase().includes(lower)
  );
  if (matchingPages.length > 0) {
    sections.push({ id: 'pages', items: matchingPages });
  }

  // 6. Matching curated journeys
  const matchingJourneys = CURATED_WORLD_JOURNEYS.filter(
    (j) => j.title.toLowerCase().includes(lower) || j.blurb.toLowerCase().includes(lower)
  );
  if (matchingJourneys.length > 0) {
    sections.push({
      id: 'journeys',
      items: matchingJourneys.map((j) => ({
        id: `journey-${j.slug}`,
        kind: 'journey',
        title: j.title,
        subtitle: j.blurb,
        href: '/journeys',
      })),
    });
  }

  return sections;
}

export function buildQuickJumpItems(
  rawQuery: string,
  recentSearches: readonly string[] = []
): QuickJumpItem[] {
  return buildQuickJumpSections(rawQuery, recentSearches).flatMap((s) => s.items);
}
