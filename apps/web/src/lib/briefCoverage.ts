import type { CrossExaminationResponse, Passage, ScoreSource, TextId } from "@ilm/shared";
import { TEXT_IDS } from "./utils";

export type CoverageState = "addressed" | "partial" | "silent" | "unknown" | "not_assessed";
export type CoverageReason =
  | "judge_decisive"
  | "no_passages_returned"
  | "no_relevant_passages"
  | "judge_non_decisive"
  | "judge_error"
  | "budget_exhausted"
  | "timeout"
  | "policy_skipped"
  | "busy";
export type Provenance = "jev" | "laya" | "derived";

export interface CoverageEntry {
  textId: TextId;
  corpus: CrossExaminationResponse["resultsByCorpus"][TextId] | undefined;
  state: CoverageState;
  /** Kept as an alias for callers written before the taxonomy rename. */
  status: CoverageState;
  reason: CoverageReason;
  provenance: Provenance;
  passageCount: number;
  topPassage?: Passage;
}

const STATE_ORDER: CoverageState[] = [
  "addressed",
  "partial",
  "silent",
  "unknown",
  "not_assessed",
];

function provenanceFor(source: ScoreSource | string | undefined): Provenance {
  return source === "jev" || source === "laya" ? source : "derived";
}

function classify(
  textId: TextId,
  corpus: CrossExaminationResponse["resultsByCorpus"][TextId] | undefined,
  provenance: Provenance,
): CoverageEntry {
  const passageCount = corpus?.passages.length ?? 0;
  const base = {
    textId,
    corpus,
    provenance,
    passageCount,
    topPassage: corpus?.passages[0]?.passage,
  };

  if (!corpus || passageCount === 0) {
    // A silent corpus has no judgeable passages. The reason distinguishes an
    // empty retrieval from a retrieval that returned candidates but none that
    // cleared the relevance floor; both are honest silence, not a judge error.
    const silentReason = (corpus as { silentReason?: CoverageReason } | undefined)?.silentReason;
    if (corpus?.verdict === "unaddressed") {
      return {
        ...base,
        state: "silent",
        reason: silentReason === "no_relevant_passages" ? "no_relevant_passages" : "no_passages_returned",
        status: "silent",
      };
    }
    // No candidates is not a model verdict. It is explicitly not assessed.
    return { ...base, state: "not_assessed", reason: "policy_skipped", status: "not_assessed" };
  }

  switch (corpus.verdict) {
    case "addressed":
      return { ...base, state: "addressed", reason: "judge_decisive", status: "addressed" };
    case "partial":
      return { ...base, state: "partial", reason: "judge_decisive", status: "partial" };
    case "unaddressed":
      // A decisive negative with passages is still not one of the five
      // affirmative states; expose it as unknown/non-decisive rather than
      // silently calling it "silent" (which is reserved for zero passages).
      return { ...base, state: "unknown", reason: "judge_non_decisive", status: "unknown" };
    case "unknown":
      return {
        ...base,
        state: "unknown",
        reason: provenance === "derived" ? "judge_error" : "judge_non_decisive",
        status: "unknown",
      };
    default:
      return { ...base, state: "unknown", reason: "judge_non_decisive", status: "unknown" };
  }
}

export function coverageEntries(
  result: CrossExaminationResponse | null | undefined,
): CoverageEntry[] {
  return TEXT_IDS.map((textId) => {
    if (!result) {
      return {
        textId,
        corpus: undefined,
        state: "not_assessed",
        reason: "policy_skipped",
        provenance: "derived",
        passageCount: 0,
        status: "not_assessed",
      };
    }
    const corpus = result.resultsByCorpus[textId];
    const rowSource = (corpus as { source?: ScoreSource } | undefined)?.source;
    const passageSource = (corpus?.passages[0] as { source?: ScoreSource } | undefined)?.source;
    return classify(
      textId,
      corpus,
      provenanceFor(rowSource ?? passageSource ?? result.source),
    );
  });
}

export function coverageCounts(
  result: CrossExaminationResponse | null | undefined,
): Record<CoverageState, number> {
  const counts: Record<CoverageState, number> = {
    addressed: 0,
    partial: 0,
    silent: 0,
    unknown: 0,
    not_assessed: 0,
  };
  for (const entry of coverageEntries(result)) counts[entry.state] += 1;
  return counts;
}

export function coverageSummary(
  result: CrossExaminationResponse | null | undefined,
) {
  const entries = coverageEntries(result);
  const counts = coverageCounts(result);
  return {
    entries,
    counts,
    total: entries.length,
    checked: entries.length,
    assessed: counts.addressed + counts.partial,
    silent: counts.silent,
    unknown: counts.unknown,
    notAssessed: counts.not_assessed,
    byStatus: STATE_ORDER.map((state) => ({ state, count: counts[state] })),
  };
}