"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import type { CrossExaminationResponse } from "@ilm/shared";
import {
  coverageCounts,
  coverageEntries,
  type CoverageReason,
  type CoverageState,
  type Provenance,
} from "@/lib/briefCoverage";
import { cn, getTextChipClass, getTextLabel } from "@/lib/utils";

const STATE_KEY: Record<CoverageState, string> = {
  addressed: "stateAddressed",
  partial: "statePartial",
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

const PROVENANCE_KEY: Record<Provenance, string> = {
  jev: "provenanceJev",
  laya: "provenanceLaya",
  derived: "provenanceDerived",
};

const STATE_STYLE: Record<CoverageState, string> = {
  addressed:
    "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial:
    "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  silent: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  unknown: "border-line bg-panel text-fg-muted",
  not_assessed: "border-line bg-panel text-fg-faint",
};

export function CoverageStrip({ result }: { result: CrossExaminationResponse }) {
  const t = useTranslations("brief");
  const locale = useLocale();
  const entries = coverageEntries(result);
  const counts = coverageCounts(result);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const briefHref = `/${locale}/brief?q=${encodeURIComponent(result.query)}`;

  return (
    <section id="coverage-strip" className="mt-3 rounded-xl border border-line bg-bg/60">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <p
          aria-live="polite"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted tabular-nums"
        >
          {t("coverageStrip", {
            total: entries.length,
            addressed: counts.addressed,
            partial: counts.partial,
            silent: counts.silent,
            unknown: counts.unknown,
            notAssessed: counts.not_assessed,
          })}
        </p>
        <button
          type="button"
          aria-expanded={detailsOpen}
          aria-controls="coverage-strip-details"
          onClick={() => setDetailsOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-xs font-medium text-fg-muted transition-colors hover:bg-panel hover:text-fg"
        >
          {detailsOpen ? t("hideCoverage") : t("showCoverage")}
          <ChevronDown
            className={cn("h-3.5 w-3.5 transition-transform", detailsOpen && "rotate-180")}
            aria-hidden
          />
        </button>
      </div>

      <div
        id="coverage-strip-details"
        hidden={!detailsOpen}
        className="border-t border-line/70 px-3 pb-3"
      >
        <ul className="divide-y divide-line/70">
          {entries.map((entry) => {
            const open = openId === entry.textId;
            const evidenceHref =
              entry.corpus && entry.passageCount > 0
                ? `${briefHref}#evidence-${entry.textId}`
                : briefHref;
            return (
              <li key={entry.textId} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`coverage-row-${entry.textId}`}
                    onClick={() => setOpenId(current => (current === entry.textId ? null : entry.textId))}
                    className="inline-flex flex-wrap items-center gap-2 text-start text-xs font-medium text-fg"
                  >
                    <span className={getTextChipClass(entry.textId)}>
                      {getTextLabel(entry.textId)}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        STATE_STYLE[entry.state],
                      )}
                    >
                      {t(STATE_KEY[entry.state])}
                    </span>
                    <code className="rounded border border-line/70 px-1.5 py-0.5 font-mono text-[10px] text-fg-faint">
                      {entry.reason}
                    </code>
                    <span className="text-fg-faint">
                      {t(PROVENANCE_KEY[entry.provenance])}
                    </span>
                    <span className="tabular-nums text-fg-muted">
                      {t("passages", { count: entry.passageCount })}
                    </span>
                  </button>
                  <Link
                    href={evidenceHref}
                    className="text-xs font-medium text-accent underline-offset-2 hover:underline"
                  >
                    {entry.corpus && entry.passageCount > 0
                      ? t("openEvidence")
                      : t("openBrief")}
                  </Link>
                </div>

                <div
                  id={`coverage-row-${entry.textId}`}
                  hidden={!open}
                  className="mt-2 rounded-lg border border-line/70 bg-bg/70 p-2.5 text-xs text-fg-muted"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      {t("reasonLabel")}:{" "}
                      <code className="font-mono text-[10px] text-fg">
                        {entry.reason}
                      </code>{" "}
                      — {t(REASON_KEY[entry.reason])}
                    </span>
                    <span>
                      {t("provenanceLabel")}:{" "}
                      <span className="text-fg">
                        {t(PROVENANCE_KEY[entry.provenance])}
                      </span>
                    </span>
                    <span>
                      {t("passageCount", { count: entry.passageCount })}
                    </span>
                  </div>
                  <Link
                    href={briefHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-accent underline-offset-2 hover:underline"
                  >
                    {t("openFullBrief")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2">
          <p className="text-[11px] text-fg-faint">{t("coverageNote")}</p>
          <Link
            href={briefHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-medium text-accent underline-offset-2 hover:underline"
          >
            {t("openFullBrief")}
          </Link>
        </div>
      </div>
    </section>
  );
}