/**
 * Zero-prose Markdown exporters and handoff helpers for Cross-Examine and Compare.
 *
 * Strictly honors Ilm's core claim: only primary-source citations, text, scores,
 * verdicts, and explicit provenance — never generated commentary.
 */

import type { CrossExaminationResponse, Passage, TextId, WeighResponse } from '@ilm/shared';
import type { ComparisonResult } from '@/lib/api';
import { coverageEntries } from './briefCoverage';
import { getTextLabel, percent } from '@/lib/utils';
import { getSiteOrigin } from './site';

const VERDICT_RANK: Record<string, number> = {
  addressed: 0,
  partial: 1,
  unknown: 2,
  unaddressed: 3,
};

/**
 * Pick up to `max` top passage keys across corpora from a Cross-Examine result,
 * prioritising corpora judged `addressed`, then `partial`, then remaining hits.
 */
export function pickTopCrossExamineKeys(
  result: CrossExaminationResponse | null | undefined,
  max = 8
): string[] {
  if (!result) return [];
  const entries = Object.entries(result.resultsByCorpus)
    .filter(([, corpus]) => corpus && corpus.passages.length > 0)
    .sort(([, a], [, b]) => {
      const rankDiff = (VERDICT_RANK[a.verdict] ?? 9) - (VERDICT_RANK[b.verdict] ?? 9);
      if (rankDiff !== 0) return rankDiff;
      return (b.passages[0]?.score ?? 0) - (a.passages[0]?.score ?? 0);
    });

  const keys: string[] = [];
  for (const [, corpus] of entries) {
    const top = corpus.passages[0]?.passage.passageKey;
    if (top && !keys.includes(top)) {
      keys.push(top);
      if (keys.length >= max) break;
    }
  }
  return keys;
}

