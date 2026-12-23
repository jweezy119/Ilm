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
import { TEXT_TRADITION_ID } from '../../../packages/shared/src/constants';
import { loadLocalEnv } from '../src/lib/env';
import { getCorpusStats } from '../src/services/passage';
import { readCorpusCounts } from '../scripts/corpus-counts';

loadLocalEnv();
const dbEnabled =
  process.env.CORPUS_MANIFEST_DB !== '0' && Boolean(process.env.DATABASE_URL ?? process.env.DIRECT_URL);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', 'dist', 'coverage', '.git', 'test-results', 'playwright-report'].includes(entry.name)) return [];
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
    expect(CORPUS_MANIFEST.traditionIds).toEqual(counts.traditionIds);
    const expectedTraditionIds = [
      ...new Set(
        counts.textIds
          .map((textId) => TEXT_TRADITION_ID[textId as keyof typeof TEXT_TRADITION_ID])
          .filter((traditionId): traditionId is string => Boolean(traditionId)),
      ),
    ].sort();
    expect(counts.traditionIds).toEqual(expectedTraditionIds);
    expect(CORPUS_MANIFEST.traditionIds).toEqual(expectedTraditionIds);
    expect(CORPUS_MANIFEST.partial).toBe(false);
    expect([...CORPUS_MANIFEST.textIds].sort()).toEqual([...counts.textIds].sort());
  });

  it('exposes per-text tradition ids and distinct tradition totals in corpus stats', async () => {
    const counts = await readCorpusCounts();
    if (counts.passagesCount === 0) return;

    const stats = await getCorpusStats();
    expect(stats.traditionsCount).toBe(counts.traditionsCount);
    expect(stats.traditionIds).toEqual(counts.traditionIds);
    expect(stats.texts).toHaveLength(counts.textsCount);
    expect(stats.texts.find((text) => text.textId === 'quran')?.traditionId).toBe('islam');
    expect(stats.texts.find((text) => text.textId === 'nt')?.traditionId).toBe('christianity');
  });

  it('does not carry the retired legacy counts', () => {
    const serialized = JSON.stringify(CORPUS_MANIFEST);
    for (const stale of ['47,669', '46,464', '62,165', '9 traditions', 'nine traditions']) {
      expect(serialized).not.toContain(stale);
    }
  });

  it('does not carry retired counts in shipped copy', () => {
    const forbidden = [
      '47,669',
      '46,464',
      '62,165',
      '9 traditions',
      'nine traditions',
      '9-tradition',
      'nine-tradition',
      'eleven traditions',
      '11 traditions',
      '11-tradition',
      '9 sacred traditions',
      '11 sacred traditions',
      '9 sacred',
      '11 sacred',
      'أحد عشر تقاليد',
      'التقاليد الأحد عشر',
      'אחד עשר המסורות',
      '11 تقاليد',
      '9 تقاليد',
      '11 מסורות',
      '9 מסורות',
    ];
    const stale = walk(repoRoot)
      .filter(
        (file) =>
          !file.endsWith('corpus-manifest.test.ts') &&
          !file.endsWith('landing-no-api.spec.ts'),
      )
      .filter((file) => {
        const content = readFileSync(file, 'utf8').toLowerCase();
        return forbidden.some((term) => content.includes(term.toLowerCase()));
      })
      .map((file) => relative(repoRoot, file));

    expect(stale).toEqual([]);
  });

  it('locale metadata states the manifest tradition count', () => {
    const readDescription = (locale: string, path: string) => {
      const data = JSON.parse(
        readFileSync(join(repoRoot, 'web/messages', `${locale}.json`), 'utf8'),
      ) as Record<string, any>;
      return path.split('.').reduce<any>((value, key) => value?.[key], data) as string;
    };

    const descriptions = [
      readDescription('ar', 'meta.description'),
      readDescription('he', 'meta.description'),
      readDescription('he', 'verify.description'),
    ];

    for (const description of descriptions) {
      const matches = [...description.matchAll(/(\d+)\s+(?:تقاليد|מסורות)/g)];
      expect(matches.length, description).toBeGreaterThan(0);
      for (const match of matches) {
        expect(match[1], description).toBe(String(CORPUS_MANIFEST.traditionsCount));
      }
    }
  });
});