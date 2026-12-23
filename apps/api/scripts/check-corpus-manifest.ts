/**
 * Verify the committed manifest against the live database. Exit 1 on any drift.
 *
 * This is the stale-count gate: copy and build can embed a manifest that no
 * longer matches ingest, and this fails loudly instead of a reader discovering
 * a count that is not true.
 */
import { loadLocalEnv } from '../src/lib/env';
import { readCorpusCounts } from './corpus-counts';
import { CORPUS_MANIFEST } from '../../../packages/shared/src/corpus-manifest';

loadLocalEnv();

const counts = await readCorpusCounts();
const expected = {
  passagesCount: counts.passagesCount,
  booksCount: counts.booksCount,
  textsCount: counts.textsCount,
  traditionsCount: counts.traditionsCount,
  traditionIds: counts.traditionIds,
  partial: counts.partial,
};

const mismatches = Object.entries(expected)
  .filter(([key, value]) => {
    const manifestValue = CORPUS_MANIFEST[key as keyof typeof expected];
    if (Array.isArray(value)) {
      const manifestArray = Array.isArray(manifestValue) ? manifestValue : [];
      return JSON.stringify([...(value as string[])].sort()) !==
        JSON.stringify([...manifestArray].sort());
    }
    return manifestValue !== value;
  })
  .map(([key, value]) => `${key}: manifest=${String(CORPUS_MANIFEST[key as keyof typeof expected])} db=${String(value)}`);

if (counts.problems.length > 0) {
  console.error('Corpus integrity problems:');
  for (const problem of counts.problems) console.error(` - ${problem}`);
  process.exitCode = 1;
}

if (mismatches.length > 0) {
  console.error('Manifest is stale:');
  for (const mismatch of mismatches) console.error(` - ${mismatch}`);
  process.exitCode = 1;
}

if (process.exitCode) process.exit(1);

console.log(
  `Manifest OK: ${counts.passagesCount.toLocaleString('en-US')} passages, ${counts.booksCount} books, ` +
    `${counts.textsCount} texts, ${counts.traditionsCount} traditions ` +
    `(${counts.traditionIds.join(', ')}), partial=false`,
);