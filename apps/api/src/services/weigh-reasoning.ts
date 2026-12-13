/**
 * Pure, deterministic Weigh Reasoning Engine (Zero I/O, Zero Prose).
 *
 * Responsibilities:
 *   1. `analyzeClaimStructure`: classifies a weighed input as `simple`,
 *      `universal`, `comparative`, `conditional`, or `quantitative_figure`.
 *   2. `counterTermsForInput`: selects up to 3 uncontested opposite-polarity
 *      literal search terms from the versioned public `polarities.json` artifact,
 *      suppressing known context traps (`sword of the Spirit`, `peace offering`).
 *   3. `passesCounterRelevanceFloor` (R3): enforces that a counter-candidate
 *      must score >= 60% of the tradition's top confirming score before being
 *      admitted; otherwise that tradition is recorded as `silent` on the counter side.
 *   4. `buildWeighReasoning` (R1): computes `traditionAlignmentScore`,
 *      `traditionAlignment`, `strongestFor`, and `strongestAgainst`.
 */

import type {
  TextId,
  WeighAnchor,
  WeighClaimStructure,
  WeighEvidence,
  WeighReasoning,
  WeighTradition,
} from '@ilm/shared';
import polaritiesData from './weigh-reasoning/polarities.json';

export const COUNTER_RELEVANCE_FLOOR = 0.6;
export const POLARITY_VERSION: string = polaritiesData.version;

interface PolarityPair {
  id: string;
  sideA: string[];
  sideB: string[];
}

interface ContextStopEntry {
  phrase: string;
  reference: string;
  suppressDomains: string[];
}

const POLARITY_PAIRS: readonly PolarityPair[] = polaritiesData.pairs;
const CONTEXT_STOPLIST: readonly ContextStopEntry[] = polaritiesData.contextStoplist;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundaryMatch(text: string, term: string): boolean {
  return new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(text);
}

/**
 * Classifies the logical structure of a weighed claim or question.
 *
 * Order of precedence:
 *   1. `quantitative_figure`: asks "how many times / count / frequency" about a tracked figure.
 *   2. `conditional`: contains explicit exception/condition markers (`unless`, `except`, `only if`, `provided that`).
 *   3. `comparative`: compares two quantities/subjects (`more than`, `less than`, `greater than`, `versus`, `vs`).
 *   4. `universal`: makes an unrestricted universal/deontic claim (`all`, `every`, `always`, `never`, `required`, `forbidden`, `must`, `none`).
 *   5. `simple`: default claim or question.
 */
export function analyzeClaimStructure(input: string, hasFigure: boolean): WeighClaimStructure {
  const lower = input.trim().toLowerCase();

  if (
    hasFigure &&
    /\b(how many|how often|number of times|count|times does|times is|frequency)\b/i.test(lower)
  ) {
    return 'quantitative_figure';
  }

  if (/\b(unless|except|only if|provided that|if and only if|when not)\b/i.test(lower)) {
    return 'conditional';
  }

  if (/\b(more than|less than|fewer than|greater than|higher than|lower than|compared to|versus|vs\.?)\b/i.test(lower)) {
    return 'comparative';
  }

  if (/\b(all|every|always|never|none|required|forbidden|prohibited|must|mandatory)\b/i.test(lower)) {
    return 'universal';
  }

  return 'simple';
}

/**
 * Selects up to `maxTerms` (default 3) literal English counter-evidence search
 * terms from the public `polarities.json` artifact.
 *
 * Returns `[]` for `quantitative_figure` queries (R6/test matrix: counting a
 * figure's mentions must NOT trigger counter-evidence retrieval) and skips any
 * domain suppressed by `contextStoplist` (e.g. "sword of the Spirit", "peace offering").
 */
export function counterTermsForInput(
  input: string,
  claimStructure: WeighClaimStructure,
  maxTerms = 3
): string[] {
  if (claimStructure === 'quantitative_figure') return [];

  const lower = input.toLowerCase();
  const suppressedDomains = new Set<string>();
  for (const trap of CONTEXT_STOPLIST) {
    if (lower.includes(trap.phrase.toLowerCase())) {
      for (const domain of trap.suppressDomains) suppressedDomains.add(domain);
    }
  }

  const counterTerms: string[] = [];
  const seen = new Set<string>();

  for (const pair of POLARITY_PAIRS) {
    if (suppressedDomains.has(pair.id)) continue;

    const matchedA = pair.sideA.some((term) => hasWordBoundaryMatch(lower, term));
    const matchedB = pair.sideB.some((term) => hasWordBoundaryMatch(lower, term));

    // If the input already names both sides explicitly, no extra counter-term needed.
    if (matchedA && matchedB) continue;

    if (matchedA) {
      for (const term of pair.sideB.slice(0, 2)) {
        if (!seen.has(term)) {
          seen.add(term);
          counterTerms.push(term);
        }
      }
    } else if (matchedB) {
      for (const term of pair.sideA.slice(0, 2)) {
        if (!seen.has(term)) {
          seen.add(term);
          counterTerms.push(term);
        }
      }
    }

    if (counterTerms.length >= maxTerms) break;
  }

  return counterTerms.slice(0, maxTerms);
}

