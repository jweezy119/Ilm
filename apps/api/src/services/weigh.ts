/**
 * Weigh an input against the corpora.
 *
 * A reader types a statement or a question and Ilm reports, per tradition, what
 * the passages do to it: support, contradict, qualify, answer, or nothing at all.
 * The output is a closed vocabulary plus numbers and verbatim passage text; no
 * sentence is written by Ilm or by the model.
 *
 * The shape deliberately mirrors `cross-examine.ts`: one corpus-level Noul per
 * tradition (silence must stay distinguishable from disagreement), per-passage
 * questions batched into ONE judge request, and a deterministic fallback whose
 * verdict never claims more than literal overlap can support.
 */

import {
  Passage,
  SearchQuery,
  TextId,
  TextIdSchema,
  CorpusVerdict,
  ScoreSource,
  WeighEvidence,
  WeighInputKind,
  WeighOverall,
  WeighPassageStance,
  WeighResponse,
  WeighTradition,
} from '@ilm/shared';
import { searchPassages } from './search';
import { askJev, clamp01, passageView, significantTerms, verdictFromSilence } from './typesafe';
import type { JevQuestion } from './typesafe-client';
import { rememberQueryJudgments } from './brain';

const TEXT_IDS = TextIdSchema.options;
const DEFAULT_TEXTS = 3;
/** Three simultaneous corpus searches: enough speed, inside pgbouncer's pool. */
const SEARCH_WORKERS = 3;

/**
 * Rubric levels per input kind.
 *
 * One `score` per passage rather than a separate stance and strength question:
 * the ordered levels already encode the stance, and the probability-weighted
 * position is the strength. Two questions per passage would double the batch.
 */
const LEVELS: Record<WeighInputKind, string[]> = {
  statement: [
    'Contradicts the statement',
    'Unrelated to the statement',
    'Mentions the topic but neither supports nor contradicts it',
    'Supports the statement',
    'Directly supports the statement',
  ],
  yes_no_question: [
    'Answers no',
    'Unrelated to the question',
    'Touches the topic but does not settle it',
    'Answers yes',
  ],
  open_question: [
    'Unrelated to the question',
    'Touches the topic without answering it',
    'Partially answers the question',
    'Answers the question directly',
  ],
};

const KIND_CRITERIA = {
  statement: 'A claim the reader wants checked against the texts',
  yes_no_question: 'A question that can be answered yes or no',
  open_question: 'A question that asks what, why, who, or how',
};

interface ScoredStance {
  stance: WeighPassageStance;
  strength: number;
}

/** Turn a rubric position into a closed-set stance and a 0-1 strength. */
export function stanceFromScore(kind: WeighInputKind, value: number): ScoredStance {
  const v = Math.min(Math.max(value, 0), LEVELS[kind].length);

  /*
   * Boundaries sit halfway between rubric levels, not at the level index.
   *
   * The expected position is continuous: a model that means "unrelated" (level
   * 1) can return 0.9. Treating everything below 1 as contradiction turned that
   * into opposition, so a passage that simply was not on the subject read as
   * disagreeing with it.
   */
  if (kind === 'statement') {
    if (v < 0.5) return { stance: 'contradicts', strength: clamp01((2 - v) / 2) };
    if (v < 1.5) return { stance: 'unrelated', strength: 0 };
    if (v < 2.5) return { stance: 'mentions', strength: 0 };
    if (v < 3.5) return { stance: 'qualifies', strength: clamp01(v - 2.5) };
    return { stance: 'supports', strength: clamp01((v - 2) / 2) };
  }

  if (kind === 'yes_no_question') {
    if (v < 0.5) return { stance: 'denies', strength: clamp01((2 - v) / 2) };
    if (v < 1.5) return { stance: 'unrelated', strength: 0 };
    if (v < 2.5) return { stance: 'qualifies', strength: clamp01(v - 1.5) };
    return { stance: 'affirms', strength: clamp01((v - 1) / 2) };
  }

  if (v < 0.5) return { stance: 'unrelated', strength: 0 };
  if (v < 2) return { stance: 'partial', strength: clamp01(v / 2) };
  return { stance: 'answers', strength: clamp01(v / 3) };
}

