/**
 * Pure client-side classroom sensitivity simulator for `/weigh`.
 *
 * Mirrors `overallOf()` in `apps/api/src/services/weigh.ts` while letting
 * teachers and students adjust the mixed threshold (default 0.30) and the
 * optional weight given to `qualifies` passages to see how verdict boundaries
 * behave — strictly mathematical, zero generated prose.
 */

import type { WeighInputKind, WeighOverall, WeighTradition } from '@ilm/shared';

export const DEFAULT_MIXED_THRESHOLD = 0.3;
export const DEFAULT_QUALIFY_WEIGHT = 0;

export interface WeighSensitivityParams {
  mixedThreshold: number;
  qualifyWeight: number;
}

export interface WeighSensitivityResult {
  simulatedOverall: WeighOverall;
  changedFromOfficial: boolean;
  supportTotal: number;
  contradictTotal: number;
  qualifyTotal: number;
  effectiveSupport: number;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function recomputeWeighSensitivity(
  kind: WeighInputKind,
  traditions: readonly WeighTradition[],
  officialOverall: WeighOverall,
  params: WeighSensitivityParams
): WeighSensitivityResult {
  const mixedThreshold = Math.max(0.05, Math.min(0.95, params.mixedThreshold));
  const qualifyWeight = Math.max(0, Math.min(1, params.qualifyWeight));

  let support = 0;
  let contradict = 0;
  let qualify = 0;

  for (const tradition of traditions) {
    for (const item of tradition.evidence) {
      if (item.stance === 'supports' || item.stance === 'affirms' || item.stance === 'answers') {
        support += item.strength;
      } else if (item.stance === 'contradicts' || item.stance === 'denies') {
        contradict += item.strength;
      } else if (item.stance === 'qualifies' || item.stance === 'partial') {
        qualify += item.strength;
      }
    }
  }

  const effectiveSupport = support + qualify * qualifyWeight;
  let simulatedOverall: WeighOverall;

  if (traditions.length === 0) {
    simulatedOverall = 'unknown';
  } else {
    const addressed = traditions.some((t) => t.verdict === 'addressed' || t.verdict === 'partial');
    if (!addressed && traditions.every((t) => t.verdict === 'unaddressed')) {
      simulatedOverall = 'unaddressed';
    } else if (kind !== 'statement') {
      simulatedOverall = addressed ? 'addressed' : 'unknown';
    } else if (effectiveSupport === 0 && contradict === 0) {
      simulatedOverall = traditions.some((t) => t.verdict === 'unaddressed') ? 'unaddressed' : 'unknown';
    } else if (effectiveSupport > 0 && contradict > 0 && Math.min(effectiveSupport, contradict) > mixedThreshold) {
      simulatedOverall = 'mixed';
    } else if (contradict > effectiveSupport) {
      simulatedOverall = 'contradicted';
    } else {
      simulatedOverall = 'supported';
    }
  }

  return {
    simulatedOverall,
    changedFromOfficial: simulatedOverall !== officialOverall,
    supportTotal: round3(support),
    contradictTotal: round3(contradict),
    qualifyTotal: round3(qualify),
    effectiveSupport: round3(effectiveSupport),
  };
}
