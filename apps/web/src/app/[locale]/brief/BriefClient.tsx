"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  Printer,
  RefreshCw,
  Scale,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { CorpusVerdict, CrossExaminationResponse } from "@ilm/shared";
import { Empty, Page, PageHeader } from "@/components/Shell";
import { SourceBadge } from "@/components/SourceBadge";
import { CoverageMap } from "@/components/CoverageMap";
import { SaveButton } from "@/components/SaveButton";
import { api } from "@/lib/api";
import { briefToMarkdown, pickTopCrossExamineKeys } from "@/lib/share-export";
import { coverageEntries } from "@/lib/briefCoverage";
import { getTextChipClass, getTextDirection, getTextLabel } from "@/lib/utils";

const VERDICT_STYLE: Record<CorpusVerdict, string> = {
  addressed:
    "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  partial:
    "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  unaddressed: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  unknown: "border-line bg-panel text-fg-muted",
};

const VERDICT_KEY: Record<CorpusVerdict, string> = {
  addressed: "statusAddressed",
  partial: "statusPartial",
  unaddressed: "statusUnaddressed",
  unknown: "statusUnknown",
};

const STATE_KEY: Record<string, string> = {
  addressed: "stateAddressed",
  partial: "statePartial",
  silent: "stateSilent",
  unknown: "stateUnknown",
  not_assessed: "stateNotAssessed",
};

const PROVENANCE_KEY = {
  jev: "provenanceJev",
  laya: "provenanceLaya",
  derived: "provenanceDerived",
} as const;

