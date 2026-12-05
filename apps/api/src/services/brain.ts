/**
 * Ilm Central Brain — Zero-Prose Persistent Semantic Memory & Study Signals
 *
 * Strictly non-generative: stores only normalized queries, verbatim passage keys,
 * calibrated numeric scores (0..1), corpus verdicts, and anonymized aggregate
 * study counters. Never generates commentary or prose.
 *
 * Graceful degradation (AGENTS.md):
 *   - Every DB operation catches errors and falls back cleanly (returns null /
 *     empty map / no-op) so pack-only or offline modes never fail.
 *   - Signal boosts are strictly bounded (<= 0.12), unsaturated, and NEVER
 *     override an `unaddressed` corpus verdict.
 */

import type { CorpusVerdict, ScoreSource, TextId } from '@ilm/shared';
import { prisma } from './passage';
import { isPackStorageEnabled } from '../lib/pack-store';

export const MAX_SIGNAL_BOOST = 0.12;
const DEFAULT_MEMORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_STORED_PASSAGES_PER_QUERY = 40;

export type SignalAction = 'click' | 'save' | 'compare';
export type PairSignalKind = 'compare' | 'journey' | 'save';

export interface RememberedPassageScore {
  passageKey: string;
  textId: string;
  score: number;
  source: ScoreSource;
  /** Closed-set label from weighing; 'unrelated' for plain search memories. */
  stance: string;
}

export interface RememberedQuery {
  normalizedQuery: string;
  displayQuery: string;
  verdict: CorpusVerdict;
  corpusVerdicts: Partial<Record<TextId, CorpusVerdict>>;
  source: ScoreSource;
  hitCount: number;
  passages: RememberedPassageScore[];
}

export interface SignalCounts {
  clickCount: number;
  saveCount: number;
  compareCount: number;
}

export interface BrainStats {
  learnedQueries: number;
  learnedPassageLinks: number;
  querySignals: number;
  pairSignals: number;
  zeroProse: true;
  maxSignalBoost: number;
}

/**
 * Canonicalize a natural-language query so minor punctuation or casing
 * differences share the same Central Brain memory row.
 */
