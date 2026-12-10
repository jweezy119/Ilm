/**
 * Multi-language Lexicon Lookup (Hebrew/Aramaic, Arabic, Greek, Sanskrit,
 * Classical Chinese, and English).
 *
 * Tapping a word in a passage returns entries from published reference
 * dictionaries — Sefaria (BDB, Jastrow, Klein, Strong's) for Hebrew/Aramaic,
 * Wiktionary / Free Dictionary API for English, Arabic, Greek, Sanskrit, and
 * Classical Chinese, plus 0ms bundled KJV/classical English notes and Semitic
 * cognate root bridges.
 *
 * Strictly reference data, never generated prose.
 *
 * Two-tier cache for snappy <1ms / <5ms performance:
 *   1. In-process LRU cache (2000 entries, 1h TTL)
 *   2. Permanent Postgres `lexicon_entries` table
 *   3. Upstream dictionary lookup only on first-ever miss (strict 3000ms timeout)
 */

import { prisma } from './passage';
import { stripSefariaHtml } from './sefaria';
import { LruCache } from '../lib/corpus-cache';
import { fold } from '../lib/script-normalize';
import { lookupArchaicEnglish } from './english-archaic';
import { findSemiticCognates } from './cognates';
import type { SemiticCognate } from '@ilm/shared';

const SEFARIA_WORDS_API = 'https://www.sefaria.org/api/words';
const FREE_DICTIONARY_API = 'https://api.dictionaryapi.dev/api/v2/entries/en';
const WIKTIONARY_DEF_API = 'https://en.wiktionary.org/api/rest_v1/page/definition';

const UPSTREAM_TIMEOUT_MS = Number(process.env.LEXICON_TIMEOUT_MS ?? 3000);
const MAX_ENTRIES = 8;
const MAX_SENSE_CHARS = 400;

export type LexiconScript = 'hebrew' | 'arabic' | 'greek' | 'sanskrit' | 'chinese' | 'english';

export interface LexiconSense {
  definition: string;
}

export interface LexiconEntry {
  headword: string;
  lexicon: string;
  language: string;
  transliteration: string | null;
  strongNumber: string | null;
  morphology: string | null;
  senses: LexiconSense[];
  source: string | null;
}

export interface LexiconLookup {
  /** The word as it was looked up, pointing/diacritics stripped. */
  word: string;
  language?: LexiconScript | 'aramaic';
  entries: LexiconEntry[];
  cognates?: SemiticCognate[];
  /** True when the answer came from the cache rather than an upstream dictionary. */
  cached: boolean;
  /** True when no dictionary carries this word. Cached, so absence is asked once. */
  notFound: boolean;
}

const memoryCache = new LruCache<LexiconLookup>({ ttlMs: 60 * 60_000, max: 2000 });

export function clearLexiconMemoryCache(): void {
  memoryCache.clear();
}

// ============================================================================
// Script detection & normalization
// ============================================================================

const HEBREW_NON_LETTERS = /[\u0591-\u05C7\u05BE-\u05C0]/g;
const HEBREW_LETTERS = /[\u05D0-\u05EA]/;
const ARABIC_LETTERS = /[\u0600-\u06FF]/;
const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const GREEK_LETTERS = /[\u0370-\u03FF\u1F00-\u1FFF]/;
const DEVANAGARI_LETTERS = /[\u0900-\u097F]/;
const CJK_LETTERS = /[\u4E00-\u9FFF]/;
const LATIN_LETTERS = /[A-Za-z]/;

export function normalizeHebrewWord(word: string): string {
  return word.replace(HEBREW_NON_LETTERS, '').replace(/[^\u05D0-\u05EA]/g, '').trim();
}

export function normalizeArabicWord(word: string): string {
  return word
    .replace(ARABIC_MARKS, '')
    .replace(/[^\u0621-\u064A]/g, '')
    .trim();
}

