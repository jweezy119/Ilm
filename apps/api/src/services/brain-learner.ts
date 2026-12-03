/**
 * Central Brain Background Learner ("Consolidation Worker")
 *
 * Runs offline or on a schedule (`npm run brain:learn -w @ilm/api`) to:
 *   1. Close knowledge gaps: find frequent or thin-recall queries from
 *      `SearchLog` that do not yet have a neural `QueryMemory` row, and
 *      cross-examine them across all 5 corpora (using local ONNX / Laya).
 *   2. Promote co-studied passage pairs: find top `PassagePairSignal` rows
 *      without a `PassageAffinity` row, compute their 5-dimension affinity
 *      scores, and persist them for instant comparison reuse.
 *
 * Strictly zero-prose: produces only scores, verdicts, and passage edges.
 */

import { prisma, getPassagesByKeys } from './passage';
import { normalizeBrainQuery } from './brain';
import { crossExamine } from './cross-examine';
import { scoreAffinity } from './typesafe';

const BALANCED_WEIGHTS = {
  thematic: 0.2,
  linguistic: 0.2,
  narrative: 0.2,
  theological: 0.2,
  historical: 0.2,
} as const;

export interface BrainLearnOptions {
  maxQueries?: number;
  maxPairs?: number;
  dryRun?: boolean;
}

export interface BrainLearnSummary {
  queriesEvaluated: number;
  queriesSkipped: number;
  pairsScored: number;
  pairsSkipped: number;
  dryRun: boolean;
}

export async function runBrainConsolidation(
  opts: BrainLearnOptions = {}
): Promise<BrainLearnSummary> {
  const maxQueries = Math.max(0, opts.maxQueries ?? 20);
  const maxPairs = Math.max(0, opts.maxPairs ?? 25);
  const dryRun = Boolean(opts.dryRun);

  let queriesEvaluated = 0;
  let queriesSkipped = 0;
  let pairsScored = 0;
  let pairsSkipped = 0;

  // 1. Discover unlearned queries from SearchLog (prioritize frequent & thin-recall)
  if (maxQueries > 0) {
    const recentLogs = await prisma.searchLog.findMany({
      select: { query: true, resultCount: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const queryStats = new Map<string, { display: string; count: number; minResults: number }>();
    for (const log of recentLogs) {
      const norm = normalizeBrainQuery(log.query);
      if (!norm || norm.length < 3) continue;
      const cur = queryStats.get(norm);
      if (cur) {
        cur.count += 1;
        cur.minResults = Math.min(cur.minResults, log.resultCount);
      } else {
        queryStats.set(norm, {
          display: log.query.trim(),
          count: 1,
          minResults: log.resultCount,
        });
      }
    }

    const existingMemories = await prisma.queryMemory.findMany({
      where: { normalizedQuery: { in: [...queryStats.keys()] } },
      select: { normalizedQuery: true, source: true },
    });
    const learnedNeural = new Set(
      existingMemories
        .filter((m) => m.source === 'jev' || m.source === 'laya' || m.source === 'local')
        .map((m) => m.normalizedQuery)
    );

    // Prioritize thin-recall queries first, then highest frequency.
    const candidates = [...queryStats.entries()]
      .filter(([norm]) => !learnedNeural.has(norm))
      .sort((a, b) => {
        const thinA = a[1].minResults < 5 ? 1 : 0;
        const thinB = b[1].minResults < 5 ? 1 : 0;
        if (thinA !== thinB) return thinB - thinA;
        return b[1].count - a[1].count;
      })
      .slice(0, maxQueries);

    for (const [, info] of candidates) {
      if (dryRun) {
        queriesEvaluated += 1;
        continue;
      }
      try {
        await crossExamine(info.display);
        queriesEvaluated += 1;
      } catch {
        queriesSkipped += 1;
      }
    }
  }

  // 2. Promote top co-studied PassagePairSignal rows into PassageAffinity
  if (maxPairs > 0) {
    const topSignals = await prisma.passagePairSignal.findMany({
      orderBy: [{ coCompareCount: 'desc' }, { coJourneyCount: 'desc' }, { coSaveCount: 'desc' }],
      take: maxPairs * 2,
    });

    for (const sig of topSignals) {
      if (pairsScored >= maxPairs) break;
      const [pA, pB] = await getPassagesByKeys([sig.sourcePassageKey, sig.targetPassageKey]);
      if (!pA || !pB) {
        pairsSkipped += 1;
        continue;
      }

      const existing = await prisma.passageAffinity.findUnique({
        where: {
          sourcePassageId_targetPassageId: {
            sourcePassageId: pA.id,
            targetPassageId: pB.id,
          },
        },
        select: { id: true },
      });
      if (existing) {
        pairsSkipped += 1;
        continue;
      }

      if (dryRun) {
        pairsScored += 1;
        continue;
      }

      try {
        const judged = await scoreAffinity(pA, pB, { ...BALANCED_WEIGHTS });
        const { composite: _omit, ...dimensionScores } = judged.value;
        await prisma.passageAffinity.upsert({
          where: {
            sourcePassageId_targetPassageId: {
              sourcePassageId: pA.id,
              targetPassageId: pB.id,
            },
          },
          create: {
            sourcePassageId: pA.id,
            targetPassageId: pB.id,
            scores: dimensionScores,
            confidence: judged.value.composite,
            source: judged.source,
          },
          update: {
            scores: dimensionScores,
            confidence: judged.value.composite,
            source: judged.source,
          },
        });
        pairsScored += 1;
      } catch {
        pairsSkipped += 1;
      }
    }
  }

  return {
    queriesEvaluated,
    queriesSkipped,
    pairsScored,
    pairsSkipped,
    dryRun,
  };
}
