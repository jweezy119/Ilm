/**
 * Word Concordance & Corpus Frequency Service (Zero Prose)
 *
 * Lets a reader who taps any word in `LexiconPanel` immediately see:
 *   1. Exact occurrence counts per corpus (how rare or central the word is)
 *   2. Verbatim sample verses across corpora showing how the texts themselves
 *      use that word in real context.
 *
 * Strictly non-generative: pure corpus counts and verbatim primary passages.
 */

import type { TextId } from '@ilm/shared';
import { prisma } from '../lib/db';
import { searchIndex } from '../search/engine';
import { getPassagesByKeys } from './passage';

const CJK_CHAR = /[\u4E00-\u9FFF]/;

export interface ConcordanceSample {
  passageKey: string;
  textId: TextId;
  reference: string;
  originalText: string;
  translation: string;
}

export interface WordConcordance {
  word: string;
  totalOccurrences: number;
  countsByCorpus: Array<{ textId: string; count: number }>;
  samples: ConcordanceSample[];
}

export function cleanConcordanceWord(raw: string): string {
  return raw
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim();
}

export function minConcordanceLength(word: string): number {
  // Classical Chinese words (e.g. 道, 德) are commonly single CJK characters.
  return CJK_CHAR.test(word) ? 1 : 2;
}

export async function getWordConcordance(
  rawWord: string,
  sampleLimit = 6
): Promise<WordConcordance> {
  const word = cleanConcordanceWord(rawWord);
  if (!word || word.length < minConcordanceLength(word)) {
    return { word, totalOccurrences: 0, countsByCorpus: [], samples: [] };
  }

  const clampedLimit = Math.min(12, Math.max(1, sampleLimit));

  // Postgres 'simple' tsvector does not segment unspaced Classical Chinese clauses,
  // so single-character or compound CJK lookups query the Chinese corpus directly.
  if (CJK_CHAR.test(word)) {
    /*
     * Counted in the database, sampled with a limit.
     *
     * A common character like 道 appears in hundreds of passages, and this used
     * to load every one of them with its full original text and translation just
     * to compute a count and show six. The counts are a grouped aggregate and
     * the samples are one bounded read.
     */
    const where = { language: 'chinese', originalText: { contains: word } };
    const [groups, matches] = await Promise.all([
      prisma.passage.groupBy({ by: ['textId'], where, _count: { _all: true } }),
      prisma.passage.findMany({
        where,
        orderBy: { verseOrder: 'asc' },
        take: clampedLimit,
        select: {
          passageKey: true,
          textId: true,
          bookSlug: true,
          chapterNum: true,
          verseNum: true,
          originalText: true,
          primaryTranslation: true,
        },
      }),
    ]);

    const totalOccurrences = groups.reduce((sum, group) => sum + group._count._all, 0);
    if (totalOccurrences === 0) {
      return { word, totalOccurrences: 0, countsByCorpus: [], samples: [] };
    }
    const countsByCorpus = groups
      .map((group) => ({ textId: group.textId, count: group._count._all }))
      .sort((a, b) => b.count - a.count);
    const samples: ConcordanceSample[] = matches.map((row) => ({
      passageKey: row.passageKey,
      textId: row.textId as TextId,
      reference: `${row.bookSlug} ${row.chapterNum}:${row.verseNum}`,
      originalText: row.originalText,
      translation: row.primaryTranslation,
    }));
    return {
      word,
      totalOccurrences,
      countsByCorpus,
      samples,
    };
  }

  // Examine a wide window so corpus counts reflect real distribution.
  const res = await searchIndex({ term: word, limit: 250, offset: 0 });
  if (!res.hits.length) {
    return { word, totalOccurrences: 0, countsByCorpus: [], samples: [] };
  }

  const byCorpus = new Map<string, number>();
  const sampleKeys: string[] = [];
  const sampledCorpora = new Map<string, number>();

  for (const hit of res.hits) {
    const tid = hit.document.textId;
    byCorpus.set(tid, (byCorpus.get(tid) ?? 0) + 1);
  }

  // Pick diverse samples across corpora (up to 2 per corpus first, then fill).
  for (const hit of res.hits) {
    if (sampleKeys.length >= clampedLimit) break;
    const tid = hit.document.textId;
    if ((sampledCorpora.get(tid) ?? 0) < 2) {
      sampleKeys.push(hit.document.passageKey);
      sampledCorpora.set(tid, (sampledCorpora.get(tid) ?? 0) + 1);
    }
  }
  for (const hit of res.hits) {
    if (sampleKeys.length >= clampedLimit) break;
    if (!sampleKeys.includes(hit.document.passageKey)) {
      sampleKeys.push(hit.document.passageKey);
    }
  }

  const passages = await getPassagesByKeys(sampleKeys);
  const byKey = new Map(passages.map((p) => [p.passageKey, p]));

  const samples: ConcordanceSample[] = sampleKeys
    .map((k) => byKey.get(k))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({
      passageKey: p.passageKey,
      textId: p.textId,
      reference: `${p.book} ${p.chapter}:${p.verse}`,
      originalText: p.originalText,
      translation: p.translation,
    }));

  const countsByCorpus = [...byCorpus.entries()]
    .map(([textId, count]) => ({ textId, count }))
    .sort((a, b) => b.count - a.count);

  return {
    word,
    totalOccurrences: res.count,
    countsByCorpus,
    samples,
  };
}
