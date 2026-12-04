/**
 * Pre-warm Ilm's Zero-Prose Central Brain (`QueryMemory`) with 30 iconic
 * cross-corpus questions so first-time visitors and demos receive instant
 * (<50ms) neural Cross-Examinations.
 *
 * Usage:
 *   npm run brain:warm -w @ilm/api                                   # local DB
 *   npm run brain:warm -w @ilm/api -- --remote https://ilm-api.fly.dev
 *   npm run brain:warm -w @ilm/api -- --remote https://ilm-api.fly.dev --limit 10
 */

import { loadLocalEnv } from '../src/lib/env';

loadLocalEnv();

export const ICONIC_QUESTIONS: readonly string[] = [
  // 6 AskClient starter chips
  'forgiveness of enemies',
  'charity to the poor',
  'creation of light',
  'honouring parents',
  'fasting and restraint',
  'justice for the orphan',
  // 24 high-intent human & scholarly cross-corpus questions
  'mercy and compassion',
  'grief and suffering',
  'usury and interest',
  'prayer and solitude',
  'afterlife and resurrection',
  'hospitality to strangers',
  'humility and pride',
  'truth and lying',
  'covenant and promise',
  'repentance and return',
  'gratitude and thankfulness',
  'peace and reconciliation',
  'seeking wisdom',
  'creation of humanity',
  'temptation and trial',
  'trust in God',
  'envy and jealousy',
  'anger and patience',
  'care for creation',
  'sabbath and rest',
  'almsgiving in secret',
  'modesty and speech',
  'day of judgement',
  'freedom of belief',
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function readStringFlag(args: string[], flag: string): string | null {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return null;
  return args[idx + 1];
}

function readNumFlag(args: string[], flag: string, fallback: number): number {
  const raw = readStringFlag(args, flag);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

async function warmRemote(baseUrl: string, questions: readonly string[], delayMs: number): Promise<void> {
  const origin = baseUrl.replace(/\/$/, '');
  console.log(`[brain:warm] warming ${questions.length} queries against ${origin}`);
  let okCount = 0;
  let failCount = 0;

  for (let i = 0; i < questions.length; i += 1) {
    const q = questions[i];
    const started = Date.now();
    try {
      const res = await fetch(`${origin}/api/cross-examine?q=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(45_000),
      });
      const elapsed = Date.now() - started;
      if (!res.ok) {
        failCount += 1;
        console.log(`  [${i + 1}/${questions.length}] FAIL (${res.status}) "${q}" (${elapsed}ms)`);
      } else {
        const json = (await res.json()) as { data?: { source?: string; resultsByCorpus?: Record<string, unknown> } };
        const corpora = Object.keys(json.data?.resultsByCorpus ?? {}).length;
        okCount += 1;
        console.log(
          `  [${i + 1}/${questions.length}] OK (${json.data?.source ?? 'unknown'}, ${corpora} corpora, ${elapsed}ms) "${q}"`
        );
      }
    } catch (err) {
      failCount += 1;
      console.log(`  [${i + 1}/${questions.length}] ERR "${q}": ${err instanceof Error ? err.message : String(err)}`);
    }
    if (i + 1 < questions.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  console.log(`[brain:warm] done: ok=${okCount}, failed=${failCount}`);
}

async function warmLocal(questions: readonly string[], refresh: boolean): Promise<void> {
  const { initializeOramaIndex } = await import('../src/services/search');
  const { crossExamine, clearCrossExamineCache } = await import('../src/services/cross-examine');
  const { prisma } = await import('../src/services/passage');

  await initializeOramaIndex();

  if (refresh) {
    const normalizedKeys = questions.map((q) => q.trim().toLowerCase().replace(/\s+/g, ' '));
    const deleted = await prisma.queryMemory.deleteMany({
      where: { normalizedQuery: { in: normalizedKeys } },
    });
    clearCrossExamineCache();
    console.log(`[brain:warm] --refresh cleared ${deleted.count} stale QueryMemory rows`);
  }

  console.log(`[brain:warm] warming ${questions.length} queries locally`);
  try {
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      const started = Date.now();
      const res = await crossExamine(q);
      console.log(
        `  [${i + 1}/${questions.length}] OK (${res.source}, ${Object.keys(res.resultsByCorpus).length} corpora, ${Date.now() - started}ms) "${q}"`
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const remote = readStringFlag(args, '--remote');
  const refresh = args.includes('--refresh');
  const limit = Math.max(1, Math.min(ICONIC_QUESTIONS.length, readNumFlag(args, '--limit', ICONIC_QUESTIONS.length)));
  const delayMs = Math.max(0, readNumFlag(args, '--delay-ms', 400));
  const questions = ICONIC_QUESTIONS.slice(0, limit);

  if (remote) {
    await warmRemote(remote, questions, delayMs);
  } else {
    await warmLocal(questions, refresh);
  }
}

main().catch((err) => {
  console.error('[brain:warm] fatal:', err);
  process.exitCode = 1;
});
