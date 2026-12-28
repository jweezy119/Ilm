import type {
  CorpusVerdict,
  CrossExaminationResponse,
  TextId,
} from "@ilm/shared";
import { TEXT_IDS } from "./utils";

export type CoverageStatus = CorpusVerdict | "not_assessed";

export interface CoverageEntry {
  textId: TextId;
  corpus: CrossExaminationResponse["resultsByCorpus"][TextId] | undefined;
  status: CoverageStatus;
}

const STATUS_ORDER: CoverageStatus[] = [
  "addressed",
  "partial",
  "unaddressed",
  "unknown",
  "not_assessed",
];

export function coverageEntries(
  result: CrossExaminationResponse | null | undefined,
): CoverageEntry[] {
  if (!result) return [];
  return TEXT_IDS.map((textId) => {
    const corpus = result.resultsByCorpus[textId];
    return {
      textId,
      corpus,
      status: corpus?.verdict ?? "not_assessed",
    };
  });
}

export function coverageCounts(
  result: CrossExaminationResponse | null | undefined,
): Record<CoverageStatus, number> {
  const counts: Record<CoverageStatus, number> = {
    addressed: 0,
    partial: 0,
    unaddressed: 0,
    unknown: 0,
    not_assessed: 0,
  };
  for (const entry of coverageEntries(result)) counts[entry.status] += 1;
  return counts;
}

export function coverageSummary(
  result: CrossExaminationResponse | null | undefined,
) {
  const entries = coverageEntries(result);
  const counts = coverageCounts(result);
  const assessed = entries.length - counts.not_assessed;
  return {
    entries,
    counts,
    total: entries.length,
    assessed,
    notAssessed: counts.not_assessed,
    byStatus: STATUS_ORDER.map((status) => ({ status, count: counts[status] })),
  };
}
