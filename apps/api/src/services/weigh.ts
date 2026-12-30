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
  TextId,
  TextIdSchema,
  CorpusVerdict,
  ScoreSource,
  WeighEvidence,
  WeighEvidenceCalculation,
  SearchResult,
  WeighFigureBreakdown,
  WeighInputKind,
  WeighOverall,
  WeighPassageStance,
  WeighResponse,
  WeighScoringBreakdown,
  WeighTradition,
} from '@ilm/shared';
import { searchPassages } from './search';
import { getPassagesByKeys } from './passage';
import { getFigure } from './figures';
import {
  analyzeClaimStructure,
  buildWeighReasoning,
  counterTermsForInput,
  passesCounterRelevanceFloor,
} from './weigh-reasoning';
import {
  askJev,
  clamp01,
  expandQueryTheme,
  passageView,
  significantTerms,
  themeSearchTerms,
  verdictFromSilence,
} from './typesafe';
import type { JevQuestion } from './typesafe-client';
import { pruneLayaQuestions } from './typesafe-client';
import { recallQueryMemory, rememberQueryJudgments } from './brain';
import { getVerdict, setVerdict, verdictCacheKey } from './verdict-cache';
import { recordWeighMetrics } from './judge-routing';
import { qualifies, relevanceFloor } from './relevance';
import { getJevBudgetSnapshot } from './jev-ledger';

const TEXT_IDS = TextIdSchema.options;
const DEFAULT_TEXTS = 3;
/** Three simultaneous corpus searches: enough speed, inside pgbouncer's pool. */
const SEARCH_WORKERS = 3;
export const WEIGH_MIXED_THRESHOLD = 0.3;

