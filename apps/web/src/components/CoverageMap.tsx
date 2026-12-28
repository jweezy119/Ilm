"use client";

import { useTranslations } from "next-intl";
import { cn, getTextChipClass, getTextLabel } from "@/lib/utils";
import { coverageEntries, type CoverageStatus } from "@/lib/briefCoverage";
import type { CrossExaminationResponse, TextId } from "@ilm/shared";

const STATUS_STYLE: Record<CoverageStatus, string> = {
  addressed:
    "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial:
    "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  unaddressed: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  unknown: "border-line bg-panel text-fg-muted",
  not_assessed: "border-line bg-panel text-fg-faint",
};

const STATUS_KEY: Record<CoverageStatus, string> = {
  addressed: "statusAddressed",
  partial: "statusPartial",
  unaddressed: "statusUnaddressed",
  unknown: "statusUnknown",
  not_assessed: "statusNotAssessed",
};

export function CoverageMap({ result }: { result: CrossExaminationResponse }) {
  const t = useTranslations("brief");
  const entries = coverageEntries(result);
  const counts = entries.reduce<Record<CoverageStatus, number>>(
    (acc, entry) => {
      acc[entry.status] += 1;
      return acc;
    },
    { addressed: 0, partial: 0, unaddressed: 0, unknown: 0, not_assessed: 0 },
  );
  const assessed = entries.length - counts.not_assessed;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">{t("coverage")}</h2>
          <p className="mt-1 text-xs text-fg-muted">
            {t("scopeSummary", {
              assessed,
              total: entries.length,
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
            style={{ width: `${(counts.unaddressed / entries.length) * 100}%` }}
            title={t("statusUnaddressed")}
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
        {entries.map(({ textId, corpus, status }) => {
          if (!corpus || corpus.passages.length === 0) {
            return (
              <li key={textId}>
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
                  title={t("noCandidatesHint")}
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={getTextChipClass(textId as TextId)}>
                      {getTextLabel(textId as TextId)}
                    </span>
                    <span
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                        STATUS_STYLE[status],
                      )}
                    >
                      {t(STATUS_KEY[status])}
                    </span>
                  </span>
                  <span className="text-xs text-fg-muted">
                    {t("noCandidates")}
                  </span>
                </div>
              </li>
            );
          }

          const top = corpus.passages[0];
          return (
            <li key={textId}>
              <a
                href={`#evidence-${textId}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 transition-colors hover:bg-panel"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className={getTextChipClass(textId as TextId)}>
                    {getTextLabel(textId as TextId)}
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                      STATUS_STYLE[status],
                    )}
                  >
                    {t(STATUS_KEY[status])}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                  <span>
                    {t("passages", { count: corpus.passages.length })}
                  </span>
                  <span className="font-mono text-[11px] text-fg-faint">
                    {top.passage.book} {top.passage.chapter}:{top.passage.verse}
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