export function normalizeGreekWord(word: string): string {
  return word
    .replace(/[^\u0370-\u03FF\u1F00-\u1FFF]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeSanskritWord(word: string): string {
  // Strip danda punctuation (। ॥) and Devanagari digits (०-९), keeping letters + combining marks.
  return word.replace(/[\u0964-\u096F]/g, '').replace(/[^\u0900-\u097F]/g, '').trim();
}

export function normalizeChineseWord(word: string): string {
  return word.replace(/[^\u4E00-\u9FFF]/g, '').trim();
}

export function normalizeEnglishWord(word: string): string {
  return word
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
    .replace(/'s$/i, '')
    .toLowerCase()
    .trim();
}

/** True when a token is plausibly a Hebrew or Aramaic word worth looking up. */
export function isLexiconCandidate(word: string): boolean {
  if (!HEBREW_LETTERS.test(word)) return false;
  return normalizeHebrewWord(word).length >= 2;
}

/** Detect which supported dictionary script a tapped token belongs to. */
export function detectLexiconScript(word: string): LexiconScript | null {
  if (HEBREW_LETTERS.test(word)) return 'hebrew';
  if (ARABIC_LETTERS.test(word)) return 'arabic';
  if (GREEK_LETTERS.test(word)) return 'greek';
  if (DEVANAGARI_LETTERS.test(word)) return 'sanskrit';
  if (CJK_LETTERS.test(word)) return 'chinese';
  if (LATIN_LETTERS.test(word)) return 'english';
  return null;
}

export function normalizeLexiconWord(rawWord: string, script: LexiconScript): string {
  switch (script) {
    case 'hebrew':
      return normalizeHebrewWord(rawWord);
    case 'arabic':
      return normalizeArabicWord(rawWord);
    case 'greek':
      return normalizeGreekWord(rawWord);
    case 'sanskrit':
      return normalizeSanskritWord(rawWord);
    case 'chinese':
      return normalizeChineseWord(rawWord);
    case 'english':
      return normalizeEnglishWord(rawWord);
  }
}

// ============================================================================
// Upstream fetchers (all published dictionaries, strict timeout)
// ============================================================================

interface RawSefariaEntry {
  headword?: string;
  parent_lexicon?: string;
  content?: { morphology?: string; senses?: Array<{ definition?: string }> };
  strong_number?: string | number;
  transliteration?: string;
  language_code?: string;
  parent_lexicon_details?: { source?: string; language?: string };
}

const LEXICON_PRIORITY = ['bdb augmented strong', 'jastrow dictionary', 'klein dictionary', 'bdb dictionary', 'strong'];

function rankEntry(entry: LexiconEntry, exactHeadword: boolean): number {
  let rank = exactHeadword ? 0 : 100;
  const lexicon = entry.lexicon.toLowerCase();
  const priority = LEXICON_PRIORITY.findIndex((p) => lexicon.includes(p));
  if (priority >= 0) rank += priority;
  if (entry.strongNumber) rank -= 0.5;
  return rank;
}

function toSefariaEntry(raw: RawSefariaEntry): LexiconEntry | null {
  const headword = raw.headword?.trim();
  const lexicon = raw.parent_lexicon?.trim();
  if (!headword || !lexicon) return null;

  const senses = (raw.content?.senses ?? [])
    .map((s) => (typeof s?.definition === 'string' ? stripSefariaHtml(s.definition) : ''))
    .filter((definition) => definition.length > 0)
    .map((definition) => ({ definition: definition.slice(0, MAX_SENSE_CHARS) }));

  return {
    headword,
    lexicon,
    language: raw.language_code ?? raw.parent_lexicon_details?.language ?? 'hebrew',
    transliteration: raw.transliteration ?? null,
    strongNumber: raw.strong_number != null ? String(raw.strong_number) : null,
    morphology: raw.content?.morphology ?? null,
    senses,
    source: raw.parent_lexicon_details?.source ?? lexicon,
  };
}

async function fetchFromSefaria(word: string): Promise<LexiconEntry[]> {
  try {
    const response = await fetch(`${SEFARIA_WORDS_API}/${encodeURIComponent(word)}`, {
      headers: { 'User-Agent': 'ilm-lexicon/1.0 (comparative text research)' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const raw = (await response.json()) as RawSefariaEntry[];
    if (!Array.isArray(raw)) return [];
    const exact = normalizeHebrewWord(word);
    return raw
      .map((entry) => toSefariaEntry(entry))
      .filter((entry): entry is LexiconEntry => entry !== null)
      .sort(
        (a, b) =>
          rankEntry(a, normalizeHebrewWord(a.headword) === exact) -
          rankEntry(b, normalizeHebrewWord(b.headword) === exact)
      )
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

interface RawFreeDictEntry {
  word?: string;
  phonetic?: string;
  meanings?: Array<{
    partOfSpeech?: string;
    definitions?: Array<{ definition?: string }>;
  }>;
}

async function fetchEnglishDictionary(word: string): Promise<LexiconEntry[]> {
  try {
    const response = await fetch(`${FREE_DICTIONARY_API}/${encodeURIComponent(word)}`, {
      headers: { 'User-Agent': 'ilm-lexicon/1.0 (comparative text research)' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const raw = (await response.json()) as RawFreeDictEntry[];
    if (!Array.isArray(raw)) return [];

    const out: LexiconEntry[] = [];
    for (const item of raw.slice(0, 2)) {
      for (const meaning of (item.meanings ?? []).slice(0, 4)) {
        const senses = (meaning.definitions ?? [])
          .map((d) => d.definition?.trim() ?? '')
          .filter(Boolean)
          .slice(0, 4)
          .map((definition) => ({ definition: definition.slice(0, MAX_SENSE_CHARS) }));
        if (senses.length === 0) continue;
        out.push({
          headword: item.word ?? word,
          lexicon: 'Wiktionary (English)',
          language: 'english',
          transliteration: item.phonetic ?? null,
          strongNumber: null,
          morphology: meaning.partOfSpeech ?? null,
          senses,
          source: 'Wiktionary via Free Dictionary API (CC BY-SA)',
        });
      }
    }
    return out.slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

interface RawWiktionaryBlock {
  partOfSpeech?: string;
  language?: string;
  definitions?: Array<{ definition?: string }>;
}

async function fetchWiktionaryByLang(
  word: string,
  langCodes: string[],
  language: 'arabic' | 'greek' | 'sanskrit' | 'chinese',
  lexiconName: string
): Promise<LexiconEntry[]> {
  try {
    const response = await fetch(`${WIKTIONARY_DEF_API}/${encodeURIComponent(word)}`, {
      headers: { 'User-Agent': 'ilm-lexicon/1.0 (comparative text research)' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as Record<string, RawWiktionaryBlock[]>;
    const blocks: RawWiktionaryBlock[] = [];
    for (const code of langCodes) {
      if (Array.isArray(data[code])) blocks.push(...data[code]);
    }
    const out: LexiconEntry[] = [];
    for (const block of blocks.slice(0, 4)) {
      const senses = (block.definitions ?? [])
        .map((d) => (typeof d.definition === 'string' ? stripSefariaHtml(d.definition).trim() : ''))
        .filter(Boolean)
        .slice(0, 4)
        .map((definition) => ({ definition: definition.slice(0, MAX_SENSE_CHARS) }));
      if (senses.length === 0) continue;
      out.push({
        headword: word,
        lexicon: lexiconName,
        language,
        transliteration: null,
        strongNumber: null,
        morphology: block.partOfSpeech ?? null,
        senses,
        source: 'Wiktionary (CC BY-SA)',
      });
    }
    return out.slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

// ============================================================================
// Persistence & Lookup
// ============================================================================

async function cacheEntries(lookupWord: string, entries: LexiconEntry[]): Promise<void> {
  if (entries.length === 0) return;

  await prisma.$transaction(
    entries.map((entry) =>
      prisma.lexiconEntry.upsert({
        where: { lookupWord_lexicon_headword: { lookupWord, lexicon: entry.lexicon, headword: entry.headword } },
        create: {
          lookupWord,
          headword: entry.headword,
          lexicon: entry.lexicon,
          language: entry.language,
          transliteration: entry.transliteration,
          strongNumber: entry.strongNumber,
          morphology: entry.morphology,
          senses: entry.senses as object,
          source: entry.source,
        },
        update: {
          senses: entry.senses as object,
          transliteration: entry.transliteration,
          strongNumber: entry.strongNumber,
        },
      })
    )
  );
}

const NO_ENTRY = '__none__';

function rowToEntry(row: {
  headword: string;
  lexicon: string;
  language: string;
  transliteration: string | null;
  strongNumber: string | null;
  morphology: string | null;
  senses: unknown;
  source: string | null;
}): LexiconEntry {
  return {
    headword: row.headword,
    lexicon: row.lexicon,
    language: row.language,
    transliteration: row.transliteration,
    strongNumber: row.strongNumber,
    morphology: row.morphology,
    senses: Array.isArray(row.senses) ? (row.senses as LexiconSense[]) : [],
    source: row.source,
  };
}

/**
 * Look up a word in Hebrew/Aramaic, Arabic, Greek, Sanskrit, Classical Chinese, or English.
 * Checks in-process LRU (<1ms) -> Postgres (<5ms) -> upstream published dictionary.
 */
export async function lookupWord(rawWord: string): Promise<LexiconLookup> {
  const script = detectLexiconScript(rawWord);
  if (!script) {
    return { word: rawWord.trim(), entries: [], cached: true, notFound: true };
  }

  const word = normalizeLexiconWord(rawWord, script);
  // Classical Chinese words (e.g. 道, 德) are commonly single CJK characters.
  const minLength = script === 'chinese' ? 1 : 2;
  if (word.length < minLength) {
    return { word, language: script, entries: [], cached: true, notFound: true };
  }

  const cacheKey = `${script}:${word}`;
  const memHit = memoryCache.get(cacheKey);
  if (memHit) return memHit;

  const cognates =
    script === 'arabic' || script === 'hebrew'
      ? findSemiticCognates(fold(word), script)
      : [];

  const archaic = script === 'english' ? lookupArchaicEnglish(word) : null;

  // Postgres lookup key: Hebrew uses bare word for backward compatibility with existing rows;
  // other scripts are prefixed to avoid cross-script collisions.
  const dbKey = script === 'hebrew' ? word : `${script}:${word}`;

  const rows = await prisma.lexiconEntry.findMany({ where: { lookupWord: dbKey } });
  const real = rows.filter((row) => row.lexicon !== NO_ENTRY);

  if (real.length > 0) {
    const entries = archaic ? [archaic, ...real.map(rowToEntry)] : real.map(rowToEntry);
    const result: LexiconLookup = {
      word,
      language: script,
      entries,
      ...(cognates.length > 0 ? { cognates } : {}),
      cached: true,
      notFound: false,
    };
    memoryCache.set(cacheKey, result);
    return result;
  }

  if (rows.length > 0) {
    const entries = archaic ? [archaic] : [];
    const result: LexiconLookup = {
      word,
      language: script,
      entries,
      ...(cognates.length > 0 ? { cognates } : {}),
      cached: true,
      notFound: entries.length === 0,
    };
    memoryCache.set(cacheKey, result);
    return result;
  }

  let fetched: LexiconEntry[] = [];
  if (script === 'hebrew') {
    fetched = await fetchFromSefaria(word);
  } else if (script === 'english') {
    fetched = await fetchEnglishDictionary(word);
  } else if (script === 'arabic') {
    fetched = await fetchWiktionaryByLang(word, ['ar'], 'arabic', 'Wiktionary (Arabic)');
  } else if (script === 'greek') {
    fetched = await fetchWiktionaryByLang(word, ['grc', 'el'], 'greek', 'Wiktionary (Greek)');
  } else if (script === 'sanskrit') {
    fetched = await fetchWiktionaryByLang(word, ['sa', 'hi'], 'sanskrit', 'Wiktionary (Sanskrit)');
  } else if (script === 'chinese') {
    fetched = await fetchWiktionaryByLang(word, ['zh'], 'chinese', 'Wiktionary (Classical Chinese)');
  }

  if (fetched.length === 0) {
    await prisma.lexiconEntry.upsert({
      where: { lookupWord_lexicon_headword: { lookupWord: dbKey, lexicon: NO_ENTRY, headword: word } },
      create: { lookupWord: dbKey, headword: word, lexicon: NO_ENTRY, language: script, senses: [] as object },
      update: {},
    });
  } else {
    await cacheEntries(dbKey, fetched);
  }

  const entries = archaic ? [archaic, ...fetched] : fetched;
  const result: LexiconLookup = {
    word,
    language: script,
    entries,
    ...(cognates.length > 0 ? { cognates } : {}),
    cached: false,
    notFound: entries.length === 0,
  };
  memoryCache.set(cacheKey, result);
  return result;
}