const TRACKED_FIGURE_PATTERNS: ReadonlyArray<{
  slug: string;
  aliases: string[];
  searchAliases: string[];
}> = [
  { slug: 'moses', aliases: ['moses', 'musa', 'moshe', 'موسى', 'משה', 'μωϋσῆς', 'μωυσης'], searchAliases: ['moses', 'musa', 'moshe'] },
  { slug: 'abraham', aliases: ['abraham', 'ibrahim', 'avraham', 'إبراهيم', 'ابراهيم', 'אברהם'], searchAliases: ['abraham', 'ibrahim', 'avraham'] },
  { slug: 'jesus', aliases: ['jesus', 'isa', 'yeshua', 'christ', 'عيسى', 'ישו', 'ἰησοῦς'], searchAliases: ['jesus', 'isa', 'christ'] },
  { slug: 'mary', aliases: ['mary', 'maryam', 'miriam', 'مريم', 'מרים'], searchAliases: ['mary', 'maryam', 'miriam'] },
  { slug: 'noah', aliases: ['noah', 'nuh', 'noach', 'نوح', 'נח'], searchAliases: ['noah', 'nuh'] },
  { slug: 'adam', aliases: ['adam', 'آدم', 'אדם'], searchAliases: ['adam'] },
  { slug: 'david', aliases: ['david', 'dawud', 'داود', 'דוד'], searchAliases: ['david', 'dawud'] },
  { slug: 'joseph', aliases: ['joseph', 'yusuf', 'yosef', 'يوسف', 'יוסף'], searchAliases: ['joseph', 'yusuf'] },
  { slug: 'solomon', aliases: ['solomon', 'sulayman', 'shlomo', 'سليمان', 'שלמה'], searchAliases: ['solomon', 'sulayman'] },
  { slug: 'gabriel', aliases: ['gabriel', 'jibril', 'gavriel', 'جبريل', 'גבריאל'], searchAliases: ['gabriel', 'jibril'] },
  { slug: 'enoch', aliases: ['enoch', 'idris', 'chanoch', 'إدريس', 'ادريس', 'חנוך'], searchAliases: ['enoch', 'idris'] },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Word-boundary detection of any of the 11 canonical shared figures across
 * English, Arabic, Hebrew, Greek, and common transliterations.
 */
export function detectFigureInInput(input: string): { slug: string; searchAliases: string[] } | null {
  const lower = input.toLowerCase();
  for (const fig of TRACKED_FIGURE_PATTERNS) {
    for (const alias of fig.aliases) {
      const isAscii = /^[a-z0-9]+$/i.test(alias);
      const re = isAscii
        ? new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i')
        : new RegExp(`(^|[\\s,.;:!?()/"'«»-])${escapeRegex(alias)}($|[\\s,.;:!?()/"'«»-])`, 'i');
      if (re.test(lower)) {
        return { slug: fig.slug, searchAliases: fig.searchAliases };
      }
    }
  }
  return null;
}

/**
 * Stance options per input kind.
 *
 * A `choice` rather than a `score`: stance is categorical, and an ordered rubric
 * made the model's "unrelated" land between levels and read as opposition. Choice
 * probabilities also give an honest strength, namely how sure the model was of
 * the label it picked.
 */
const STANCE_OPTIONS: Record<WeighInputKind, Record<string, string>> = {
  statement: {
    contradicts: 'The passage denies the statement or asserts the opposite',
    unrelated: 'The passage is about a different subject',
    mentions: 'The passage shares words or a topic with the statement but takes no position on it',
    qualifies: 'The passage supports part of the statement but limits or conditions it',
    supports: 'The passage affirms the statement',
  },
  yes_no_question: {
    denies: 'The passage answers no',
    unrelated: 'The passage is about a different subject',
    qualifies: 'The passage touches the question but does not settle it',
    affirms: 'The passage answers yes',
  },
  open_question: {
    unrelated: 'The passage is about a different subject',
    partial: 'The passage touches the question without fully answering it',
    answers: 'The passage answers the question',
  },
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

const STANCES = new Set<string>([
  'supports', 'contradicts', 'qualifies', 'mentions', 'unrelated',
  'affirms', 'denies', 'answers', 'partial',
]);

/** Read a choice answer as a closed-set stance plus the probability it holds. */
export function stanceFromChoice(answer: {
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
}): ScoredStance {
  const choice = answer.choice && STANCES.has(answer.choice) ? (answer.choice as WeighPassageStance) : 'unrelated';
  const probability = answer.probabilities?.[choice];
  const strength = clamp01(typeof probability === 'number' ? probability : (answer.confidence ?? 0));
  return { stance: choice, strength };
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
  ], 'weigh');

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
  perText: number,
  extraTerms: readonly string[] = [],
  counterTerms: readonly string[] = []
): Promise<{
  byText: Partial<Record<TextId, Passage[]>>;
  counterSilentTraditions: TextId[];
  widenedViaByText: Partial<Record<TextId, Map<string, NonNullable<SearchResult['widenedVia']>>>>;
}> {
  const out: Partial<Record<TextId, Passage[]>> = {};
  const widenedViaByText: Partial<Record<TextId, Map<string, NonNullable<SearchResult['widenedVia']>>>> = {};
  const counterSilentTraditions: TextId[] = [];
  /*
   * Widen with the theme the input reaches for, when the judge is confident.
   *
   * "Forgiving others is required" shares no literal word with a verse about
   * mercy, so term search alone misses the passages a reader means. One
   * classification call buys the taxonomy's own vocabulary. With no judge the
   * expansion is local (or empty) and nothing is spent.
   */
  const expansion = await expandQueryTheme(input);
  const themedTerms =
    expansion.theme && expansion.confidence >= 0.5 ? themeSearchTerms(expansion.theme).slice(0, 3) : [];

  const terms = [...new Set([...extraTerms, ...themedTerms, ...significantTerms(input)])].slice(0, 8);
  const reserveCounterSlot = counterTerms.length > 0 && perText >= 2;
  const confirmBudget = reserveCounterSlot ? perText - 1 : perText;

  if (terms.length > 0) {
    const queue = [...texts];

    const worker = async () => {
      for (;;) {
        const textId = queue.shift();
        if (!textId) return;

        const picked: Passage[] = [];
        const overflow: Passage[] = [];
        const seen = new Set<string>();
        const widenedVia = widenedViaByText[textId] ?? new Map<string, NonNullable<SearchResult['widenedVia']>>();
        widenedViaByText[textId] = widenedVia;
        let topConfirmingScore = 0;

        /*
         * One term at a time, per tradition, stopping once there are enough.
         *
         * Querying each term across every tradition at once let one corpus that
         * repeats a word fill every slot: "Forgiving" is a divine name in the
         * Quran, so the New Testament never saw its own forgiveness passages.
         * Per-tradition queries guarantee each text contributes its own best.
         */
        for (const term of terms) {
          if (picked.length >= confirmBudget && overflow.length >= 1) break;

          const result = await searchPassages({
            query: term,
            intent: 'thematic_study',
            limit: perText,
            offset: 0,
            includeScores: true,
            semantic: false,
            expand: true,
            conceptualOnly: true,
            filters: { texts: [textId] },
          });

          for (const hit of result.results) {
            if (seen.has(hit.passage.passageKey)) continue;
            seen.add(hit.passage.passageKey);
            if (hit.widenedVia) widenedVia.set(hit.passage.passageKey, hit.widenedVia);
            if (hit.score > topConfirmingScore) topConfirmingScore = hit.score;
            if (picked.length < confirmBudget) {
              picked.push(hit.passage);
            } else if (overflow.length < 1) {
              overflow.push(hit.passage);
            }
          }
        }

        // R3: Steelman counter-evidence retrieval with >= 60% relevance floor.
        if (reserveCounterSlot) {
          let counterAdded = false;
          for (const cTerm of counterTerms) {
            if (counterAdded) break;
            const cResult = await searchPassages({
              query: cTerm,
              intent: 'thematic_study',
              limit: 2,
              offset: 0,
              includeScores: true,
              semantic: false,
              expand: true,
              conceptualOnly: true,
              filters: { texts: [textId] },
            });
            for (const cHit of cResult.results) {
              if (seen.has(cHit.passage.passageKey)) continue;
              if (passesCounterRelevanceFloor(cHit.score, topConfirmingScore)) {
                seen.add(cHit.passage.passageKey);
                if (cHit.widenedVia) widenedVia.set(cHit.passage.passageKey, cHit.widenedVia);
                picked.push(cHit.passage);
                counterAdded = true;
                break;
              }
            }
          }
          if (!counterAdded) {
            counterSilentTraditions.push(textId);
            if (overflow.length > 0 && picked.length < perText) {
              picked.push(overflow[0]);
            }
          }
        }

        if (picked.length > 0) out[textId] = picked;
      }
    };

    await Promise.all(Array.from({ length: Math.min(SEARCH_WORKERS, texts.length) }, worker));
  }

  /*
   * Whole-sentence retrieval for traditions the terms missed, or when the input
   * has no significant terms at all. searchPassages supplies the relaxed pass,
   * so a sentence the Postgres engine ANDs away can still land here. Intent is
   * supplied and semantic re-ranking is off: no judge calls.
   */
  const missing = texts.filter((textId) => (out[textId]?.length ?? 0) === 0);
  if (missing.length > 0) {
    const queue = [...missing];

    const worker = async () => {
      for (;;) {
        const textId = queue.shift();
        if (!textId) return;

        const result = await searchPassages({
          query: input,
          intent: 'thematic_study',
          limit: perText,
          offset: 0,
          includeScores: false,
          semantic: false,
          expand: true,
          conceptualOnly: true,
          filters: { texts: [textId] },
        });
        out[textId] = result.results.map((r) => r.passage);
      }
    };

    await Promise.all(Array.from({ length: Math.min(SEARCH_WORKERS, missing.length) }, worker));
  }

  return { byText: out, counterSilentTraditions, widenedViaByText };
}