/**
 * R3 Relevance Floor: a counter-evidence candidate is only admitted if its
 * retrieval/relevance score is >= 60% (`COUNTER_RELEVANCE_FLOOR`) of that
 * tradition's top confirming passage score (and > 0).
 */
export function passesCounterRelevanceFloor(
  counterScore: number,
  topConfirmingScore: number,
  floor = COUNTER_RELEVANCE_FLOOR
): boolean {
  if (counterScore <= 0) return false;
  if (topConfirmingScore <= 0) return counterScore >= floor;
  return counterScore >= topConfirmingScore * floor;
}

function toAnchor(item: WeighEvidence): WeighAnchor {
  return {
    passageKey: item.passageKey,
    textId: item.textId,
    reference: item.reference,
    strength: item.strength,
  };
}

/**
 * Builds the zero-prose `WeighReasoning` summary for a completed weighing.
 *
 * Scoring formula (R1):
 *   - For each tradition requested in `requestedTexts`:
 *       * If absent from `traditions` or `verdict === 'unaddressed'`, classify as `silent`.
 *       * Otherwise compute `forSum = Σ strength` over `{supports, affirms, answers}`
 *         and `againstSum = Σ strength` over `{contradicts, denies}`.
 *       * If `forSum > 0 && forSum > againstSum` → `supporting`.
 *       * Else if `againstSum > 0 && againstSum >= forSum` → `opposing`.
 *       * Else → `qualified` (addressed via `qualifies`, `partial`, or `mentions`).
 *   - `traditionAlignmentScore`:
 *       * Let `polarized = supporting.length + opposing.length`.
 *       * If `polarized === 0`, score is `0` (no directional split or alignment to measure).
 *       * Otherwise `Math.max(supporting.length, opposing.length) / polarized`, rounded to 3 decimals.
 *       * Strictly measures directional share across addressed traditions — NOT a measure of truth.
 *   - `strongestFor`: highest-strength passage among `{supports, affirms, answers}` (null if none).
 *   - `strongestAgainst`: highest-strength passage among `{contradicts, denies}` (null if none).
 */
export function buildWeighReasoning(params: {
  input: string;
  requestedTexts: readonly TextId[];
  traditions: readonly WeighTradition[];
  hasFigure: boolean;
  counterSearchTerms: readonly string[];
  counterSilentTraditions?: readonly TextId[];
}): WeighReasoning {
  const claimStructure = analyzeClaimStructure(params.input, params.hasFigure);
  const byText = new Map(params.traditions.map((t) => [t.textId, t]));

  const supporting: TextId[] = [];
  const opposing: TextId[] = [];
  const qualified: TextId[] = [];
  const silent: TextId[] = [];

  let strongestFor: WeighEvidence | null = null;
  let strongestAgainst: WeighEvidence | null = null;

  for (const textId of params.requestedTexts) {
    const tradition = byText.get(textId);
    if (!tradition || tradition.verdict === 'unaddressed' || tradition.evidence.length === 0) {
      silent.push(textId);
      continue;
    }

    let forSum = 0;
    let againstSum = 0;
    for (const item of tradition.evidence) {
      if (item.stance === 'supports' || item.stance === 'affirms' || item.stance === 'answers') {
        forSum += item.strength;
        if (!strongestFor || item.strength > strongestFor.strength) strongestFor = item;
      } else if (item.stance === 'contradicts' || item.stance === 'denies') {
        againstSum += item.strength;
        if (!strongestAgainst || item.strength > strongestAgainst.strength) strongestAgainst = item;
      }
    }

    if (forSum > 0 && forSum > againstSum) {
      supporting.push(textId);
    } else if (againstSum > 0 && againstSum >= forSum) {
      opposing.push(textId);
    } else {
      qualified.push(textId);
    }
  }

  const polarized = supporting.length + opposing.length;
  const traditionAlignmentScore =
    polarized > 0
      ? Math.round((Math.max(supporting.length, opposing.length) / polarized) * 1000) / 1000
      : 0;

  return {
    claimStructure,
    counterSearchTerms: [...params.counterSearchTerms],
    polarityVersion: POLARITY_VERSION,
    traditionAlignmentScore,
    traditionAlignment: {
      supporting,
      opposing,
      qualified,
      silent,
    },
    ...(params.counterSilentTraditions && params.counterSilentTraditions.length > 0
      ? { counterSilentTraditions: [...params.counterSilentTraditions] }
      : {}),
    strongestFor: strongestFor ? toAnchor(strongestFor) : null,
    strongestAgainst: strongestAgainst ? toAnchor(strongestAgainst) : null,
  };
}
