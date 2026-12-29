"use client";

import { useTranslations } from "next-intl";
import { cn, getTextChipClass, getTextLabel } from "@/lib/utils";
import {
  coverageCounts,
  coverageEntries,
  type CoverageReason,
  type CoverageState,
} from "@/lib/briefCoverage";
import type { CrossExaminationResponse } from "@ilm/shared";

const STATUS_STYLE: Record<CoverageState, string> = {
  addressed:
    "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial:
    "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  silent: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  unknown: "border-line bg-panel text-fg-muted",
  not_assessed: "border-line bg-panel text-fg-faint",
};

const STATUS_KEY: Record<CoverageState, string> = {
  addressed: "statusAddressed",
  partial: "statusPartial",
  silent: "stateSilent",
  unknown: "stateUnknown",
  not_assessed: "stateNotAssessed",
};

const REASON_KEY: Record<CoverageReason, string> = {
  judge_decisive: "reasonJudgeDecisive",
  no_passages_returned: "reasonNoPassagesReturned",
  no_relevant_passages: "reasonNoRelevantPassages",
  judge_non_decisive: "reasonJudgeNonDecisive",
  judge_error: "reasonJudgeError",
  budget_exhausted: "reasonBudgetExhausted",
  timeout: "reasonTimeout",
  policy_skipped: "reasonPolicySkipped",
  busy: "reasonBusy",
};

const PROVENANCE_KEY = {
  jev: "provenanceJev",
  laya: "provenanceLaya",
  derived: "provenanceDerived",
} as const;

export function CoverageMap({ result }: { result: CrossExaminationResponse }) {
  const t = useTranslations("brief");
  const entries = coverageEntries(result);
  const counts = coverageCounts(result);

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{t("coverage")}</h2>
          <p className="mt-1 text-xs text-fg-muted">
            {t("coverageSummary", {
              total: entries.length,
              addressed: counts.addressed,
              partial: counts.partial,
              silent: counts.silent,
              unknown: counts.unknown,
              notAssessed: counts.not_assessed,
            })}
          </p>
        </div>
        <div
          className="flex h-2 min-w-48 overflow-hidden rounded-full border border-line"
          aria-label={t("coverageLegend")}
        >
          <span
            className="bg-emerald-500"
            style={{ width: `${(counts.addressed / entries.length) * 100}%` }}
            title={t("statusAddressed")}
          />
          <span
            className="bg-amber-400"
            style={{ width: `${(counts.partial / entries.length) * 100}%` }}
            title={t("statusPartial")}
          />
          <span
            className="bg-red-400"
            style={{ width: `${(counts.silent / entries.length) * 100}%` }}
            title={t("stateSilent")}
          />
          <span
            className="bg-fg-faint/40"
            style={{ width: `${(counts.unknown / entries.length) * 100}%` }}
            title={t("statusUnknown")}
          />
          <span
            className="bg-line"
            style={{
              width: `${(counts.not_assessed / entries.length) * 100}%`,
            }}
            title={t("statusNotAssessed")}
          />
        </div>
      </div>

      <ol className="grid gap-2">
        {entries.map((entry) => {
          const top = entry.corpus?.passages[0];
          if (!entry.corpus || entry.passageCount === 0) {
            return (
              <li key={entry.textId}>
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
                  title={t(REASON_KEY[entry.reason])}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={getTextChipClass(entry.textId)}>
                      {getTextLabel(entry.textId)}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        STATUS_STYLE[entry.state],
                      )}
                    >
                      {t(STATUS_KEY[entry.state])}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <code className="font-mono text-[10px] text-fg-faint">
                      {entry.reason}
                    </code>
                    <span>{t(PROVENANCE_KEY[entry.provenance])}</span>
                    <span>{t("noCandidates")}</span>
                  </span>
                </div>
              </li>
            );
          }

          return (
            <li key={entry.textId}>
              <a
                href={`#evidence-${entry.textId}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 transition-colors hover:bg-panel"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className={getTextChipClass(entry.textId)}>
                    {getTextLabel(entry.textId)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                      STATUS_STYLE[entry.state],
                    )}
                  >
                    {t(STATUS_KEY[entry.state])}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                  <code className="font-mono text-[10px] text-fg-faint">
                    {entry.reason}
                  </code>
                  <span>{t(PROVENANCE_KEY[entry.provenance])}</span>
                  <span>{t("passages", { count: entry.passageCount })}</span>
                  <span className="font-mono text-[11px] text-fg-faint">
                    {top?.passage.book} {top?.passage.chapter}:{top?.passage.verse}
                  </span>
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