export interface WeighCandidate {
  passage: Passage;
  retrievalScore: number;
  semantic: boolean;
  widenedVia?: NonNullable<SearchResult['widenedVia']>;
}

export interface WeighedCandidate {
  passage: Passage;
  widenedVia?: NonNullable<SearchResult['widenedVia']>;
}

export interface WeighedCandidateSet {
  byText: Partial<Record<TextId, WeighedCandidate[]>>;
  counterSilentTraditions: TextId[];
}

/**
 * The single retrieval path shared by weigh and cross-examine: per-term/theme
 * recall plus the full query, merged through the same floor/qualification gate.
 * Returning widenedVia preserves concept provenance on the shared candidates.
 */
export async function retrieveWeighCandidatesDetailed(
  input: string,
  texts: TextId[],
  perText: number,
  extraTerms: readonly string[] = [],
  counterTerms: readonly string[] = []
): Promise<WeighedCandidateSet> {
  const retrieved = await retrieve(input, texts, perText, extraTerms, counterTerms);
  const fullByText = await retrieveFullQuery(input, texts, perText);
  const byText: Partial<Record<TextId, WeighedCandidate[]>> = {};
  for (const textId of texts) {
    const selected = selectWeighCandidates(
      input,
      retrieved.byText[textId] ?? [],
      fullByText[textId] ?? [],
      textId
    );
    const widened = new Map<string, NonNullable<SearchResult['widenedVia']>>();
    for (const candidate of fullByText[textId] ?? []) {
      if (candidate.widenedVia) widened.set(candidate.passage.passageKey, candidate.widenedVia);
    }
    for (const passage of retrieved.byText[textId] ?? []) {
      const via = retrieved.widenedViaByText[textId]?.get(passage.passageKey);
      if (via) widened.set(passage.passageKey, via);
    }
    byText[textId] = selected.map((passage) => ({ passage, widenedVia: widened.get(passage.passageKey) }));
  }
  return { byText, counterSilentTraditions: retrieved.counterSilentTraditions };
}

