/**
 * Link Wave 1 World Traditions (Bhagavad Gita, Dhammapada, Tao Te Ching) into
 * Ilm's CrossReference graph against all 9 corpora at $0 API spend.
 *
 * Every edge is deterministic, idempotent, tagged `detectedBy: 'derived'`,
 * and records exact shared themes and lexical terms in `notes` (zero prose).
 *
 * Usage:
 *   npx tsx scripts/link-world-crossrefs.ts
 */

import { loadLocalEnv } from '../src/lib/env';
import { prisma } from '../src/services/passage';
import { selectWorldCrossRefCandidates, type LinkablePassage } from '../src/services/world-crossrefs';

loadLocalEnv();

async function main(): Promise<void> {
  console.log('[link-world-crossrefs] loading world passages (gita, dhammapada, tao)...');

  const worldRows = await prisma.passage.findMany({
    where: {
      textId: { in: ['gita', 'dhammapada', 'tao'] },
      themes: { some: {} },
    },
    select: {
      id: true,
      passageKey: true,
      textId: true,
      primaryTranslation: true,
      themes: { select: { themeId: true, score: true } },
    },
  });

  const worldPassages: LinkablePassage[] = worldRows.map((r) => ({
    id: r.id,
    passageKey: r.passageKey,
    textId: r.textId,
    translation: r.primaryTranslation,
    themes: r.themes,
  }));

  const worldThemes = [...new Set(worldPassages.flatMap((p) => p.themes.map((t) => t.themeId)))];
  console.log(
    `[link-world-crossrefs] loaded ${worldPassages.length} tagged world passages across ${worldThemes.length} themes`
  );

  // Load high-scoring anchor passages across ALL 9 corpora that share any of these themes.
  const anchorRows = await prisma.passage.findMany({
    where: {
      themes: {
        some: {
          themeId: { in: worldThemes },
          score: { gte: 0.45 },
        },
      },
    },
    select: {
      id: true,
      passageKey: true,
      textId: true,
      primaryTranslation: true,
      themes: { select: { themeId: true, score: true } },
    },
    take: 8000,
  });

  const anchorPassages: LinkablePassage[] = anchorRows.map((r) => ({
    id: r.id,
    passageKey: r.passageKey,
    textId: r.textId,
    translation: r.primaryTranslation,
    themes: r.themes,
  }));

  console.log(`[link-world-crossrefs] loaded ${anchorPassages.length} cross-corpus anchor candidates`);

  const edges = selectWorldCrossRefCandidates(worldPassages, anchorPassages, {
    maxPerWorldPassage: 4,
    minScore: 0.5,
    maxAnchorsPerTheme: 80,
  });

  console.log(`[link-world-crossrefs] upserting ${edges.length} cross-tradition edges...`);

  let upserted = 0;
  const chunkSize = 50;
  for (let i = 0; i < edges.length; i += chunkSize) {
    const chunk = edges.slice(i, i + chunkSize);
    await prisma.$transaction(
      chunk.map((edge) =>
        prisma.crossReference.upsert({
          where: {
            sourcePassageId_targetPassageId_type: {
              sourcePassageId: edge.sourcePassageId,
              targetPassageId: edge.targetPassageId,
              type: edge.type,
            },
          },
          create: {
            sourcePassageId: edge.sourcePassageId,
            targetPassageId: edge.targetPassageId,
            type: edge.type,
            strength: edge.strength,
            direction: edge.direction,
            detectedBy: edge.detectedBy,
            notes: edge.notes,
          },
          update: {
            strength: edge.strength,
            notes: edge.notes,
          },
        })
      )
    );
    upserted += chunk.length;
  }

  console.log(`✅ [link-world-crossrefs] upserted ${upserted} cross-tradition edges.`);
}

main()
  .catch((err) => {
    console.error('[link-world-crossrefs] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