/** Cheap classification used when no judge answers. */
export function localInputKind(input: string): WeighInputKind {
  const q = input.trim().toLowerCase();
  if (!q.endsWith('?')) return 'statement';
  return /^(is|are|was|were|does|do|did|can|could|should|would|will|has|have|had|may|must)\b/.test(q)
    ? 'yes_no_question'
    : 'open_question';
}

async function classifyInput(input: string): Promise<{ kind: WeighInputKind; source: ScoreSource }> {
  const result = await askJev({ input }, [
    {
      kind: 'choice',
      id: 'kind',
      instructions: 'What kind of input is this?',
      criteria: KIND_CRITERIA,
    },
  ]);

  const choice = result?.answers.kind?.choice;
  if (choice === 'statement' || choice === 'yes_no_question' || choice === 'open_question') {
    return { kind: choice, source: result?.source ?? 'derived' };
  }
  return { kind: localInputKind(input), source: 'derived' };
}

/** Top candidates per tradition, hydrated, with a bounded search fan-out. */
async function retrieve(
  input: string,
  texts: TextId[],
  perText: number
): Promise<Partial<Record<TextId, Passage[]>>> {
  const out: Partial<Record<TextId, Passage[]>> = {};
  const queue = [...texts];

  const worker = async () => {
    for (;;) {
      const textId = queue.shift();
      if (!textId) return;

      /*
       * The search service, not the raw full-text pass.
       *
       * The Postgres engine matches every term with AND semantics, so a full
       * sentence like "Forgiving others is required" finds nothing even when
       * the corpus is full of forgiveness passages. searchPassages already has
       * the relaxed pass for exactly that case. Intent is supplied and semantic
       * re-ranking is off, so this costs no judge calls.
       */
      const query: SearchQuery = {
        query: input,
        intent: 'thematic_study',
        limit: perText,
        offset: 0,
        includeScores: false,
        semantic: false,
        expand: false,
        filters: { texts: [textId] },
      };

      const result = await searchPassages(query);
      out[textId] = result.results.map((r) => r.passage);
    }
  };

  await Promise.all(Array.from({ length: Math.min(SEARCH_WORKERS, texts.length) }, worker));

  /*
   * A whole sentence is often too narrow for full-text search: the Postgres
   * engine ANDs its terms, and the relaxed pass compares the sentence as one
   * trigram string, so "Forgiving others is required" matched nothing while
   * "forgiveness" matched 49 passages. For traditions the sentence missed, find
   * candidates by the input's significant terms instead, one query per term
   * across all of them, and rank by how many terms each passage matched.
   */
  const missing = texts.filter((textId) => (out[textId]?.length ?? 0) === 0);
  if (missing.length > 0) {
    const terms = [...significantTerms(input)].slice(0, 5);
    const merged = new Map<string, { passage: Passage; terms: number }>();

    for (const term of terms) {
      const query: SearchQuery = {
        query: term,
        intent: 'thematic_study',
        limit: perText * 2,
        offset: 0,
        includeScores: false,
        semantic: false,
        expand: false,
        filters: { texts: missing },
      };
      const result = await searchPassages(query);
      for (const { passage } of result.results) {
        const entry = merged.get(passage.passageKey);
        if (entry) entry.terms += 1;
        else merged.set(passage.passageKey, { passage, terms: 1 });
      }
    }

    const byText = new Map<TextId, Array<{ passage: Passage; terms: number }>>();
    for (const entry of merged.values()) {
      const list = byText.get(entry.passage.textId) ?? [];
      list.push(entry);
      byText.set(entry.passage.textId, list);
    }
    for (const [textId, list] of byText) {
      out[textId] = list
        .sort((a, b) => b.terms - a.terms)
        .slice(0, perText)
        .map((entry) => entry.passage);
    }
  }

  return out;
}