/**
 * Full-query candidates with the score the full query actually earned, plus
 * per-term candidates that survived the wider retrieval. The floor runs on this
 * merged, full-query-aware set before any gate/stance question is built, so a
 * per-term tax hit cannot masquerade as an answer to an Ohio tax question.
 */
export function selectWeighCandidates(
  input: string,
  perTermCandidates: readonly Passage[],
  fullCandidates: readonly WeighCandidate[],
  textId: TextId,
  floor = relevanceFloor()
): Passage[] {
  const merged = new Map<string, WeighCandidate>();
  for (const candidate of fullCandidates) merged.set(candidate.passage.passageKey, candidate);
  for (const passage of perTermCandidates) {
    if (!merged.has(passage.passageKey)) {
      // Per-term-only passages have no full-query BM25. Keep them only when
      // full-query lexical coverage clears the floor; semantic expansion is
      // represented by the full-query pass above.
      merged.set(passage.passageKey, { passage, retrievalScore: 0, semantic: false });
    }
  }
  return [...merged.values()]
    .filter((candidate) =>
      qualifies(input, candidate.passage, candidate.retrievalScore, textId, floor, candidate.semantic)
    )
    .map((candidate) => candidate.passage);
}

async function retrieveFullQuery(
  input: string,
  texts: TextId[],
  perText: number
): Promise<Partial<Record<TextId, WeighCandidate[]>>> {
  const out: Partial<Record<TextId, WeighCandidate[]>> = {};
  await Promise.all(
    texts.map(async (textId) => {
      const result = await searchPassages({
        query: input,
        intent: 'thematic_study',
        limit: Math.max(perText, 4),
        offset: 0,
        includeScores: true,
        semantic: false,
        expand: true,
        conceptualOnly: true,
        filters: { texts: [textId] },
      });
      out[textId] = result.results.map((result_) => ({
        passage: result_.passage,
        retrievalScore: result_.score,
        semantic: result_.semanticScore !== undefined,
        widenedVia: result_.widenedVia,
      }));
    })
  );
  return out;
}

function toEvidence(
  passage: Passage,
  scored: ScoredStance,
  source: ScoreSource,
  calculation?: WeighEvidenceCalculation
): WeighEvidence {
  return {
    passageKey: passage.passageKey,
    textId: passage.textId,
    reference: `${passage.book} ${passage.chapter}:${passage.verse}`,
    translation: passage.translation,
    originalText: passage.originalText ?? '',
    stance: scored.stance,
    strength: scored.strength,
    source,
    ...(calculation ? { calculation } : {}),
  };
}

function countStances(evidence: WeighEvidence[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of evidence) counts[item.stance] = (counts[item.stance] ?? 0) + 1;
  return counts;
}

/** Deterministic stance from literal overlap only. Never claims contradiction. */
function localStance(
  kind: WeighInputKind,
  input: string,
  passage: Passage
): ScoredStance & { matchedTerms: string[]; totalTerms: number } {
  const wanted = significantTerms(input);
  if (wanted.size === 0) return { stance: 'unrelated', strength: 0, matchedTerms: [], totalTerms: 0 };

  const present = significantTerms(passage.translation);
  const matchedTerms: string[] = [];
  for (const term of wanted) if (present.has(term)) matchedTerms.push(term);
  if (matchedTerms.length === 0) {
    return { stance: 'unrelated', strength: 0, matchedTerms: [], totalTerms: wanted.size };
  }

  const strength = clamp01(matchedTerms.length / wanted.size);
  // Literal overlap is evidence of addressing a topic, not of agreeing with a
  // claim. Supporting is the least it can honestly say; contradicting needs a
  // model that can read negation.
  const stance: WeighPassageStance =
    kind === 'statement' ? 'mentions' : kind === 'yes_no_question' ? 'mentions' : 'partial';
  return { stance, strength, matchedTerms, totalTerms: wanted.size };
}

