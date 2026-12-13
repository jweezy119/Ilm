/**
 * Plain-Language Match Strength Bands (R1, R9).
 *
 * Band rationale (R9):
 *   We use `strong | good | partial | faint` rather than `light | minimal`
 *   because "light" and "minimal" read as "gentle" instead of "weak match",
 *   while `faint` translates cleanly into Arabic (ضعيف) and Hebrew (חלש) as a
 *   weak lexical/semantic match.
 *
 * Epistemic honesty (R1):
 *   These bands describe how closely a passage matches the reader's query or
 *   stance category — NEVER how true or authoritative the passage is. Callers
 *   must pair the band with an explicit "match" / "relevance" qualifier (e.g.
 *   "Strong match · 84% relevance"), never a bare "Strong · 84%".
 */

export type ScoreBand = 'strong' | 'good' | 'partial' | 'faint';

/**
 * Maps a numeric score in [0, 1] to a plain-language match band.
 * Clamps out-of-range numbers to [0, 1] and returns `'faint'` for NaN/non-finite.
 */
export function scoreBandOf(score: number): ScoreBand {
  if (!Number.isFinite(score)) return 'faint';
  const clamped = Math.max(0, Math.min(1, score));
  if (clamped >= 0.75) return 'strong';
  if (clamped >= 0.45) return 'good';
  if (clamped >= 0.15) return 'partial';
  return 'faint';
}

/**
 * Returns the `weigh.*` i18n key for a given `ScoreBand`.
 */
export function bandLabelKey(band: ScoreBand): `bands.${ScoreBand}` {
  return `bands.${band}`;
}
