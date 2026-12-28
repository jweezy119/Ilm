/**
 * Cache-key normalisation for queries — deliberately script-safe.
 *
 * Used ONLY for cache keys, never for the term handed to the search engine
 * (the reader's original query is preserved for retrieval and display).
 *
 * - Whitespace collapses and case folds (Arabic, Hebrew, Sanskrit, Pali and
 *   Chinese have no case; folding is a no-op for them, never a distortion).
 * - Diacritic/vocalisation folding goes through `fold()` (script-normalize.ts):
 *   Arabic harakat/tatweel, Hebrew niqqud/final forms and Greek tonos are
 *   stripped there because the corpus index folds them the same way.
 * - Nothing else is stripped. Devanagari/Pali combining marks (virama, vowel
 *   signs, anusvara) live outside fold()'s combining ranges and survive, and
 *   CJK characters are untouched beyond compatibility-width folding of fullwidth
 *   forms. Meaning-bearing marks are never removed by this module.
 */

import { fold } from './script-normalize';

/** Whitespace-only normalisation: case and diacritics preserved (exact-first key). */
export function exactQueryKey(query: string): string {
  return query.normalize('NFC').replace(/[\s ]+/g, ' ').trim();
}

/** The normalized fallback key: exact key further case-/diacritic-folded. */
export function normalizeQueryKey(query: string): string {
  return fold(exactQueryKey(query).toLowerCase());
}

/** Policy/model partition for judge-output caches (intent, expansion). */
export function judgeCacheVersion(): string {
  return `${process.env.JUDGE_POLICY?.trim() || 'jev_first'}:judge-cache-v1`;
}
