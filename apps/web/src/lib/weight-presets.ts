/**
 * Semantic Reading Lenses (Weight Presets) & Largest-Remainder Share Rounding (R3, R4).
 *
 * Five dimensions in canonical order:
 *   1. thematic    — shared subject matter & moral themes
 *   2. linguistic  — shared vocabulary, roots & cognate forms
 *   3. narrative   — shared stories, figures, events & places
 *   4. historical  — proximity in era, region & textual lineage
 *   5. theological — shared doctrinal claims
 *
 * Every preset sums to exactly 1.00. Display labels and corpus-backed examples
 * live in `messages/{en,ar,he}.json` under `settings.lenses.<slug>.*`.
 */

import type { RecommendationWeights } from '@ilm/shared';

export const WEIGHT_DIMENSIONS = [
  'thematic',
  'linguistic',
  'narrative',
  'historical',
  'theological',
] as const;

export type WeightDimension = (typeof WEIGHT_DIMENSIONS)[number];

/** Semantic slugs (R3) — never display strings. */
export const WEIGHT_PRESET_SLUGS = [
  'balanced',
  'linguistic',
  'narrative',
  'thematic',
  'historical',
] as const;

export type WeightPresetSlug = (typeof WEIGHT_PRESET_SLUGS)[number];
export type ActiveWeightPreset = WeightPresetSlug | 'custom';

/** Per-dimension absolute tolerance after normalizing to unit sum (R4). */
export const PRESET_TOLERANCE = 0.015;

/**
 * Five curated reading lenses (order: thematic, linguistic, narrative, historical, theological).
 */
export const WEIGHT_PRESETS: Record<WeightPresetSlug, RecommendationWeights> = {
  balanced: { thematic: 0.25, linguistic: 0.2, narrative: 0.2, historical: 0.15, theological: 0.2 },
  linguistic: { thematic: 0.1, linguistic: 0.5, narrative: 0.15, historical: 0.15, theological: 0.1 },
  narrative: { thematic: 0.15, linguistic: 0.1, narrative: 0.5, historical: 0.15, theological: 0.1 },
  thematic: { thematic: 0.45, linguistic: 0.1, narrative: 0.15, historical: 0.05, theological: 0.25 },
  historical: { thematic: 0.15, linguistic: 0.15, narrative: 0.2, historical: 0.4, theological: 0.1 },
};

/**
 * Largest-remainder (Hamilton) rounding so integer percentages always sum to
 * exactly 100 (or all 0s if the input sums to 0).
 *
 * Example: [0.333, 0.333, 0.334] -> [33, 33, 34]
 * Example: [0.999, 0.001, 0, 0, 0] -> [100, 0, 0, 0, 0]
 */
export function largestRemainderPercentages(values: readonly number[]): number[] {
  const sanitized = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = sanitized.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return sanitized.map(() => 0);

  const exact = sanitized.map((v) => (v / total) * 100);
  const floors = exact.map((e) => Math.floor(e));
  const remainder = 100 - floors.reduce((sum, f) => sum + f, 0);

  const order = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx] }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  for (let i = 0; i < remainder && i < order.length; i += 1) {
    floors[order[i].idx] += 1;
  }
  return floors;
}

/**
 * Normalizes a `RecommendationWeights` object into integer percentages
 * summing to exactly 100 using largest-remainder rounding (R4).
 */
export function normalizeWeightShares(weights: RecommendationWeights): Record<WeightDimension, number> {
  const raw = WEIGHT_DIMENSIONS.map((dim) => weights[dim]);
  const pcts = largestRemainderPercentages(raw);
  return {
    thematic: pcts[0],
    linguistic: pcts[1],
    narrative: pcts[2],
    historical: pcts[3],
    theological: pcts[4],
  };
}

/**
 * Detects which semantic preset matches `weights`, or returns `'custom'` (R4).
 *
 * - Immediately returns `'custom'` when `touched === true` so dragging a slider
 *   never flickers onto another preset.
 * - Normalizes shares to sum to 1.00 first, then checks each dimension
 *   independently against `PRESET_TOLERANCE` (0.015).
 */
export function detectActiveWeightPreset(
  weights: RecommendationWeights,
  touched = false
): ActiveWeightPreset {
  if (touched) return 'custom';

  const values = WEIGHT_DIMENSIONS.map((dim) =>
    Number.isFinite(weights[dim]) && weights[dim] > 0 ? weights[dim] : 0
  );
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return 'custom';

  const normalized = values.map((v) => v / total);

  for (const slug of WEIGHT_PRESET_SLUGS) {
    const preset = WEIGHT_PRESETS[slug];
    const matches = WEIGHT_DIMENSIONS.every(
      (dim, idx) => Math.abs(normalized[idx] - preset[dim]) <= PRESET_TOLERANCE
    );
    if (matches) return slug;
  }

  return 'custom';
}
