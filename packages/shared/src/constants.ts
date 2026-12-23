/**
 * Zero-dependency browser-safe constants & pure helpers.
 *
 * Kept separate from `index.ts` (which imports `zod`) so frontend bundles can
 * consume `TEXT_METADATA`, `DEFAULT_WEIGHTS`, `MAX_COMPARISON_PASSAGES`, and
 * `diffQuoteTokens` without pulling ~35 KB gzipped of `zod` into every route.
 */

import type { Language, RecommendationWeights, TextId, TraditionFamily } from './index';
export { parseCitation } from './citation';

export const VALID_TEXT_IDS = new Set<TextId>([
  'quran',
  'talmud',
  'torah',
  'ot',
  'nt',
  'bukhari',
  'muslim',
  'enoch',
  'gita',
  'dhammapada',
  'tao',
]);

/** UI/store order; the API and web should both derive their full set from this. */
export const TEXT_IDS: TextId[] = [
  'quran',
  'torah',
  'talmud',
  'ot',
  'nt',
  'enoch',
  'bukhari',
  'muslim',
  'gita',
  'dhammapada',
  'tao',
];

export function isValidTextId(value: string): value is TextId {
  return VALID_TEXT_IDS.has(value as TextId);
}

const PASSAGE_KEY_RE =
  /^(?:quran|talmud|torah|ot|nt|bukhari|muslim|enoch|gita|dhammapada|tao):[^:]+:\d+:\d+$/;

export function isValidPassageKey(value: string): boolean {
  return value.length <= 200 && PASSAGE_KEY_RE.test(value);
}

export const TRADITION_FAMILIES: Record<TraditionFamily, { label: string; texts: readonly TextId[] }> = {
  abrahamic: {
    label: 'Abrahamic',
    texts: ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch', 'bukhari', 'muslim'],
  },
  dharmic_eastern: {
    label: 'Dharmic & Eastern',
    texts: ['gita', 'dhammapada', 'tao'],
  },
};

/** Human-readable tradition grouping for the 11-text corpus. */
export const TEXT_TRADITION_ID: Record<TextId, string> = {
  quran: 'islam',
  bukhari: 'islam',
  muslim: 'islam',
  torah: 'judaism',
  talmud: 'judaism',
  ot: 'judaism',
  enoch: 'judaism',
  nt: 'christianity',
  gita: 'hinduism',
  dhammapada: 'buddhism',
  tao: 'daoism',
};

export const JOURNEY_LIMITS = {
  maxJourneys: 40,
  maxNodes: 200,
  nameLength: 80,
  noteLength: 2000,
} as const;

export const THEME_TAXONOMY = [
  'mercy', 'compassion', 'justice', 'wrath', 'forgiveness', 'love', 'power',
  'knowledge', 'wisdom', 'sovereignty', 'holiness', 'faithfulness',
  'covenant', 'law', 'commandment', 'obedience', 'sin', 'repentance', 'atonement',
  'sacrifice', 'purity', 'righteousness',
  'salvation', 'redemption', 'resurrection', 'judgment', 'heaven', 'hell',
  'afterlife', 'messiah', 'kingdom', 'eternal_life',
  'prayer', 'worship', 'fasting', 'pilgrimage', 'charity', 'almsgiving',
  'ritual', 'ceremony', 'sabbath', 'festival',
  'humility', 'patience', 'gratitude', 'trust', 'honesty', 'kindness', 'generosity',
  'creation', 'adam', 'noah', 'abraham', 'moses', 'david', 'solomon',
  'jesus', 'muhammad', 'prophets', 'angels', 'satan',
  'community', 'family', 'marriage', 'parenthood', 'neighbor', 'stranger',
  'poor', 'orphan', 'widow', 'governance',
  'earth', 'light', 'darkness', 'water', 'fire',
  'wind', 'stars', 'animals', 'plants',
] as const;

export const MAX_COMPARISON_PASSAGES = 8;

export const TEXT_METADATA: Record<
  TextId,
  {
    name: string;
    originalLanguage: Language;
    englishTranslations: string[];
    bookCount: number;
    totalVerses: number;
    direction: 'rtl' | 'ltr';
  }
