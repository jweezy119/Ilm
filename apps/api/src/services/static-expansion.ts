/**
 * Deterministic static query expansion (Phase 2.3, consulted before Jev).
 *
 * A curated, versioned lookup built from data the corpus already carries:
 * the theme keyword tables (typesafe.ts `localQueryTheme`) plus the modern->
 * classical concept bridge (concept-bridge.ts). No model call, no generated
 * prose, no doctrinal/political choices — every widened passage still reports
 * the exact term that reached it via `widenedVia`/`widenedTerms`.
 *
 * Jev expansion stays available as a bounded enhancement when this table has
 * no answer; it is never consulted when the table does.
 */

import { localQueryTheme, type QueryExpansion } from './typesafe';
import { conceptualExpansionForQuery } from './concept-map';

export const STATIC_EXPANSION_VERSION = 'static-expansion-v1';

/**
 * The static answer for a query, or null when neither the theme keywords nor
 * the concept bridge recognise it. Theme first (it carries the searched
 * vocabulary), concept bridge as the modern-language fallback.
 */
export function staticExpansionForQuery(query: string): QueryExpansion | null {
  const local = localQueryTheme(query);
  const concept = conceptualExpansionForQuery(query);
  if (!local.theme && concept.terms.length === 0) return null;
  return {
    theme: local.theme,
    confidence: local.theme ? local.confidence : 0.6,
    source: 'derived',
    conceptualTerms: concept.terms.length > 0 ? concept.terms : undefined,
  };
}