/**
 * Pure structured math summary mirroring `overallOf()` so readers and students
 * can inspect the exact sums and thresholds behind every verdict.
 */
export function buildScoringBreakdown(
  kind: WeighInputKind,
  traditions: WeighTradition[],
  source: ScoreSource
): WeighScoringBreakdown {
  let supportTotal = 0;
  let contradictTotal = 0;
  let qualifyTotal = 0;
  let mentionTotal = 0;
  let passagesExamined = 0;
  let traditionsAddressed = 0;

  for (const tradition of traditions) {
    if (tradition.verdict === 'addressed' || tradition.verdict === 'partial') {
      traditionsAddressed += 1;
    }
    passagesExamined += tradition.evidence.length;
    for (const item of tradition.evidence) {
      if (item.stance === 'supports' || item.stance === 'affirms' || item.stance === 'answers') {
        supportTotal += item.strength;
      } else if (item.stance === 'contradicts' || item.stance === 'denies') {
        contradictTotal += item.strength;
      } else if (item.stance === 'qualifies' || item.stance === 'partial') {
        qualifyTotal += item.strength;
      } else if (item.stance === 'mentions') {
        mentionTotal += item.strength;
      }
    }
  }

  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const isNeural = source === 'jev' || source === 'laya';
  const formula =
    !isNeural
      ? 'literal_term_overlap'
      : kind === 'statement'
        ? 'support_vs_contradict_sum'
        : 'corpus_addressed_gate';

  return {
    method:
      source === 'jev'
        ? 'jev_choice_noul'
        : source === 'laya'
          ? 'laya_choice_noul'
          : 'derived_lexical_overlap',
    supportTotal: round3(supportTotal),
    contradictTotal: round3(contradictTotal),
    qualifyTotal: round3(qualifyTotal),
    mentionTotal: round3(mentionTotal),
    mixedThreshold: WEIGH_MIXED_THRESHOLD,
    passagesExamined,
    traditionsAddressed,
    formula,
  };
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
  if (support > 0 && contradict > 0 && Math.min(support, contradict) > WEIGH_MIXED_THRESHOLD) return 'mixed';
  if (contradict > support) return 'contradicted';
  return 'supported';
}

/** Canonical top-level response fields; kept next to the scoring builder so clients have one contract. */
export function weighResponseContract(
  source: ScoreSource,
  scoring: WeighScoringBreakdown
): { method: WeighScoringBreakdown['method']; provenance: ScoreSource } {
  // Canonical shape: the top-level method is derived from the top-level source,
  // never copied from a stale scoring row. `local` is not a public source; it
  // surfaces as derived.
  const provenance: ScoreSource = source === 'local' ? 'derived' : source;
  const method: WeighScoringBreakdown['method'] =
    provenance === 'jev'
      ? 'jev_choice_noul'
      : provenance === 'laya'
        ? 'laya_choice_noul'
        : 'derived_lexical_overlap';
  return { method, provenance };
}

function overallSource(traditions: WeighTradition[]): ScoreSource {
  const sources = traditions.flatMap((t) => t.evidence.map((e) => e.source));
  for (const candidate of ['jev', 'laya', 'local'] as const) {
    if (sources.includes(candidate)) return candidate;
  }
  return 'derived';
}

/**
 * Cap Laya batches for /api/weigh. The default 3 texts x 6 traditions produce
 * a gate plus one stance question per candidate (~20). Laya is a single CPU
 * batch, so the question count is latency; keep the corpus gate for every text
 * and the two highest-candidate stances per text, then cap the total at 8.
 * Jev-first mode does not call this: Jev handles the full batch in one hosted
 * round trip and is the interactive default.
 */
export function pruneWeighQuestions(questions: JevQuestion[], maxTotal = 8, maxPerText = 2): { questions: JevQuestion[]; pruned: number } {
  return pruneLayaQuestions(questions, maxTotal, maxPerText);
}

