/**
 * Backfill deterministic word-boundary themes (`PassageTheme`, source: 'derived')
 * for Wave 1 World Traditions (Bhagavad Gita, Dhammapada, Tao Te Ching) so they
 * appear across /explore, /topics, and theme-weighted search.
 *
 * Usage:
 *   npm run classify-world-themes -w @ilm/api
 */

import { loadLocalEnv } from '../src/lib/env';
import { prisma, getPassagesByKeys, setPassageThemesBatch } from '../src/services/passage';
import { localThemeScores } from '../src/services/typesafe';

loadLocalEnv();

async function main(): Promise<void> {
  const rows = await prisma.passage.findMany({
    where: { textId: { in: ['gita', 'dhammapada', 'tao'] } },
    select: { passageKey: true },
  });
  const passages = await getPassagesByKeys(rows.map((r) => r.passageKey));

  console.log(`[classify-world-themes] scoring ${passages.length} passages (gita, dhammapada, tao)`);

  // Ensure every referenced theme exists in `themes` table first.
  const allThemeNames = new Set<string>();
  const batch: Array<{
    passageId: string;
    themes: Array<{ theme: string; score: number; confidence: number; evidence: string[]; source: 'derived' }>;
  }> = [];

  for (const passage of passages) {
    const scored = localThemeScores(passage, 5);
    if (scored.length === 0) continue;
    for (const t of scored) allThemeNames.add(t.theme);
    batch.push({
      passageId: passage.id,
      themes: scored.map((t) => ({
        theme: t.theme,
        score: t.score,
        confidence: t.confidence,
        evidence: t.evidence,
        source: 'derived',
      })),
    });
  }

  for (const name of allThemeNames) {
    await prisma.theme.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }

  const chunkSize = 100;
  for (let i = 0; i < batch.length; i += chunkSize) {
    await setPassageThemesBatch(batch.slice(i, i + chunkSize));
  }

  console.log(
    `✅ [classify-world-themes] tagged ${batch.length}/${rows.length} passages across ${allThemeNames.size} themes.`
  );
}

main()
  .catch((err) => {
    console.error('[classify-world-themes] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