export function BriefClient() {
  const t = useTranslations("brief");
  const searchParams = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const [result, setResult] = useState<CrossExaminationResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(query));
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setCopied(false);
    setCopyError("");
    api
      .crossExamine(query)
      .then(
        (next) => {
          if (!cancelled) setResult(next);
        },
        () => {
          if (!cancelled) setError(t("failed"));
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, t]);

  const entries = useMemo(() => coverageEntries(result), [result]);
  const topKeys = useMemo(
    () => (result ? pickTopCrossExamineKeys(result, 8) : []),
    [result],
  );
  const compareHref =
    topKeys.length >= 2
      ? `/compare?keys=${topKeys.map((key) => encodeURIComponent(key)).join(",")}`
      : null;
  const shareUrl =
    query && typeof window !== "undefined" ? window.location.href : "";
  const markdown = useMemo(
    () => (result ? briefToMarkdown(result, shareUrl) : ""),
    [result, shareUrl],
  );

  async function copyMarkdown() {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setCopyError("");
    } catch {
      setCopyError(t("copyFailed"));
    }
  }

  if (!query) {
    return (
      <Page wide>
        <PageHeader title={t("title")} description={t("intro")} />
        <Empty icon={FileText} title={t("empty")}>
          <Link href="/ask" className="text-accent underline">
            {t("openAsk")}
          </Link>
        </Empty>
      </Page>
    );
  }

  return (
    <Page wide>
      <PageHeader
        title={t("title")}
        description={t("intro")}
        action={
          <Link
            href={`/ask?q=${encodeURIComponent(query)}`}
            className="btn btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t("openAsk")}
          </Link>
        }
      />

      {loading ? (
        <div className="space-y-4" aria-live="polite" aria-busy="true">
          <div className="h-24 animate-pulse rounded-2xl border border-line bg-panel" />
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-xl border border-line bg-panel"
              />
            ))}
          </div>
        </div>
      ) : error ? (
        <p className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
          {error}
        </p>
      ) : result ? (
        <div className="space-y-8">
          <section className="rounded-2xl border border-line bg-panel/40 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wider text-fg-faint">
                  {t("source")}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <SourceBadge source={result.source} />
                  <span className="text-sm text-fg-muted">
                    {t("generated")}
                  </span>
                </div>
                <p className="mt-2 text-sm text-fg-muted">“{result.query}”</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyMarkdown()}
                  className="btn btn-secondary"
                >
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                  {copied ? t("copied") : t("copyMarkdown")}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-secondary"
                >
                  <Printer className="h-4 w-4" aria-hidden />
                  {t("print")}
                </button>
                {compareHref ? (
                  <Link href={compareHref} className="btn btn-primary">
                    <Scale className="h-4 w-4" aria-hidden />
                    {t("compareTop")}
                  </Link>
                ) : null}
              </div>
            </div>
            {copyError ? (
              <p className="mt-2 text-xs text-red-700 dark:text-red-300">
                {copyError}
              </p>
            ) : null}
            <div className="mt-5">
              <CoverageMap result={result} />
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold">{t("evidence")}</h2>
            {entries.filter(
              (entry) => entry.corpus && entry.corpus.passages.length > 0,
            ).length === 0 ? (
              <p className="text-sm text-fg-muted">{t("noEvidence")}</p>
            ) : (
              <div className="space-y-6">
                {entries.flatMap(({ textId, corpus }) => {
                  if (!corpus || corpus.passages.length === 0) return [];
                  return [
                    <section
                      key={textId}
                      id={`evidence-${textId}`}
                      className="scroll-mt-24 rounded-2xl border border-line p-4"
                    >
                      <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className={getTextChipClass(textId)}>
                          {getTextLabel(textId)}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${VERDICT_STYLE[corpus.verdict]}`}
                        >
                          {t(VERDICT_KEY[corpus.verdict])}
                        </span>
                        <span className="text-xs text-fg-muted">
                          {t("passages", { count: corpus.passages.length })}
                        </span>
                      </div>
                      <ol className="space-y-3">
                        {corpus.passages.slice(0, 3).map((hit) => {
                          const p = hit.passage;
                          return (
                            <li
                              key={p.passageKey}
                              className="rounded-xl border border-line bg-bg p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <Link
                                  href={`/passage/${p.passageKey.split(":").map(encodeURIComponent).join("/")}`}
                                  className="text-sm font-medium underline decoration-line underline-offset-2 hover:decoration-accent"
                                >
                                  {p.book} {p.chapter}:{p.verse}
                                </Link>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-fg-muted">
                                    {t("passages", { count: 1 })} ·{" "}
                                    {Math.round(hit.score)}
                                  </span>
                                  <SaveButton passageKey={p.passageKey} />
                                </div>
                              </div>
                              {p.originalText ? (
                                <blockquote
                                  dir={getTextDirection(p.textId)}
                                  className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-fg"
                                >
                                  {p.originalText}
                                </blockquote>
                              ) : null}
                              <blockquote className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-fg-muted">
                                {p.translation}
                              </blockquote>
                            </li>
                          );
                        })}
                      </ol>
                    </section>,
                  ];
                })}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold">{t("notAnswered")}</h2>
            <div className="rounded-2xl border border-line bg-panel/40 p-4">
              <p className="text-sm text-fg-muted">{t("note")}</p>
              <ul className="mt-3 space-y-1 text-sm">
                {entries
                  .filter(
                    (entry) =>
                      entry.state === "not_assessed" || entry.state === "silent",
                  )
                  .map((entry) => (
                    <li key={entry.textId} className="text-fg-muted">
                      {getTextLabel(entry.textId)} —{" "}
                      <span className="text-fg-faint">
                        {t(STATE_KEY[entry.state])}
                      </span>
                      <code className="mx-1 rounded border border-line/70 px-1 py-0.5 font-mono text-[10px]">
                        {entry.reason}
                      </code>
                      <span className="text-fg-faint">
                        {t(PROVENANCE_KEY[entry.provenance])}
                      </span>
                      .{" "}
                      {entry.state === "not_assessed"
                        ? t("notAssessedHint")
                        : t("noCandidatesHint")}
                    </li>
                  ))}
              </ul>
              <p className="mt-3 text-xs text-fg-faint">
                {t("notAnsweredSummary", {
                  count: entries.filter(
                    (entry) =>
                      entry.state === "not_assessed" || entry.state === "silent",
                  ).length,
                  total: entries.length,
                })}
              </p>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold">{t("readNext")}</h2>
            <div className="flex flex-wrap gap-2">
              {compareHref ? (
                <Link href={compareHref} className="btn btn-secondary">
                  <Scale className="h-4 w-4" aria-hidden />
                  {t("compareTop")}
                </Link>
              ) : null}
              <Link
                href={`/ask?q=${encodeURIComponent(query)}`}
                className="btn btn-secondary"
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
                {t("reproduce")}
              </Link>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-sm font-semibold">{t("provenance")}</h2>
            <div className="rounded-2xl border border-line bg-panel/40 p-4 text-sm text-fg-muted">
              <p>
                <span className="font-medium text-fg">{t("source")}:</span>{" "}
                {result.source}
              </p>
              <p className="mt-2">
                <span className="font-medium text-fg">{t("query")}:</span>{" "}
                {result.query}
              </p>
              <p className="mt-2 break-all text-xs text-fg-faint">
                {shareUrl || "/brief"}
              </p>
            </div>
          </section>
        </div>
      ) : null}
    </Page>
  );
}