function usesLayaJudgePolicy(): boolean {
  const policy = (process.env.JUDGE_POLICY ?? process.env.JUDGE_MODE ?? '').trim().toLowerCase().replace(/-/g, '_');
  return policy === 'laya_first' || policy === 'laya_only';
}

/**
 * highRigor is an explicit request for the most expensive path. It must not
 * bypass the API-key quota, Turnstile, Jev admission semaphore, or the weigh
 * pruning cap. Only a licensed key may set it; anonymous callers get the
 * default path (and their normal quotas) even if they send the flag.
 */
export function highRigorRequested(
  requested: boolean,
  identity: { kind: 'key' | 'anon' }
): boolean {
  return requested && identity.kind === 'key';
}

/**
 * Canonical degraded response used when the daily Jev ledger is already
 * exhausted. It skips retrieval, Laya, and any judge call so an interactive
 * weigh cannot inherit a 5s sidecar timeout.
 */
function budgetExhaustedWeighResponse(
  statement: string,
  texts: TextId[],
  kind: WeighInputKind,
  startedAt: number
): WeighResponse {
  const traditions: WeighTradition[] = texts.map((textId) => ({
    textId,
    verdict: 'unknown',
    addressed: 0,
    counts: {},
    evidence: [],
  }));
  const scoring = buildScoringBreakdown(kind, traditions, 'derived');
  return {
    input: statement,
    inputKind: kind,
    overall: overallOf(kind, traditions),
    traditions,
    source: 'derived',
    ...weighResponseContract('derived', scoring),
    tookMs: Date.now() - startedAt,
    scoring,
  };
}

