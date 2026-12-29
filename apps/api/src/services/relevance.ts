/**
 * Deterministic relevance floor for retrieval and coverage.
 *
 * Full-text search returns candidates, not answers. A query about an Ohio tax
 * rate can surface a hadith about taxes, and the judge will happily classify it
 * as addressed if it is allowed to see the candidate. This module decides
 * before any judge call whether a candidate is about the reader's question at
 * all.
 *
 * The score is a transparent blend of:
 *  - lexical coverage: what fraction of the query's meaningful terms appear in
 *    the passage (translation + original, so original-script queries survive);
 *  - BM25: whether the retrieval index actually matched a term, mapped to 0-1.
 *
 * It is deliberately not a model judgement: it must run before Jev/Laya and
 * must be reproducible in tests. Corpus names are excluded from the term set
 * for cross-examine because the caller already filters to that corpus; requiring
 * the word "Quran" inside a Quran passage would silence perfectly relevant text.
 */

import type { Passage } from '@ilm/shared';
import { TextIdSchema } from '@ilm/shared';
import { matchesAnyReading } from '../lib/script-normalize';
import { significantTerms } from './typesafe';

const TEXT_NAMES = new Set<string>(TextIdSchema.options);
export const DEFAULT_RELEVANCE_FLOOR = 0.65;

/** Function/question words carry no topical signal for a floor. */
const NON_CONTENT = new Set([
  'what', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how',
  'about', 'does', 'do', 'did', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might',
  'must', 'of', 'to', 'in', 'on', 'for', 'with', 'and', 'or', 'the', 'a', 'an',
]);

/** Corpus/filter names should not be treated as topical anchors. */
export function relevanceTerms(query: string, textId?: string): string[] {
  const names = new Set(TEXT_NAMES);
  if (textId) names.add(textId);
  return [...significantTerms(query)].filter((term) => !names.has(term) && !NON_CONTENT.has(term));
}

function coverageFor(passage: Pick<Passage, 'translation' | 'originalText'>, terms: string[]): number {
  if (terms.length === 0) return 1;
  const haystack = `${passage.translation} ${passage.originalText ?? ''}`;
  return terms.filter((term) => matchesAnyReading(haystack, term)).length / terms.length;
}

/** BM25 is unbounded; map it to 0-1 without changing the ordering. */
export function normalizeBm25(score: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  return Math.min(1, score / (score + 6));
}

/**
 * 0-1 relevance for one candidate. Coverage carries the weight because a
 * passage that contains the reader's distinctive terms is the strongest
 * deterministic signal; BM25 breaks ties between passages with equal coverage.
 */
export function passageRelevance(
  query: string,
  passage: Pick<Passage, 'translation' | 'originalText'>,
  retrievalScore = 0,
  textId?: string,
  semantic = false
): number {
  const terms = relevanceTerms(query, textId);
  const lexical = normalizeBm25(retrievalScore);
  if (terms.length === 0) {
    // A corpus-only query ("Quran") has no topical terms. Do not divide by zero,
    // and do not mark every retrieved candidate as addressed just because the
    // retriever ranked it: require a topical anchor. Silence is honest; a false
    // "addressed" is not.
    return 0;
  }
  const coverage = semantic ? Math.max(coverageFor(passage, terms), 0.75) : coverageFor(passage, terms);
  const score = Math.min(1, 0.65 * coverage + 0.35 * lexical);
  // A semantic hit is an explicit expansion from the index, not a lexical
  // coincidence. The 0.75 bypass is a floor, not a weighted score: it keeps a
  // paraphrase from being silenced by a missing literal word.
  return semantic ? Math.max(0.75, score) : score;
}

export function relevanceFloor(): number {
  const configured = Number(process.env.SEARCH_RELEVANCE_FLOOR ?? DEFAULT_RELEVANCE_FLOOR);
  return Number.isFinite(configured) ? Math.min(1, Math.max(0, configured)) : DEFAULT_RELEVANCE_FLOOR;
}

export function qualifies(
  query: string,
  passage: Passage,
  retrievalScore = 0,
  textId?: string,
  floor = relevanceFloor(),
  semantic = false
): boolean {
  return passageRelevance(query, passage, retrievalScore, textId, semantic) >= floor;
}
