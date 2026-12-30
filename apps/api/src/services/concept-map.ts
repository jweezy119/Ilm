/**
 * Deterministic conceptual and transliteration widening for the relevance floor.
 *
 * A query can use a word the corpus does not use: "dharma" for "duty"/"righteousness",
 * "compassion" for "mercy"/"raḥma"/"eleos"/"karuṇā", or a transliteration the
 * translations spell differently. This module maps those anchors to a small,
 * versioned, curated term list. It never rewrites displayed text: the passage and
 * its translation stay exactly as retrieved. The only thing that changes is
 * which variants count as evidence for the query, and why.
 *
 * The map is deliberately conservative and versioned. Adding a pair changes
 * behavior; bumping CONCEPT_MAP_VERSION records it. Triggers are whole-word
 * (or whole-script-token) matches, so "reincarnation" cannot match "nation" and
 * a 3-letter Hebrew/Arabic token is not matched inside a longer word.
 */

import { fold } from '../lib/script-normalize';

export const CONCEPT_MAP_VERSION = 'concept-map-v1';

export type ConceptKind = 'transliteration' | 'variant' | 'concept';

export interface ConceptMatch {
  concept: string;
  /** Query anchors that triggered this entry. */
  anchors: string[];
  /** Terms that count as evidence for the concept, including transliterations. */
  terms: string[];
  kind: ConceptKind;
  version: string;
}

interface ConceptEntry {
  concept: string;
  anchors: readonly string[];
  terms: readonly string[];
  kind?: ConceptKind;
}

const ENTRIES: readonly ConceptEntry[] = [
  {
    concept: 'dharma',
    anchors: ['dharma', 'dharm', 'dhamma', 'sadhana'],
    terms: ['dharma', 'dharm', 'dhamma', 'duty', 'duties', 'righteousness', 'righteous'],
    kind: 'concept',
  },
  {
    concept: 'duty',
    anchors: ['duty', 'duties', 'dharma', 'righteousness'],
    terms: ['duty', 'duties', 'dharma', 'righteousness', 'righteous', 'right conduct'],
    kind: 'concept',
  },
  {
    concept: 'righteousness',
    anchors: ['righteousness', 'righteous', 'dharma', 'duty'],
    terms: ['righteousness', 'righteous', 'duty', 'duties', 'dharma', 'right conduct'],
    kind: 'concept',
  },
  {
    concept: 'compassion',
    anchors: [
      'compassion',
      'compassionate',
      'compassionately',
      'karuna',
      'karuṇā',
      'karunā',
      'rahma',
      'raḥma',
      'raḥmah',
      'rachma',
      'eleos',
      'mercy',
      'merciful',
      'mercies',
    ],
    terms: [
      'compassion',
      'compassionate',
      'karuna',
      'karuṇā',
      'karunā',
      'rahma',
      'raḥma',
      'raḥmah',
      'rachma',
      'eleos',
      'mercy',
      'merciful',
      'mercies',
      'kindness',
      'tenderness',
      'sympathy',
    ],
    kind: 'concept',
  },
  {
    concept: 'mercy',
    anchors: ['mercy', 'merciful', 'mercies', 'rahma', 'raḥma', 'raḥmah', 'rachma', 'eleos', 'karuna', 'karuṇā'],
    terms: [
      'mercy',
      'merciful',
      'mercies',
      'compassion',
      'compassionate',
      'rahma',
      'raḥma',
      'raḥmah',
      'rachma',
      'eleos',
      'karuna',
      'karuṇā',
      'karunā',
      'kindness',
      'tenderness',
    ],
    kind: 'concept',
  },
  {
    concept: 'grace',
    anchors: ['grace', 'gracious', 'graciously', 'unmerited'],
    terms: ['grace', 'gracious', 'charis', 'charis', 'favor', 'favour', 'unmerited', 'mercy', 'compassion'],
    kind: 'concept',
  },
  {
    concept: 'repentance',
    anchors: ['repentance', 'repent', 'repenting', 'repented', 'metanoia', 'tawba', 'tawbah'],
    terms: [
      'repentance',
      'repent',
      'repenting',
      'repented',
      'metanoia',
      'tawba',
      'tawbah',
      'return',
      'confess',
      'conversion',
    ],
    kind: 'concept',
  },
  {
    concept: 'mercy_hebrew',
    anchors: ['רחמים', 'רחם', 'רחמך', 'רחמיך'],
    terms: ['רחמים', 'רחם', 'רחמך', 'רחמיך', 'mercy', 'compassion', 'kindness', 'tenderness'],
    kind: 'transliteration',
  },
  {
    concept: 'mercy_arabic',
    anchors: ['رحمة', 'رحمة', 'رحمان', 'الرحمة', 'الرحمن'],
    terms: ['رحمة', 'رحمان', 'الرحمة', 'الرحمن', 'mercy', 'compassion', 'kindness', 'tenderness'],
    kind: 'transliteration',
  },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsAnchor(query: string, anchor: string): boolean {
  const clean = query.toLowerCase();
  const folded = fold(clean);
  const foldedAnchor = fold(anchor.toLowerCase());
  if (!foldedAnchor) return false;
  if (foldedAnchor.length <= 3) {
    // Short Semitic/Indic tokens are exact tokens, not substring hits.
    const tokens = folded.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return tokens.includes(foldedAnchor);
  }
  // `fold` handles script marks/diacritics; the boundary regex handles Latin
  // plurals and avoids "reincarnation" matching "nation".
  try {
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(foldedAnchor)}(?![\\p{L}\\p{N}_])`, 'iu').test(folded);
  } catch {
    return folded.includes(foldedAnchor);
  }
}

/** Matches every curated concept the query triggers, in map order. */
export function conceptMatches(query: string): ConceptMatch[] {
  const clean = query.trim();
  if (!clean) return [];
  const matches: ConceptMatch[] = [];
  for (const entry of ENTRIES) {
    const anchors = entry.anchors.filter((anchor) => containsAnchor(clean, anchor));
    if (anchors.length === 0) continue;
    matches.push({
      concept: entry.concept,
      anchors,
      terms: [...entry.terms],
      kind: entry.kind ?? 'concept',
      version: CONCEPT_MAP_VERSION,
    });
  }
  return matches;
}

/** Every term that should count as evidence for a conceptual query. */
export function conceptualTermsForQuery(query: string): string[] {
  const terms = new Set<string>();
  for (const match of conceptMatches(query)) {
    for (const term of match.terms) terms.add(term);
  }
  return [...terms];
}

/**
 * Normalized query with a map version, for diagnostics/tests and for callers
 * that need to name why a passage was widened.
 */
export function conceptualExpansionForQuery(query: string): {
  version: typeof CONCEPT_MAP_VERSION;
  matches: ConceptMatch[];
  terms: string[];
} {
  const matches = conceptMatches(query);
  return {
    version: CONCEPT_MAP_VERSION,
    matches,
    terms: conceptualTermsForQuery(query),
  };
}

/** True when the query has a curated conceptual anchor (not just a generic word). */
export function hasConceptualAnchor(query: string): boolean {
  return conceptMatches(query).length > 0;
}