export async function weighInput(input: {
  input: string;
  texts?: TextId[];
  limit?: number;
  highRigor?: boolean;
}): Promise<WeighResponse> {
  const startedAt = Date.now();
  const statement = input.input.trim();
  const texts = input.texts && input.texts.length > 0 ? input.texts : [...TEXT_IDS];
  const perText = input.limit ?? DEFAULT_TEXTS;

  /**
   * Interactive weigh must not pay for a 5s Laya fallback when the daily Jev
   * ledger is already exhausted. Check the SQL ledger (hydrated after restart)
   * before retrieval or judge calls and return a canonical derived response.
   */
  const budget = await getJevBudgetSnapshot({ forceFresh: true });
  if (budget.exhausted) {
    return budgetExhaustedWeighResponse(statement, texts, localInputKind(statement), startedAt);
  }

  const cacheKey = verdictCacheKey({
    mode: 'weigh',
    query: input.input,
    texts,
    limit: perText,
    highRigor: input.highRigor,
    retrievalVersion: 'v3',
  });
  const cached = getVerdict<WeighResponse>(cacheKey);
  if (cached) return cached;

  const { kind } = await classifyInput(statement);

  /*
   * Reuse remembered (claim, passage) stances.
   *
   * The key is prefixed so a weigh memory is never confused with a plain
   * search memory for the same words, and a hit only skips the per-passage
   * stance questions — the corpus gate still runs, because it is what produces
   * the honest "do these texts address this at all" probability. Reusing the
   * stances without re-deriving that number would mean inventing it.
   */
  // R5: Bumped cache key version (`weigh:v2:`) so pre-reasoning cached responses
  // never shadow the enriched reasoning + counter-evidence shape.
  // v3: retrieval/qualification shared with cross-examine; old weigh memory
  // must not feed stale candidate sets into a parity check.
  // Parity: never read weigh memory. Cross-examine is computed fresh, so
  // reusing weigh memory would let request order change candidates/verdicts.
  // (Writes below are intentionally unused for now; shared memory would need a
  // parity-aware path before it is re-enabled.)
  type WeighMemory = NonNullable<Awaited<ReturnType<typeof recallQueryMemory>>>;
  const memoryKey = `weigh:v3:${statement}`;
  const remembered: WeighMemory | null = null;
  const rememberedByText = new Map<TextId, WeighMemory['passages']>();
  const rememberedPassages = new Map<string, Passage>();

  const detectedFigure = detectFigureInInput(statement);
  const figurePromise: Promise<WeighFigureBreakdown | undefined> = detectedFigure
    ? getFigure(detectedFigure.slug, 1)
        .then((detail) =>
          detail
            ? {
                slug: detail.slug,
                name: detail.name,
                totalMentions: detail.totalMentions,
                corpora: detail.corpora.map((c) => ({
                  textId: c.textId,
                  mentions: c.mentions,
                  unit: c.unit,
                  forms: c.forms,
                })),
              }
            : undefined
        )
        .catch(() => undefined)
    : Promise.resolve(undefined);

  const claimStructure = analyzeClaimStructure(statement, Boolean(detectedFigure));
  const counterSearchTerms =
    kind === 'statement' || kind === 'yes_no_question'
      ? counterTermsForInput(statement, claimStructure)
      : [];

  const freshTexts = [...texts];
  const retrieved = await retrieveWeighCandidatesDetailed(
    statement,
    freshTexts,
    perText,
    detectedFigure?.searchAliases ?? [],
    counterSearchTerms
  );
  const candidatesByText: Partial<Record<TextId, Passage[]>> = {};
  for (const textId of freshTexts) {
    candidatesByText[textId] = (retrieved.byText[textId] ?? []).map((candidate) => candidate.passage);
  }

  // The gate question reads the same candidates whether they were just found
  // or remembered, so both are put in one place.
  for (const [textId, rows] of rememberedByText) {
    const passages = rows
      .map((row) => rememberedPassages.get(row.passageKey))
      .filter((passage): passage is Passage => Boolean(passage));
    if (passages.length > 0) candidatesByText[textId] = passages;
  }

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

    // Stances already remembered for this text are reused; only the gate is
    // re-asked. New texts get the full battery.
    if (!rememberedByText.has(textId)) {
      candidates.forEach((_candidate, i) => {
        questions.push({
          kind: 'choice',
          id: `s_${textId}_${i}`,
          instructions: {
            question: `What does this passage do to the reader's ${kind === 'statement' ? 'statement' : 'question'}: "${statement}"? Judge only what the passage itself says.`,
            candidate: docs[i],
          },
          criteria: STANCE_OPTIONS[kind],
        });
      });
    }
  }

  const traditions: WeighTradition[] = [];
  const candidateCount = Object.values(candidatesByText).reduce((sum, rows) => sum + rows.length, 0);
  const pruned = usesLayaJudgePolicy() ? pruneWeighQuestions(questions) : { questions, pruned: 0 };
  recordWeighMetrics({
    candidateCount,
    questionCount: pruned.questions.length,
    prunedQuestions: pruned.pruned,
  });
  let judged: Awaited<ReturnType<typeof askJev>> = null;
  if (pruned.questions.length > 0) {
    judged = await askJev({ input: statement }, pruned.questions, 'weigh', {
      highRigor: input.highRigor,
      publicSource: true,
      // Never wait on a 5s Laya fallback in interactive weigh. If Jev is
      // over budget, propagate the budget error so askJev returns null and we
      // use the derived path; a provider error still gets a 1.5s Laya attempt.
      budgetFallback: false,
      fallbackTimeoutMs: 1500,
    });
  }

  for (const textId of texts) {
    const candidates = candidatesByText[textId] ?? [];
    if (candidates.length === 0) continue;

    const gate = judged?.answers[`gate_${textId}`]?.value;
    let addressed = gate !== undefined ? clamp01(gate) : 0;
    let verdict: CorpusVerdict =
      gate !== undefined
        ? verdictFromSilence(clamp01(1 - addressed))
        : 'unknown';
    const source: ScoreSource = judged?.source ?? 'derived';
    let evidence: WeighEvidence[];

    const recalled = rememberedByText.get(textId);
    if (recalled && recalled.length > 0) {
      evidence = recalled
        .map((row) => {
          const passage = rememberedPassages.get(row.passageKey);
          if (!passage) return null;
          const overlap = localStance(kind, statement, passage);
          return toEvidence(
            passage,
            { stance: row.stance as WeighPassageStance, strength: row.score },
            row.source,
            {
              matchedTerms: overlap.matchedTerms,
              totalTerms: overlap.totalTerms,
              gateProbability: gate !== undefined ? clamp01(gate) : undefined,
              rawChoiceProbability: row.source === 'jev' ? row.score : undefined,
            }
          );
        })
        .filter((item): item is WeighEvidence => Boolean(item));
      // No judge answered the gate: the stored strengths are the only evidence
      // of addressing we have, so report their maximum as a floor.
      if (gate === undefined) addressed = evidence.length > 0 ? Math.max(...evidence.map((e) => e.strength)) : 0;
    } else if (judged) {
      evidence = candidates
        .map((passage, i) => {
          const answer = judged!.answers[`s_${textId}_${i}`];
          const overlap = localStance(kind, statement, passage);
          const scored = answer ? stanceFromChoice(answer) : overlap;
          return toEvidence(passage, scored, answer ? judged!.source : 'derived', {
            matchedTerms: overlap.matchedTerms,
            totalTerms: overlap.totalTerms,
            gateProbability: gate !== undefined ? clamp01(gate) : undefined,
            rawChoiceProbability: answer ? scored.strength : undefined,
          });
        })
        .sort((a, b) => b.strength - a.strength);
    } else {
      // No judge: literal overlap can rank passages but cannot rule on a claim.
      // The verdict stays explicitly unjudged rather than reading silence as a no.
      evidence = candidates
        .map((passage) => {
          const overlap = localStance(kind, statement, passage);
          return toEvidence(passage, overlap, 'derived', {
            matchedTerms: overlap.matchedTerms,
            totalTerms: overlap.totalTerms,
          });
        })
        .sort((a, b) => b.strength - a.strength);
      addressed = evidence.length > 0 ? Math.max(...evidence.map((e) => e.strength)) * 0.5 : 0;
      verdict = 'unknown';
    }

    /*
     * A stance cannot be stronger than the chance that the passage addresses
     * the input at all. When the corpus gate is firmly silent, a per-passage
     * "contradicts" is the model answering a question about a passage that is
     * not on the subject, so the honest label is unrelated rather than
     * opposition.
     */
    if (verdict === 'unaddressed') {
      evidence = evidence.map((item) => ({ ...item, stance: 'unrelated', strength: 0 }));
    }

    traditions.push({
      textId,
      verdict,
      addressed,
      counts: countStances(evidence),
      evidence,
    });
  }

  // A tradition with no passage clearing the full-query floor is silence, not
  // an unjudged unknown. Without this row an off-topic query could report
  // "unknown" and leave the overall verdict ambiguous instead of silent.
  for (const textId of texts) {
    if (traditions.some((tradition) => tradition.textId === textId)) continue;
    traditions.push({ textId, verdict: 'unaddressed', addressed: 0, counts: {}, evidence: [] });
  }

  const publicTraditions = traditions.map((tradition) => ({
    ...tradition,
    evidence: tradition.evidence.map((evidence) => ({
      ...evidence,
      source: evidence.source === 'local' ? 'derived' : evidence.source,
    })),
  }));

  const overall = overallOf(kind, publicTraditions);
  const source = overallSource(publicTraditions);
  const scoring = buildScoringBreakdown(kind, publicTraditions, source);
  const figureBreakdown = await figurePromise;
  const reasoning = buildWeighReasoning({
    input: statement,
    requestedTexts: texts,
    traditions: publicTraditions,
    hasFigure: Boolean(detectedFigure),
    counterSearchTerms,
    counterSilentTraditions: retrieved.counterSilentTraditions,
  });

  // Remember only passages and calibrated numbers, plus the stance label, so a
  // repeat of the same input can be answered without another model request.
  const corpusVerdicts: Partial<Record<TextId, CorpusVerdict>> = {};
  for (const tradition of publicTraditions) corpusVerdicts[tradition.textId] = tradition.verdict;
  await rememberQueryJudgments({
    query: memoryKey,
    verdict: publicTraditions.some((t) => t.verdict === 'addressed') ? 'addressed' : publicTraditions[0]?.verdict ?? 'unknown',
    corpusVerdicts,
    source,
    passages: publicTraditions.flatMap((t) =>
      t.evidence.map((e) => ({
        passageKey: e.passageKey,
        textId: e.textId,
        score: e.strength,
        source: e.source,
        stance: e.stance,
      }))
    ),
  });

  const response: WeighResponse = {
    input: statement,
    inputKind: kind,
    overall,
    traditions: publicTraditions,
    source,
    ...weighResponseContract(source, scoring),
    tookMs: Date.now() - startedAt,
    scoring,
    reasoning,
    ...(figureBreakdown ? { figureBreakdown } : {}),
  };
  // A hit must not charge the ledger or call Jev. Do not cache derived
  // fallbacks: they depend on budget/provider state and would poison later hits.
  if (source !== 'derived') setVerdict(cacheKey, response);
  return response;
}
