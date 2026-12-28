import { describe, expect, it } from "vitest";
import type { CrossExaminationResponse } from "@ilm/shared";
import {
  coverageCounts,
  coverageEntries,
  coverageSummary,
} from "./briefCoverage";

const result = {
  query: "forgiveness of enemies",
  source: "jev",
  resultsByCorpus: {
    torah: { verdict: "addressed", passages: [] },
    quran: { verdict: "partial", passages: [] },
  },
} as unknown as CrossExaminationResponse;

describe("coverage", () => {
  it("keeps every text visible, including corpora with no candidates", () => {
    const entries = coverageEntries(result);
    expect(entries).toHaveLength(11);
    expect(entries.map((entry) => entry.textId)).toContain("talmud");
    expect(entries.find((entry) => entry.textId === "talmud")?.status).toBe(
      "not_assessed",
    );
    expect(entries.find((entry) => entry.textId === "torah")?.status).toBe(
      "addressed",
    );
  });

  it("counts assessed and unassessed corpora separately", () => {
    const counts = coverageCounts(result);
    expect(counts.addressed).toBe(1);
    expect(counts.partial).toBe(1);
    expect(counts.not_assessed).toBe(9);
    expect(coverageSummary(result).assessed).toBe(2);
  });
});