> = {
  quran: {
    name: 'Quran',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih International', 'Pickthall', 'Yusuf Ali', 'Muhsin Khan', 'Arberry'],
    bookCount: 114,
    totalVerses: 6236,
    direction: 'rtl',
  },
  talmud: {
    name: 'Talmud (Babylonian)',
    originalLanguage: 'aramaic',
    englishTranslations: ['Soncino', 'Steinsaltz', 'Artscroll', 'Koren'],
    bookCount: 63,
    totalVerses: 0,
    direction: 'rtl',
  },
  torah: {
    name: 'Torah (Pentateuch)',
    originalLanguage: 'hebrew',
    englishTranslations: ['JPS 1917', 'JPS 1985', 'Artscroll', 'Fox', 'Alter'],
    bookCount: 5,
    totalVerses: 5845,
    direction: 'rtl',
  },
  ot: {
    name: 'Old Testament',
    originalLanguage: 'hebrew',
    englishTranslations: ['KJV', 'ESV', 'NRSV', 'NIV', 'JPS', 'NKJV'],
    bookCount: 39,
    totalVerses: 23145,
    direction: 'ltr',
  },
  bukhari: {
    name: 'Sahih al-Bukhari',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih al-Bukhari (English)'],
    bookCount: 97,
    totalVerses: 7589,
    direction: 'rtl',
  },
  muslim: {
    name: 'Sahih Muslim',
    originalLanguage: 'arabic',
    englishTranslations: ['Sahih Muslim (English)'],
    bookCount: 46,
    totalVerses: 7563,
    direction: 'rtl',
  },
  nt: {
    name: 'New Testament',
    originalLanguage: 'greek',
    englishTranslations: ['KJV', 'ESV', 'NRSV', 'NIV', 'NKJV', 'NASB'],
    bookCount: 27,
    totalVerses: 7957,
    direction: 'ltr',
  },
  enoch: {
    name: 'Book of Enoch',
    originalLanguage: 'english',
    englishTranslations: ['R.H. Charles'],
    bookCount: 1,
    totalVerses: 1011,
    direction: 'ltr',
  },
  gita: {
    name: 'Bhagavad Gita',
    originalLanguage: 'sanskrit',
    englishTranslations: ['Swami Swarupananda (1909, Public Domain)', 'Edwin Arnold (1885, Public Domain)'],
    bookCount: 1,
    totalVerses: 700,
    direction: 'ltr',
  },
  dhammapada: {
    name: 'Dhammapada',
    originalLanguage: 'pali',
    englishTranslations: ['F. Max Müller (1881, Public Domain)'],
    bookCount: 1,
    totalVerses: 423,
    direction: 'ltr',
  },
  tao: {
    name: 'Tao Te Ching',
    originalLanguage: 'chinese',
    englishTranslations: ['James Legge (1891, Public Domain)'],
    bookCount: 1,
    totalVerses: 81,
    direction: 'ltr',
  },
};

export const DEFAULT_WEIGHTS: RecommendationWeights = {
  thematic: 0.3,
  linguistic: 0.3,
  historical: 0,
  narrative: 0.3,
  theological: 0.1,
};

export interface QuoteDiffToken {
  text: string;
  matched: boolean;
  isWord: boolean;
}

const QUOTE_DIFF_STOP_WORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'a', 'is', 'it', 'that', 'for', 'on', 'with',
  'as', 'be', 'by', 'at', 'from', 'or', 'an', 'are', 'was', 'were', 'this',
  'not', 'but', 'have', 'has', 'had', 'he', 'she', 'they', 'we', 'you', 'i',
]);

function normalizeQuoteToken(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\u0900-\u097f\u4e00-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function diffQuoteTokens(claimedQuote: string, referenceText: string): QuoteDiffToken[] {
  const refWords = new Set(
    normalizeQuoteToken(referenceText)
      .split(' ')
      .filter(Boolean)
  );

  const parts = claimedQuote.split(/(\s+)/);
  return parts
    .filter((part) => part.length > 0)
    .map((part) => {
      if (/^\s+$/.test(part)) {
        return { text: part, matched: true, isWord: false };
      }
      const norm = normalizeQuoteToken(part);
      if (!norm) {
        return { text: part, matched: true, isWord: false };
      }
      const subTokens = norm.split(' ').filter(Boolean);
      const significant = subTokens.filter((w) => w.length >= 2 && !QUOTE_DIFF_STOP_WORDS.has(w));
      const toCheck = significant.length > 0 ? significant : subTokens;
      const matched = toCheck.every((w) => refWords.has(w));
      return { text: part, matched, isWord: true };
    });
}

/**
 * Corpus copy counts, derived from the generated manifest so ingest changes
 * cannot leave a stale tradition-count label behind. `textsCount` is the
 * text/corpus rows; `traditionsCount` is the distinct tradition grouping.
 */
import { CORPUS_MANIFEST } from './corpus-manifest';

export const CORPUS_TEXT_COUNT = CORPUS_MANIFEST.textsCount;
export const CORPUS_TRADITION_COUNT = CORPUS_MANIFEST.traditionsCount;
export const CORPUS_PASSAGES_COUNT = CORPUS_MANIFEST.passagesCount;

function formatCount(value: number): string {
  return value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export const CORPUS_SUMMARY = `${CORPUS_TRADITION_COUNT} traditions · ${CORPUS_TEXT_COUNT} texts · ${formatCount(
  CORPUS_PASSAGES_COUNT,
)} passages`;