export function normalizeBrainQuery(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonicalize an undirected passage pair so (A, B) and (B, A) map to the same
 * aggregate row. Returns null for empty or self-referential pairs.
 */
export function canonicalizePair(keyA: string, keyB: string): [string, string] | null {
  const a = keyA.trim();
  const b = keyB.trim();
  if (!a || !b || a === b) return null;
  return a < b ? [a, b] : [b, a];
}

/**
 * Compute a strictly bounded, log-damped tie-breaker boost in [0, MAX_SIGNAL_BOOST]
 * from anonymized aggregate interaction counters.
 */
export function computeSignalBoost(counts: SignalCounts): number {
  const clicks = Math.max(0, counts.clickCount || 0);
  const compares = Math.max(0, counts.compareCount || 0);
  const saves = Math.max(0, counts.saveCount || 0);
  const weighted = clicks + compares * 2 + saves * 3;
  if (weighted <= 0) return 0;
  const factor = 1 - 1 / (1 + Math.log1p(weighted) / 3);
  return Math.max(0, Math.min(MAX_SIGNAL_BOOST, MAX_SIGNAL_BOOST * factor));
}

/**
 * Blend a bounded study-signal boost into a base relevance score without
 * saturating strong results to 1.00 and without overriding `unaddressed` verdicts.
 */
export function applyBrainBoost(
  baseScore: number,
  boost: number,
  verdict?: CorpusVerdict | string
): number {
  if (!Number.isFinite(baseScore) || baseScore <= 0) return Math.max(0, baseScore || 0);
  if (verdict === 'unaddressed') return baseScore;
  if (!Number.isFinite(boost) || boost <= 0) return baseScore;
  const clampedBoost = Math.min(MAX_SIGNAL_BOOST, boost);
  const lifted = baseScore + (1 - baseScore) * clampedBoost;
  return Math.min(0.99, Math.max(0, lifted));
}

function isNeuralSource(source: string): boolean {
  return source === 'jev' || source === 'laya' || source === 'local';
}

function asScoreSource(value: string): ScoreSource {
  if (value === 'jev' || value === 'laya' || value === 'local' || value === 'derived') {
    return value;
  }
  return 'derived';
}

function asVerdict(value: string): CorpusVerdict {
  if (value === 'addressed' || value === 'partial' || value === 'unaddressed' || value === 'unknown') {
    return value;
  }
  return 'unknown';
}

/**
 * Recall permanently learned neural judgments for a normalized query.
 * Returns null on cache miss or if Postgres is unavailable.
 */
export async function recallQueryMemory(
  query: string,
  opts?: { maxAgeMs?: number; textIds?: TextId[]; requireNeural?: boolean }
): Promise<RememberedQuery | null> {
  if (isPackStorageEnabled()) return null;
  const normalized = normalizeBrainQuery(query);
  if (!normalized || normalized.length < 2) return null;

  try {
    const row = await prisma.queryMemory.findUnique({
      where: { normalizedQuery: normalized },
      include: {
        passages: {
          orderBy: { score: 'desc' },
          take: MAX_STORED_PASSAGES_PER_QUERY,
        },
      },
    });
    if (!row || row.passages.length === 0) return null;

    const maxAgeMs = opts?.maxAgeMs ?? DEFAULT_MEMORY_MAX_AGE_MS;
    if (Date.now() - row.updatedAt.getTime() > maxAgeMs) return null;
    if (opts?.requireNeural && !isNeuralSource(row.source)) return null;

    // Bump hitCount asynchronously without blocking the reader.
    void prisma.queryMemory
      .update({
        where: { id: row.id },
        data: { hitCount: { increment: 1 } },
      })
      .catch(() => {});

    const allowedTexts = opts?.textIds && opts.textIds.length > 0 ? new Set<string>(opts.textIds) : null;
    const passages: RememberedPassageScore[] = row.passages
      .filter((p) => !allowedTexts || allowedTexts.has(p.textId))
      .map((p) => ({
        passageKey: p.passageKey,
        textId: p.textId,
        score: p.score,
        source: asScoreSource(p.source),
        stance: p.stance,
      }));

    return {
      normalizedQuery: row.normalizedQuery,
      displayQuery: row.displayQuery,
      verdict: asVerdict(row.verdict),
      corpusVerdicts:
        row.corpusVerdicts && typeof row.corpusVerdicts === 'object'
          ? (row.corpusVerdicts as Partial<Record<TextId, CorpusVerdict>>)
          : {},
      source: asScoreSource(row.source),
      hitCount: row.hitCount,
      passages,
    };
  } catch {
    return null;
  }
}

/**
 * Persist newly judged (query, passage) relevance scores into Postgres so
 * future searches and restarts benefit permanently. Never throws.
 */
export async function rememberQueryJudgments(input: {
  query: string;
  verdict: CorpusVerdict;
  corpusVerdicts?: Partial<Record<TextId, CorpusVerdict>>;
  source: ScoreSource;
  passages: Array<{ passageKey: string; textId: string; score: number; source?: ScoreSource; stance?: string }>;
}): Promise<void> {
  if (isPackStorageEnabled()) return;
  const normalized = normalizeBrainQuery(input.query);
  if (!normalized || normalized.length < 2) return;

  // Only persist meaningful passages; cap to keep table compact.
  const ranked = [...input.passages]
    .filter((p) => p.passageKey && Number.isFinite(p.score) && p.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_STORED_PASSAGES_PER_QUERY);
  if (ranked.length === 0) return;

  try {
    const existing = await prisma.queryMemory.findUnique({
      where: { normalizedQuery: normalized },
      select: { id: true, source: true, corpusVerdicts: true },
    });

    // Do not downgrade a neural memory row with a purely derived fallback.
    if (existing && isNeuralSource(existing.source) && !isNeuralSource(input.source)) {
      return;
    }

    const mergedCorpusVerdicts = {
      ...(existing?.corpusVerdicts && typeof existing.corpusVerdicts === 'object'
        ? (existing.corpusVerdicts as Record<string, string>)
        : {}),
      ...(input.corpusVerdicts ?? {}),
    };

    const memory = await prisma.queryMemory.upsert({
      where: { normalizedQuery: normalized },
      create: {
        normalizedQuery: normalized,
        displayQuery: input.query.trim().slice(0, 240),
        verdict: input.verdict,
        source: input.source,
        corpusVerdicts: mergedCorpusVerdicts,
      },
      update: {
        verdict: input.verdict !== 'unknown' ? input.verdict : undefined,
        source: input.source,
        corpusVerdicts: mergedCorpusVerdicts,
        hitCount: { increment: 1 },
      },
      select: { id: true },
    });

    await Promise.all(
      ranked.map((p) =>
        prisma.queryPassageMemory.upsert({
          where: {
            queryMemoryId_passageKey: {
              queryMemoryId: memory.id,
              passageKey: p.passageKey,
            },
          },
          create: {
            queryMemoryId: memory.id,
            passageKey: p.passageKey,
            textId: p.textId,
            score: Math.max(0, Math.min(1, p.score)),
            source: p.source ?? input.source,
            stance: p.stance ?? 'unrelated',
          },
          update: {
            score: Math.max(0, Math.min(1, p.score)),
            source: p.source ?? input.source,
            ...(p.stance ? { stance: p.stance } : {}),
          },
        })
      )
    );
  } catch {
    // Non-blocking persistence: never break a search on memory write failure.
  }
}

/**
 * Record an anonymized aggregate interaction counter for (query, passageKey).
 */
export async function recordQuerySignal(input: {
  query: string;
  passageKey: string;
  action: SignalAction;
}): Promise<void> {
  if (isPackStorageEnabled()) return;
  const normalized = normalizeBrainQuery(input.query);
  const passageKey = input.passageKey.trim();
  if (!normalized || normalized.length < 2 || !passageKey) return;

  const inc =
    input.action === 'save'
      ? { saveCount: { increment: 1 } }
      : input.action === 'compare'
        ? { compareCount: { increment: 1 } }
        : { clickCount: { increment: 1 } };

  try {
    await prisma.queryPassageSignal.upsert({
      where: {
        normalizedQuery_passageKey: {
          normalizedQuery: normalized,
          passageKey,
        },
      },
      create: {
        normalizedQuery: normalized,
        passageKey,
        clickCount: input.action === 'click' ? 1 : 0,
        saveCount: input.action === 'save' ? 1 : 0,
        compareCount: input.action === 'compare' ? 1 : 0,
      },
      update: {
        ...inc,
        lastSignalAt: new Date(),
      },
    });
  } catch {
    // Best-effort anonymized signal.
  }
}

/**
 * Record an anonymized aggregate co-study edge between two passages.
 */
export async function recordCoStudyPair(
  keyA: string,
  keyB: string,
  kind: PairSignalKind
): Promise<void> {
  if (isPackStorageEnabled()) return;
  const pair = canonicalizePair(keyA, keyB);
  if (!pair) return;
  const [sourcePassageKey, targetPassageKey] = pair;

  const inc =
    kind === 'journey'
      ? { coJourneyCount: { increment: 1 } }
      : kind === 'save'
        ? { coSaveCount: { increment: 1 } }
        : { coCompareCount: { increment: 1 } };

  try {
    await prisma.passagePairSignal.upsert({
      where: {
        sourcePassageKey_targetPassageKey: {
          sourcePassageKey,
          targetPassageKey,
        },
      },
      create: {
        sourcePassageKey,
        targetPassageKey,
        coCompareCount: kind === 'compare' ? 1 : 0,
        coJourneyCount: kind === 'journey' ? 1 : 0,
        coSaveCount: kind === 'save' ? 1 : 0,
      },
      update: {
        ...inc,
        lastSignalAt: new Date(),
      },
    });
  } catch {
    // Best-effort anonymized signal.
  }
}

/**
 * Batch-load bounded study-signal boosts for a query and candidate passage keys.
 */
export async function getSignalBoosts(
  query: string,
  passageKeys: string[]
): Promise<Map<string, number>> {
  const boosts = new Map<string, number>();
  if (isPackStorageEnabled() || passageKeys.length === 0) return boosts;
  const normalized = normalizeBrainQuery(query);
  if (!normalized || normalized.length < 2) return boosts;

  try {
    const rows = await prisma.queryPassageSignal.findMany({
      where: {
        normalizedQuery: normalized,
        passageKey: { in: passageKeys },
      },
      select: {
        passageKey: true,
        clickCount: true,
        saveCount: true,
        compareCount: true,
      },
    });
    for (const row of rows) {
      const b = computeSignalBoost(row);
      if (b > 0) boosts.set(row.passageKey, b);
    }
  } catch {
    // Graceful fallback: no boosts applied.
  }
  return boosts;
}

/**
 * Introspection metrics for `/api/brain/stats`.
 */
export async function getBrainStats(): Promise<BrainStats> {
  if (isPackStorageEnabled()) {
    return {
      learnedQueries: 0,
      learnedPassageLinks: 0,
      querySignals: 0,
      pairSignals: 0,
      zeroProse: true,
      maxSignalBoost: MAX_SIGNAL_BOOST,
    };
  }
  try {
    const [learnedQueries, learnedPassageLinks, querySignals, pairSignals] = await Promise.all([
      prisma.queryMemory.count(),
      prisma.queryPassageMemory.count(),
      prisma.queryPassageSignal.count(),
      prisma.passagePairSignal.count(),
    ]);
    return {
      learnedQueries,
      learnedPassageLinks,
      querySignals,
      pairSignals,
      zeroProse: true,
      maxSignalBoost: MAX_SIGNAL_BOOST,
    };
  } catch {
    return {
      learnedQueries: 0,
      learnedPassageLinks: 0,
      querySignals: 0,
      pairSignals: 0,
      zeroProse: true,
      maxSignalBoost: MAX_SIGNAL_BOOST,
    };
  }
}
