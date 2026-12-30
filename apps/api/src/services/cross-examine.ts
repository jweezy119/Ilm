import {
  Passage,
  SearchQuery,
  TextId,
  CorpusVerdict,
  CrossExaminationResponse,
  type SearchResult,
  TextIdSchema,
  judgeMethodForSource,
  type ScoreSource
} from '@ilm/shared';
import { searchPassages } from './search';
import { askJev, clamp01, verdictFromSilence, passageView, localQueryCoverage } from './typesafe';
import type { JevQuestion } from './typesafe-client';
import { getPassagesByKeys } from './passage';
import { LruCache } from '../lib/corpus-cache';
import { getManifestFingerprint } from '../lib/corpus-fingerprint';
import { qualifies, relevanceFloor } from './relevance';
import { recallQueryMemory, rememberQueryJudgments } from './brain';

const TEXT_IDS = TextIdSchema.options;
const RERANK_LIMIT = 5;

const FIFTEEN_MINUTES = 15 * 60_000;
const crossExamineCache = new LruCache<CrossExaminationResponse>({
  ttlMs: Number(process.env.CROSS_EXAMINE_CACHE_TTL_MS ?? FIFTEEN_MINUTES),
  max: 256,
});
const inFlightCrossExamine = new Map<string, Promise<CrossExaminationResponse>>();

export function clearCrossExamineCache(): void {
  crossExamineCache.clear();
  inFlightCrossExamine.clear();
}