function toEvidence(passage: Passage, scored: ScoredStance, source: ScoreSource): WeighEvidence {
  return {
    passageKey: passage.passageKey,
    textId: passage.textId,
    reference: `${passage.book} ${passage.chapter}:${passage.verse}`,
    translation: passage.translation,
    originalText: passage.originalText ?? '',
    stance: scored.stance,
    strength: scored.strength,
    source,
  };
}

function countStances(evidence: WeighEvidence[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of evidence) counts[item.stance] = (counts[item.stance] ?? 0) + 1;
  return counts;
}

/** Deterministic stance from literal overlap only. Never claims contradiction. */
function localStance(kind: WeighInputKind, input: string, passage: Passage): ScoredStance {
  const wanted = significantTerms(input);
  if (wanted.size === 0) return { stance: 'unrelated', strength: 0 };

  const present = significantTerms(passage.translation);
  let shared = 0;
  for (const term of wanted) if (present.has(term)) shared += 1;
  if (shared === 0) return { stance: 'unrelated', strength: 0 };

  const strength = clamp01(shared / wanted.size);
  // Literal overlap is evidence of addressing a topic, not of agreeing with a
  // claim. Supporting is the least it can honestly say; contradicting needs a
  // model that can read negation.
  const stance: WeighPassageStance =
    kind === 'statement' ? 'mentions' : kind === 'yes_no_question' ? 'mentions' : 'partial';
  return { stance, strength };
}

export function overallOf(kind: WeighInputKind, traditions: WeighTradition[]): WeighOverall {
  if (traditions.length === 0) return 'unknown';

  const addressed = traditions.some((t) => t.verdict === 'addressed' || t.verdict === 'partial');
  if (!addressed && traditions.every((t) => t.verdict === 'unaddressed')) return 'unaddressed';

  if (kind !== 'statement') return addressed ? 'addressed' : 'unknown';

  let support = 0;
  let contradict = 0;
  for (const tradition of traditions) {
    for (const item of tradition.evidence) {
      if (item.stance === 'supports') support += item.strength;
      else if (item.stance === 'contradicts') contradict += item.strength;
    }
  }

  // Undecided is not the same as silent: only report "unaddressed" when a
  // corpus-level verdict actually said so, never because no stance was found.
  if (support === 0 && contradict === 0) {
    return traditions.some((t) => t.verdict === 'unaddressed') ? 'unaddressed' : 'unknown';
  }
  if (support > 0 && contradict > 0 && Math.min(support, contradict) > 0.3) return 'mixed';
  if (contradict > support) return 'contradicted';
  return 'supported';
}

function overallSource(traditions: WeighTradition[]): ScoreSource {
  const sources = traditions.flatMap((t) => t.evidence.map((e) => e.source));
  for (const candidate of ['jev', 'laya', 'local'] as const) {
    if (sources.includes(candidate)) return candidate;
  }
  return 'derived';
}