/** Export a Cross-Examine verdict matrix to clean Markdown (primary sources + provenance only). */
export function crossExamineToMarkdown(
  result: CrossExaminationResponse,
  shareUrl?: string
): string {
  const lines: string[] = [];
  lines.push(`# Cross-Examine: "${result.query}"`);
  lines.push('');
  lines.push(`- **Source:** \`${result.source}\``);
  if (shareUrl) lines.push(`- **Link:** ${shareUrl}`);
  lines.push('');
  lines.push('| Corpus | Verdict | Top Passage | Relevance |');
  lines.push('| --- | --- | --- | --- |');

  const populated = Object.entries(result.resultsByCorpus).filter(
    ([, c]) => c && c.passages.length > 0
  );

  for (const [textId, corpus] of populated) {
    const top = corpus.passages[0];
    const ref = `${top.passage.book} ${top.passage.chapter}:${top.passage.verse}`;
    lines.push(
      `| ${getTextLabel(textId as TextId)} | ${corpus.verdict} | ${ref} (\`${top.passage.passageKey}\`) | ${percent(top.score)} |`
    );
  }

  lines.push('');
  for (const [textId, corpus] of populated) {
    lines.push(`## ${getTextLabel(textId as TextId)} (${corpus.verdict})`);
    lines.push('');
    for (const hit of corpus.passages.slice(0, 3)) {
      const p = hit.passage;
      lines.push(`### ${p.book} ${p.chapter}:${p.verse} — ${percent(hit.score)}`);
      if (p.originalText) {
        lines.push(`> ${p.originalText}`);
        lines.push('>');
      }
      lines.push(`> ${p.translation}`);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

/** Export a brief: coverage for every corpus, evidence for populated ones, gaps. */
export function briefToMarkdown(
  result: CrossExaminationResponse,
  shareUrl?: string,
): string {
  const entries = coverageEntries(result);
  const lines: string[] = [];
  lines.push(`# Research brief: "${result.query}"`);
  lines.push('');
  lines.push(`- **Source:** \`${result.source}\``);
  if (shareUrl) lines.push(`- **Reproduce:** ${shareUrl}`);
  lines.push(
    `- **Coverage:** ${entries.length} traditions checked · ${entries.filter((entry) => entry.state === 'addressed').length} addressed · ${entries.filter((entry) => entry.state === 'partial').length} partial · ${entries.filter((entry) => entry.state === 'silent').length} silent · ${entries.filter((entry) => entry.state === 'unknown').length} unknown · ${entries.filter((entry) => entry.state === 'not_assessed').length} not assessed`,
  );
  lines.push('');

  lines.push('| Corpus | State | Reason | Source | Passages | Top passage | Relevance |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const { textId, corpus, state, reason, provenance, passageCount } of entries) {
    const top = corpus?.passages[0];
    lines.push(
      `| ${getTextLabel(textId as TextId)} | ${state} | ${reason} | ${provenance} | ${passageCount} | ${
        top ? `${top.passage.book} ${top.passage.chapter}:${top.passage.verse}` : '—'
      } | ${top ? percent(top.score) : '—'} |`,
    );
  }

  lines.push('');
  for (const { textId, corpus } of entries) {
    if (!corpus || corpus.passages.length === 0) continue;
    lines.push(`## ${getTextLabel(textId as TextId)} (${corpus.verdict})`);
    lines.push('');
    for (const hit of corpus.passages.slice(0, 3)) {
      const p = hit.passage;
      lines.push(`### ${p.book} ${p.chapter}:${p.verse} — ${percent(hit.score)}`);
      if (p.originalText) {
        lines.push(`> ${p.originalText}`);
        lines.push('>');
      }
      lines.push(`> ${p.translation}`);
      lines.push('');
    }
  }

  const gaps = entries.filter((entry) => entry.state === 'not_assessed' || entry.state === 'silent');
  if (gaps.length > 0) {
    lines.push('## Silent or not assessed');
    lines.push('');
    for (const { textId, state, reason, provenance } of gaps) {
      lines.push(`- ${getTextLabel(textId as TextId)}: ${state} (${reason}), provenance \`${provenance}\`; not a model-judged silence unless the reason is no_passages_returned.`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/** Export a side-by-side comparison to clean Markdown (passages + alignments + provenance only). */
export function comparisonToMarkdown(result: ComparisonResult, shareUrl?: string): string {
  const lines: string[] = [];
  const refs = result.passages.map((p) => `${p.book} ${p.chapter}:${p.verse}`);
  lines.push(`# Ilm Comparison: ${refs.join(' · ')}`);
  lines.push('');
  lines.push(
    `- **Scope:** ${result.metadata.textCount} corpora · ${result.metadata.totalVerses} passages · ${result.alignments.length} of ${result.metadata.totalPairs} pairs linked`
  );
  if (shareUrl) lines.push(`- **Link:** ${shareUrl}`);
  lines.push('');

  for (const p of result.passages) {
    lines.push(`## ${getTextLabel(p.textId)} — ${p.book} ${p.chapter}:${p.verse} (\`${p.passageKey}\`)`);
    lines.push('');
    if (p.originalText) {
      lines.push(`> ${p.originalText}`);
      lines.push('>');
    }
    lines.push(`> ${p.translation}`);
    lines.push('');
  }

  if (result.alignments.length > 0) {
    const byId = new Map(result.passages.map((p) => [p.id, p]));
    lines.push('## Detected Alignments');
    lines.push('');
    lines.push('| Passage A | Passage B | Type | Strength | Source |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const a of result.alignments) {
      const pa = byId.get(a.passageAId);
      const pb = byId.get(a.passageBId);
      const refA = pa ? `${pa.book} ${pa.chapter}:${pa.verse}` : a.passageAId;
      const refB = pb ? `${pb.book} ${pb.chapter}:${pb.verse}` : a.passageBId;
      const src = a.source ?? 'derived';
      lines.push(`| ${refA} | ${refB} | ${a.type.replace(/_/g, ' ')} | ${percent(a.strength)} | \`${src}\` |`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

/**
 * Export a weighing to Markdown: the input, each tradition's verdict, and the
 * passages with their stance and strength. Scripture is quoted verbatim; Ilm
 * adds no sentence of its own.
 */
export function weighToMarkdown(result: WeighResponse, shareUrl?: string): string {
  const lines: string[] = [];
  lines.push(`# Weigh: "${result.input}"`);
  lines.push('');
  lines.push(`- **Overall:** \`${result.overall}\``);
  lines.push(`- **Input kind:** ${result.inputKind.replace(/_/g, ' ')}`);
  lines.push(`- **Source:** \`${result.source}\``);
  if (shareUrl) lines.push(`- **Link:** ${shareUrl}`);
  lines.push('');

  for (const tradition of result.traditions) {
    lines.push(`## ${getTextLabel(tradition.textId)} (${tradition.verdict}, addressed ${percent(tradition.addressed)})`);
    lines.push('');
    lines.push('| Passage | Stance | Strength |');
    lines.push('| --- | --- | --- |');
    for (const item of tradition.evidence) {
      lines.push(`| ${item.reference} (\`${item.passageKey}\`) | ${item.stance} | ${percent(item.strength)} |`);
    }
    lines.push('');
    for (const item of tradition.evidence.slice(0, 3)) {
      if (item.originalText) {
        lines.push(`> ${item.originalText}`);
        lines.push('>');
      }
      lines.push(`> ${item.translation}`);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

/** Export passages as clean BibTeX entries for academic papers, LaTeX, Zotero, and Obsidian. */
export function passagesToBibtex(passages: Passage[], origin = getSiteOrigin()): string {
  const entries = passages.map((p) => {
    const citeKey = p.passageKey.replace(/[^a-zA-Z0-9]+/g, '_');
    const corpus = getTextLabel(p.textId);
    const ref = `${p.book} ${p.chapter}:${p.verse}`;
    const url = `${origin.replace(/\/+$/, '')}/en/passage/${p.passageKey.split(':').map(encodeURIComponent).join('/')}`;
    const note = p.translation.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, 240);
    return [
      `@misc{ilm_${citeKey},`,
      `  title = {${corpus}: ${ref}},`,
      `  howpublished = {\\url{${url}}},`,
      `  note = {${note}},`,
      `}`,
    ].join('\n');
  });
  return entries.join('\n\n') + (entries.length > 0 ? '\n' : '');
}