function normalizeCrossExamineKey(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

function judgeScope(): string {
  const policy = process.env.JUDGE_POLICY ?? process.env.JUDGE_MODE ?? 'jev_first';
  const model = process.env.JUDGE_MODEL_VERSION ?? process.env.TYPESAFE_MODEL ?? 'default';
  return `${policy}:${model}`;
}

/**
 * The in-process cache and the persisted memory key both include the corpus
 * fingerprint and the judge policy/model. Otherwise a re-ingest or a policy
 * change could serve a previous judge's verdicts under a new one.
 */
function cacheScope(): string {
  return `${getManifestFingerprint()}:${judgeScope()}`;
}

export async function crossExamine(query: string): Promise<CrossExaminationResponse> {
  const normalized = normalizeCrossExamineKey(query);
  const scope = cacheScope();
  const cacheKey = `${scope}:${normalized}`;
  const memoryKey = cacheKey;
  if (!normalized) {
    return { query: query.trim(), resultsByCorpus: {}, source: 'derived' };
  }

  const cachedHit = crossExamineCache.get(cacheKey);
  if (cachedHit) {
    return { ...cachedHit, query: query.trim() };
  }

  const pending = inFlightCrossExamine.get(cacheKey);
  if (pending) {
    const res = await pending;
    return { ...res, query: query.trim() };
  }

  // Check persistent Central Brain memory in Postgres so restarts never wipe
  // previously judged cross-examinations.
  const remembered = await recallQueryMemory(memoryKey, { requireNeural: true });
  if (remembered && remembered.passages.length > 0) {
    const hydrated = await getPassagesByKeys(remembered.passages.map((p) => p.passageKey));
    const byKey = new Map(hydrated.map((p) => [p.passageKey, p]));
    const rememberedByCorpus: Partial<CrossExaminationResponse['resultsByCorpus']> = {};

    for (const textId of TEXT_IDS) {
      const entries = remembered.passages
        .filter((p) => p.textId === textId && byKey.has(p.passageKey))
        .slice(0, RERANK_LIMIT);
      if (entries.length === 0) continue;
      rememberedByCorpus[textId] = {
        verdict: remembered.corpusVerdicts[textId] ?? remembered.verdict ?? 'unknown',
        source: remembered.source,
        provenance: remembered.source,
        method: judgeMethodForSource(remembered.source),
        passages: entries.map((e) => ({
          passage: byKey.get(e.passageKey)!,
          score: e.score,
          matchedFields: [],
          highlights: {},
          widenedVia: undefined,
          matchMode: 'exact' as const,
        })),
      };
    }

    // A partial memory hit is not a valid cross-examination: the contract is a
    // full 11-corpus matrix with one method/provenance per row. Incomplete
    // persistence (for example from an older build that stored only some corpora)
    // must be recomputed, not served as a truncated or unprovanced answer.
    if (
      Object.keys(rememberedByCorpus).length === TEXT_IDS.length &&
      TEXT_IDS.every((textId) => rememberedByCorpus[textId])
    ) {
      const response: CrossExaminationResponse = {
        query: query.trim(),
        resultsByCorpus: rememberedByCorpus as CrossExaminationResponse['resultsByCorpus'],
        source: remembered.source,
        method: judgeMethodForSource(remembered.source),
        provenance: remembered.source,
      };
      crossExamineCache.set(cacheKey, response);
      return response;
    }
  }

  const work = runCrossExamine(query.trim()).then((res) => {
    if (Object.keys(res.resultsByCorpus).length > 0) {
      crossExamineCache.set(cacheKey, res);

      // Persist neural judgments asynchronously into the Central Brain.
      const corpusVerdicts: Partial<Record<TextId, CorpusVerdict>> = {};
      const allPassages: Array<{ passageKey: string; textId: string; score: number }> = [];
      let overallVerdict: CorpusVerdict = 'unknown';

      for (const textId of TEXT_IDS) {
        const entry = res.resultsByCorpus[textId];
        if (!entry) continue;
        corpusVerdicts[textId] = entry.verdict;
        if (entry.verdict === 'addressed') overallVerdict = 'addressed';
        else if (entry.verdict === 'partial' && overallVerdict !== 'addressed') overallVerdict = 'partial';
        else if (entry.verdict === 'unaddressed' && overallVerdict === 'unknown') overallVerdict = 'unaddressed';
        for (const item of entry.passages) {
          allPassages.push({
            passageKey: item.passage.passageKey,
            textId,
            score: item.score,
          });
        }
      }

      void rememberQueryJudgments({
        query: memoryKey,
        verdict: overallVerdict,
        corpusVerdicts,
        source: res.source,
        passages: allPassages,
      });
    }
    return res;
  });

  inFlightCrossExamine.set(normalized, work);
  try {
    return await work;
  } finally {
    inFlightCrossExamine.delete(normalized);
  }
}

export async function runCrossExamine(query: string): Promise<CrossExaminationResponse> {
  const candidatesByCorpus: Partial<Record<TextId, Passage[]>> = {};
  const orderByCorpus: Partial<Record<TextId, string[]>> = {};
  // Preserve the retrieval provenance (concept/theme/xlingual) on each returned
  // passage. Without this, Ask shows the corpus verdict but silently drops the
  // reason the passage was widened.
  const widenedViaByCorpus: Partial<Record<TextId, Map<string, NonNullable<SearchResult['widenedVia']>>>> = {};
  // Declared before the retrieval pool: an off-topic query must still produce
  // an honest silent matrix, not a TDZ error when every corpus has no candidates.
  const resultsByCorpus: Partial<CrossExaminationResponse['resultsByCorpus']> = {};

  // 1. Fetch top candidates per corpus with a 3-worker concurrency pool so we
  // never exhaust Fly Managed Postgres / pgbouncer's 3-connection pool.
  const queue = [...TEXT_IDS];
  const worker = async () => {
    while (queue.length > 0) {
      const textId = queue.shift();
      if (!textId) break;
      const searchQuery: SearchQuery = {
        query,
        limit: RERANK_LIMIT,
        offset: 0,
        includeScores: false,
        semantic: false,
        expand: false,
        filters: { texts: [textId] },
      };
      const result = await searchPassages({
        ...searchQuery,
        semantic: false,
        expand: true,
        conceptualOnly: true,
      });
      // Retrieval returns candidates, not answers. A tax/hadith hit is not a
      // qualified candidate for an Ohio tax question: the judge must never see
      // it, and coverage must not count it. Drop before judging.
      const scored = result.results
        .slice(0, RERANK_LIMIT)
        .map((result_) => ({
          passage: result_.passage,
          retrievalScore: result_.score,
          semantic: result_.semanticScore !== undefined,
          widenedVia: result_.widenedVia,
        }));
      const qualified = scored.filter((candidate) =>
        qualifies(query, candidate.passage, candidate.retrievalScore, textId, relevanceFloor(), candidate.semantic)
      );
      if (qualified.length === 0) {
        resultsByCorpus[textId] = {
          verdict: 'unaddressed',
          source: 'derived',
          provenance: 'derived',
          method: judgeMethodForSource('derived'),
          silentReason: 'no_relevant_passages',
          passages: [],
        };
        continue;
      }
      candidatesByCorpus[textId] = qualified.map((candidate) => candidate.passage);
      orderByCorpus[textId] = candidatesByCorpus[textId].map((p) => p.passageKey);
      widenedViaByCorpus[textId] = new Map(
        qualified.flatMap((candidate) =>
          candidate.widenedVia ? [[candidate.passage.passageKey, candidate.widenedVia] as const] : []
        )
      );
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // 2. Construct batched Jev questions
  const questions: JevQuestion[] = [];
  const candidatesDocs: Record<string, ReturnType<typeof passageView>> = {};

  for (const textId of TEXT_IDS) {
    const candidates = candidatesByCorpus[textId] || [];
    if (candidates.length === 0) continue;

    const docs = candidates.map(passageView);
    
    // Add corpus-level question
    questions.push({
      kind: 'noul',
      id: `corpus_${textId}`,
      instructions: {
        question: `Taking these passages from the ${textId} together, do they address what the reader is looking for: "${query}"?`,
        search: query,
        passages: docs,
      },
      criteria: {
        true: 'At least one passage makes the reader\'s point, or clearly touches on it',
        false: 'The passages are on a different subject, and a reader would be better served elsewhere',
      },
    });

    // Add per-passage questions
    candidates.forEach((candidate, i) => {
      const qId = `r_${textId}_${i}`;
      candidatesDocs[qId] = docs[i];
      questions.push({
        kind: 'noul',
        id: qId,
        instructions: {
          question: 'Does this passage speak to what the reader is looking for, even where it uses entirely different words?',
          search: query,
          candidate: docs[i],
        },
        criteria: {
          true: "The passage addresses the reader's interest in its own words",
          false: 'The passage is on an unrelated topic, or merely shares generic religious vocabulary with the query',
        },
      });
    });
  }

  // 3. Single Jev batch call
  let source: CrossExaminationResponse['source'] = 'derived';
  if (questions.length > 0) {
    // Send empty state since candidate state is passed in each instruction
    const result = await askJev({ search: query }, questions, 'cross_examine');
    if (result) {
      source = result.source;
      
      for (const textId of TEXT_IDS) {
        const candidates = candidatesByCorpus[textId] || [];
        if (candidates.length === 0) continue;
        
        const relevance: Record<string, number> = {};
        candidates.forEach((candidate: any, i: number) => {
          relevance[candidate.passageKey] = clamp01(result.answers[`r_${textId}_${i}`]?.value ?? 0);
        });

        const corpusScore = result.answers[`corpus_${textId}`]?.value;
        const verdict = corpusScore === undefined ? 'unknown' : verdictFromSilence(clamp01(1 - corpusScore));

        resultsByCorpus[textId] = {
          verdict,
          source: result.source,
          provenance: result.source,
          method: judgeMethodForSource(result.source),
          passages: candidates.map((p: any) => ({
            passage: p,
            score: relevance[p.passageKey],
            matchedFields: [],
            highlights: {},
            widenedVia: widenedViaByCorpus[textId]?.get(p.passageKey),
            matchMode: 'exact'
          })).sort((a: any, b: any) => b.score - a.score)
        };
      }
    } else {
      // Jev was unavailable. The literal searches above still succeeded, so
      // answer with them rather than an empty object that reads as "no corpus
      // has anything to say". The result stays labelled `derived`.
      for (const textId of TEXT_IDS) {
        const candidates = candidatesByCorpus[textId] || [];
        if (candidates.length === 0) continue;

        const scored = candidates.map((passage) => ({
          passage,
          score: localQueryCoverage(query, passage),
        }));
        resultsByCorpus[textId] = {
          // Literal overlap cannot answer "does this corpus address the
          // question" — a full-text search always returns something. Without a
          // model the verdict is explicitly unjudged; only the relevance scores
          // are derived. Claiming more would be the cheap judgement the product
          // exists not to make.
          verdict: 'unknown',
          source: 'derived',
          provenance: 'derived',
          method: judgeMethodForSource('derived'),
          passages: scored
            .sort((a, b) => b.score - a.score)
            .map(({ passage, score }) => ({
              passage,
              score,
              matchedFields: [],
              highlights: {},
              widenedVia: undefined,
              matchMode: 'exact' as const,
            })),
        };
      }
    }
  }

  return {
    query,
    resultsByCorpus: resultsByCorpus as CrossExaminationResponse['resultsByCorpus'],
    source,
    method: judgeMethodForSource(source),
    provenance: source
  };
}