export async function weighInput(input: {
  input: string;
  texts?: TextId[];
  limit?: number;
}): Promise<WeighResponse> {
  const startedAt = Date.now();
  const statement = input.input.trim();
  const texts = input.texts && input.texts.length > 0 ? input.texts : [...TEXT_IDS];
  const perText = input.limit ?? DEFAULT_TEXTS;

  const { kind } = await classifyInput(statement);
  const candidatesByText = await retrieve(statement, texts, perText);

  const questions: JevQuestion[] = [];
  const docsByText: Partial<Record<TextId, ReturnType<typeof passageView>[]>> = {};

  for (const textId of texts) {
    const candidates = candidatesByText[textId] ?? [];
    if (candidates.length === 0) continue;

    const docs = candidates.map(passageView);
    docsByText[textId] = docs;

    questions.push({
      kind: 'noul',
      id: `gate_${textId}`,
      instructions: {
        question: `Do these passages from the ${textId} address what the reader supplied: "${statement}"?`,
        input: statement,
        passages: docs,
      },
      criteria: {
        true: 'At least one passage speaks to the reader’s point, even in different words',
        false: 'The passages are on a different subject, and a reader would be better served elsewhere',
      },
    });

    candidates.forEach((_candidate, i) => {
      questions.push({
        kind: 'score',
        id: `s_${textId}_${i}`,
        instructions: {
          question: `What does this passage do to the reader's ${kind === 'statement' ? 'statement' : 'question'}: "${statement}"?`,
          candidate: docs[i],
        },
        criteria: LEVELS[kind],
      });
    });
  }

  const traditions: WeighTradition[] = [];
  let judged: Awaited<ReturnType<typeof askJev>> = null;
  if (questions.length > 0) judged = await askJev({ input: statement }, questions);

  for (const textId of texts) {
    const candidates = candidatesByText[textId] ?? [];
    if (candidates.length === 0) continue;

    let addressed = 0;
    let verdict: CorpusVerdict = 'unknown';
    let source: ScoreSource = 'derived';
    let evidence: WeighEvidence[] = [];

    if (judged) {
      source = judged.source;
      const gate = judged.answers[`gate_${textId}`]?.value;
      if (gate !== undefined) {
        addressed = clamp01(gate);
        verdict = verdictFromSilence(clamp01(1 - addressed));
      }

      evidence = candidates
        .map((passage, i) => {
          const answer = judged!.answers[`s_${textId}_${i}`];
          const scored = answer
            ? stanceFromScore(kind, answer.value)
            : localStance(kind, statement, passage);
          /*
           * A stance cannot be stronger than the chance that the passage
           * addresses the input at all. When the corpus gate is firmly silent,
           * a per-passage "contradicts" is the model answering a question about
           * a passage that is not on the subject, so the honest label is
           * unrelated rather than opposition.
           */
          const gated = verdict === 'unaddressed' ? { stance: 'unrelated' as const, strength: 0 } : scored;
          return toEvidence(passage, gated, answer ? judged!.source : 'derived');
        })
        .sort((a, b) => b.strength - a.strength);
    } else {
      // No judge: literal overlap can rank passages but cannot rule on a claim.
      // The verdict stays explicitly unjudged rather than reading silence as a no.
      evidence = candidates
        .map((passage) => toEvidence(passage, localStance(kind, statement, passage), 'derived'))
        .sort((a, b) => b.strength - a.strength);
      addressed = evidence.length > 0 ? Math.max(...evidence.map((e) => e.strength)) * 0.5 : 0;
      verdict = 'unknown';
    }

    traditions.push({
      textId,
      verdict,
      addressed,
      counts: countStances(evidence),
      evidence,
    });
  }

  const overall = overallOf(kind, traditions);
  const source = overallSource(traditions);

  // Remember only passages and calibrated numbers, plus the stance label, so a
  // repeat of the same input can be answered without another model request.
  const corpusVerdicts: Partial<Record<TextId, CorpusVerdict>> = {};
  for (const tradition of traditions) corpusVerdicts[tradition.textId] = tradition.verdict;
  await rememberQueryJudgments({
    query: statement,
    verdict: traditions.some((t) => t.verdict === 'addressed') ? 'addressed' : traditions[0]?.verdict ?? 'unknown',
    corpusVerdicts,
    source,
    passages: traditions.flatMap((t) =>
      t.evidence.map((e) => ({
        passageKey: e.passageKey,
        textId: e.textId,
        score: e.strength,
        source: e.source,
        stance: e.stance,
      }))
    ),
  });

  return {
    input: statement,
    inputKind: kind,
    overall,
    traditions,
    source,
    tookMs: Date.now() - startedAt,
  };
}
