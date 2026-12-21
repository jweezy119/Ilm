/**
 * The manifest is generated from Postgres, so the only stale manifest that can
 * slip through is one that is not regenerated. This test recomputes the same
 * counts and compares every field; it is skipped when the suite is explicitly
 * run without a database, but `npm run manifest:check` is the CI/CI-equivalent
 * gate that always uses the local database.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORPUS_MANIFEST } from '../../../packages/shared/src/corpus-manifest';
import { loadLocalEnv } from '../src/lib/env';
import { readCorpusCounts } from '../scripts/corpus-counts';

loadLocalEnv();
const dbEnabled =
  process.env.CORPUS_MANIFEST_DB !== '0' && Boolean(process.env.DATABASE_URL ?? process.env.DIRECT_URL);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'dist', 'coverage', '.git'].includes(entry.name)) return [];
      return walk(path);
    }
    return /\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|prisma)$/.test(entry.name) ? [path] : [];
  });
}

describe.skipIf(!dbEnabled)('corpus manifest', () => {
  it('matches the live database exactly and is not partial', async () => {
    const counts = await readCorpusCounts();
    // CI applies migrations but does not seed the full corpus; the copy scan below
    // still runs there. A seeded non-empty database must match exactly.
    if (counts.passagesCount === 0) return;

    expect(counts.partial).toBe(false);
    expect(counts.problems).toEqual([]);
    expect(CORPUS_MANIFEST.passagesCount).toBe(counts.passagesCount);
    expect(CORPUS_MANIFEST.booksCount).toBe(counts.booksCount);
    expect(CORPUS_MANIFEST.textsCount).toBe(counts.textsCount);
    expect(CORPUS_MANIFEST.traditionsCount).toBe(counts.traditionsCount);
    expect(CORPUS_MANIFEST.partial).toBe(false);
    expect([...CORPUS_MANIFEST.textIds].sort()).toEqual([...counts.textIds].sort());
  });

  it('does not carry the retired legacy counts', () => {
    const serialized = JSON.stringify(CORPUS_MANIFEST);
    for (const stale of ['47,669', '46,464', '62,165', '9 traditions', 'nine traditions']) {
      expect(serialized).not.toContain(stale);
    }
  });

  it('does not carry retired counts in shipped copy', () => {
    const forbidden = ['47,669', '46,464', '62,165', '9 traditions', 'nine traditions', '9-tradition', 'nine-tradition'];
    const stale = walk(repoRoot)
      .filter((file) => !file.endsWith('corpus-manifest.test.ts'))
      .filter((file) => {
        const content = readFileSync(file, 'utf8').toLowerCase();
        return forbidden.some((term) => content.includes(term.toLowerCase()));
      })
      .map((file) => relative(repoRoot, file));

    expect(stale).toEqual([]);
  });
});