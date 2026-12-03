/**
 * CLI runner for the Ilm Central Brain Background Learner.
 *
 * Usage:
 *   npm run brain:learn -w @ilm/api
 *   npm run brain:learn -w @ilm/api -- --max-queries 30 --max-pairs 40
 *   npm run brain:learn -w @ilm/api -- --dry-run
 */

import { loadLocalEnv } from '../src/lib/env';
import { runBrainConsolidation } from '../src/services/brain-learner';
import { initializeOramaIndex } from '../src/services/search';
import { prisma } from '../src/services/passage';

loadLocalEnv();

function readFlag(args: string[], flag: string, fallback: number): number {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return fallback;
  const parsed = Number(args[idx + 1]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const maxQueries = readFlag(args, '--max-queries', 20);
  const maxPairs = readFlag(args, '--max-pairs', 25);

  console.log(
    `[brain:learn] starting consolidation (maxQueries=${maxQueries}, maxPairs=${maxPairs}, dryRun=${dryRun})`
  );

  if (!dryRun && maxQueries > 0) {
    await initializeOramaIndex();
  }

  const summary = await runBrainConsolidation({ maxQueries, maxPairs, dryRun });
  console.log('[brain:learn] summary:', JSON.stringify(summary));
}

main()
  .catch((err) => {
    console.error('[brain:learn] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
