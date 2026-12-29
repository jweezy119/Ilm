import { describe, expect, it } from "vitest";
import type { CrossExaminationResponse, Passage, SearchResult } from "@ilm/shared";
import {
  coverageCounts,
  coverageEntries,
  coverageSummary,
} from "./briefCoverage";

const passage = {
  passageKey: "quran:1:1",
  book: "Quran",
  chapter: 1,
  verse: 1,
  translation: "test",
} as Passage;

const hit = (score: number): SearchResult => ({ passage, score }) as SearchResult;

const result = {
  query: "forgiveness of enemies",
  source: "laya",
  resultsByCorpus: {
    quran: { verdict: "addressed", source: "jev", passages: [hit(1)] },
    torah: { verdict: "unaddressed", source: "laya", passages: [hit(0.1)] },
    talmud: { verdict: "unknown", passages: [hit(0.2)] },
    gita: { verdict: "unaddressed", source: "derived", passages: [] },
  },
} as unknown as CrossExaminationResponse;

describe("coverage", () => {
  it("keeps every text visible, including corpora with no candidates", () => {
    const entries = coverageEntries(result);
    expect(entries).toHaveLength(11);
    expect(entries.map((entry) => entry.textId)).toContain("talmud");
    expect(entries.find((entry) => entry.textId === "talmud")?.state).toBe("unknown");
    expect(entries.find((entry) => entry.textId === "torah")?.state).toBe("unknown");
    expect(entries.find((entry) => entry.textId === "gita")?.state).toBe("silent");
    expect(entries.find((entry) => entry.textId === "quran")?.state).toBe("addressed");
  });

  it("classifies reasons and provenance per row", () => {
    const byText = new Map(coverageEntries(result).map((entry) => [entry.textId, entry]));
    expect(byText.get("quran")).toMatchObject({
      state: "addressed",
      reason: "judge_decisive",
      provenance: "jev",
    });
    expect(byText.get("torah")).toMatchObject({
      state: "unknown",
      reason: "judge_non_decisive",
      provenance: "laya",
    });
    expect(byText.get("gita")).toMatchObject({
      state: "silent",
      reason: "no_passages_returned",
      provenance: "derived",
      passageCount: 0,
    });
    expect(byText.get("talmud")).toMatchObject({
      state: "unknown",
      reason: "judge_non_decisive",
      passageCount: 1,
    });
  });

  it("sums to 11 and keeps not_assessed distinct", () => {
    const counts = coverageCounts(result);
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(11);
    expect(counts.addressed).toBe(1);
    expect(counts.partial).toBe(0);
    expect(counts.silent).toBe(1);
    expect(counts.unknown).toBe(2);
    expect(counts.not_assessed).toBe(7);
    expect(coverageSummary(result).assessed).toBe(1);
  });

  it("treats a null result as 11 not-assessed traditions", () => {
    const entries = coverageEntries(null);
    expect(entries).toHaveLength(11);
    expect(entries.every((entry) => entry.state === "not_assessed")).toBe(true);
    expect(Object.values(coverageCounts(null)).reduce((a, b) => a + b, 0)).toBe(11);
  });

  it("keeps silent only for zero passages and unknown only for populated rows", () => {
    for (const entry of coverageEntries(result)) {
      if (entry.state === "silent") expect(entry.passageCount).toBe(0);
      if (entry.state === "unknown") expect(entry.passageCount).toBeGreaterThan(0);
      if (entry.state === "not_assessed") expect(entry.passageCount).toBe(0);
    }
  });
});