/**
 * Phase 1 fast paths: literal suggest, script-safe query cache keys, judge
 * output cache, diversity guard and bounded-boost/silence guardrails.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exactQueryKey, normalizeQueryKey } from '../src/lib/query-normalize';
import { getManifestFingerprint, setManifestFingerprint, resetManifestFingerprint } from '../src/lib/corpus-fingerprint';
import { applyDiversityGuard, searchSuggest } from '../src/services/search';
import { applyBrainBoost } from '../src/services/brain';
import { classifySearchIntent } from '../src/services/typesafe';
import { getSearchFastPathMetrics, resetSearchFastPathMetrics } from '../src/services/search-metrics';

beforeEach(() => {
  resetManifestFingerprint();
  resetSearchFastPathMetrics();
});

describe('normalizeQueryKey (script-safe)', () => {
  it('folds case and whitespace only for the exact key', () => {
    expect(exactQueryKey('  Mercy   and  Grace ')).toBe('Mercy and Grace');
  });

  it('folds Arabic vocalisation to the plain spelling', () => {
    expect(normalizeQueryKey('الرَّحْمَٰنِ')).toBe(normalizeQueryKey('الرحمن'));
  });

  it('folds Hebrew pointing to the plain spelling', () => {
    expect(normalizeQueryKey('שָׁלוֹם')).toBe(normalizeQueryKey('שלום'));
  });

  it('folds Greek tonos', () => {
    expect(normalizeQueryKey('Θεοῦ')).toBe(normalizeQueryKey('θεου'));
  });

  it('preserves Sanskrit combining marks (virama, vowel signs)', () => {
    // Stripping these would change the word; the cache key must keep them.
    expect(normalizeQueryKey('कृष्ण')).toContain('कृष्ण');
    expect(normalizeQueryKey('धर्म')).toContain('धर्म');
    expect(normalizeQueryKey('कृष्ण')).not.toBe(normalizeQueryKey('कृष्णा'));
  });

  it('folds Latin diacritics for Pali terms', () => {
    expect(normalizeQueryKey('mettā')).toBe('metta');
  });

  it('preserves Chinese characters', () => {
    expect(normalizeQueryKey('道德经')).toBe('道德经');
    expect(normalizeQueryKey('  道德经  ')).toBe('道德经');
  });

  it('keeps citation references intact apart from case/whitespace', () => {
    expect(normalizeQueryKey('John 3:16')).toBe('john 3:16');
    expect(normalizeQueryKey('QURAN 2:255')).toBe('quran 2:255');
    expect(normalizeQueryKey('mercy')).toBe(normalizeQueryKey('Mercy'));
  });
});

describe('manifest fingerprint partitioning', () => {
  it('defaults to unknown and updates on manifest build', () => {
    expect(getManifestFingerprint()).toBe('unknown');
    setManifestFingerprint('abc123');
    expect(getManifestFingerprint()).toBe('abc123');
    setManifestFingerprint('');
    expect(getManifestFingerprint()).toBe('abc123');
  });
});

describe('searchSuggest literal fast path', () => {
  it('returns deduped citation labels from engine hits only, capped at 10', async () => {
    const calls: unknown[] = [];
    const fake = (async (opts: { term: string; limit?: number }) => {
      calls.push(opts);
      const doc = (book: string, verse: number) => ({
        document: { book, chapter: 1, verse, passageKey: `${book}:1:${verse}` },
        score: 1,
      });
      return {
        hits: [doc('Genesis', 1), doc('Genesis', 1), doc('Exodus', 2), doc('Genesis', 3)],
        count: 4,
        elapsedMs: 1,
        matchMode: 'exact' as const,
      };
    }) as never;
    const out = await searchSuggest('mercy', 10, fake);
    expect(out).toEqual(['Genesis 1:1', 'Exodus 1:2', 'Genesis 1:3']);
    expect(calls[0]).toMatchObject({ term: 'mercy' });
  });

  it('makes zero judge calls regardless of judge availability', async () => {
    const { setJevJudge, resetJevJudge } = await import('../src/services/typesafe-client');
    let judgeCalls = 0;
    setJevJudge({
      id: 'jev',
      label: 'stub',
      available: true,
      reason: 'stub',
      async ask() {
        judgeCalls += 1;
        return { answers: {}, source: 'jev' as const, usage: { inputTokens: 0, outputTokens: 0, costCents: 0, latencyMs: 0 } };
      },
    } as never);
    try {
      const fake = (async () => ({
        hits: [{ document: { book: 'Genesis', chapter: 1, verse: 1, passageKey: 'g:1:1' }, score: 1 }],
        count: 1,
        elapsedMs: 1,
        matchMode: 'exact' as const,
      })) as never;
      expect(await searchSuggest('mercy', 5, fake)).toEqual(['Genesis 1:1']);
      expect(judgeCalls).toBe(0);
    } finally {
      resetJevJudge();
    }
  });

  it('short-circuits short queries without touching the engine', async () => {
    let called = false;
    const fake = (async () => {
      called = true;
      return { hits: [], count: 0, elapsedMs: 0, matchMode: 'exact' as const };
    }) as never;
    expect(await searchSuggest('m', 5, fake)).toEqual([]);
    expect(called).toBe(false);
  });

  it('suggest route uses the fast path, not full searchPassages', () => {
    const route = readFileSync(resolve(__dirname, '../src/routes/search.ts'), 'utf8');
    const suggestBlock = route.slice(route.indexOf("'/api/search/suggest'"), route.indexOf("'/api/search/intent'"));
    expect(suggestBlock).toContain('searchSuggest(q, limit)');
    expect(suggestBlock).not.toContain('searchPassages(');
    expect(suggestBlock).not.toContain('classifySearchIntent');
    expect(suggestBlock).toContain('getManifestFingerprint()');
    expect(suggestBlock).toContain('private, no-store');
    expect(suggestBlock).not.toContain('public, max-age=45');
  });
});

describe('judge output cache', () => {
  it('second identical intent classification is a cache hit with no new judge work', async () => {
    const { setJevJudge, resetJevJudge } = await import('../src/services/typesafe-client');
    let calls = 0;
    setJevJudge({
      id: 'jev',
      label: 'stub',
      available: true,
      reason: 'stub',
      async ask() {
        calls += 1;
        return {
          answers: { intent: { value: 0, probabilities: {}, confidence: 0.9, choice: 'explanation' } },
          source: 'jev' as const,
          usage: { inputTokens: 1, outputTokens: 1, costCents: 1, latencyMs: 1 },
        };
      },
    } as never);
    try {
      const q = 'cacheprobeintent mercy meaning';
      const first = await classifySearchIntent(q);
      const second = await classifySearchIntent(q);
      expect(first.intent).toBe('explanation');
      expect(second).toEqual(first);
      // One judge call total: the repeat came from judgeOutputCache and never
      // reached askJev (so no Jev spend-ledger increment for the repeat).
      expect(calls).toBe(1);
      expect(getSearchFastPathMetrics().judgeCacheHits).toBeGreaterThanOrEqual(1);
    } finally {
      resetJevJudge();
    }
  });
});

describe('diversity guard', () => {
  const item = (passageKey: string, textId: string) => ({ passageKey, textId });

  it('defers excess same-tradition results without dropping any', () => {
    const items = [
      item('q1', 'bukhari'), item('q2', 'bukhari'), item('q3', 'bukhari'), item('q4', 'bukhari'),
      item('n1', 'nt'), item('n2', 'nt'),
    ];
    const out = applyDiversityGuard(items, (i) => i, 2);
    expect(out.map((i) => i.passageKey)).toEqual(['q1', 'q2', 'n1', 'n2', 'q3', 'q4']);
    expect(out).toHaveLength(items.length);
  });

  it('single-tradition scope degrades to input order', () => {
    const items = [item('a', 'quran'), item('b', 'quran'), item('c', 'quran')];
    expect(applyDiversityGuard(items, (i) => i, 1).map((i) => i.passageKey)).toEqual(['a', 'b', 'c']);
  });
});

describe('static expansion (no Jev charge)', () => {
  it('returns a derived theme from the deterministic table, null for unknown queries', async () => {
    const { staticExpansionForQuery, STATIC_EXPANSION_VERSION } = await import('../src/services/static-expansion');
    expect(STATIC_EXPANSION_VERSION).toBe('static-expansion-v1');
    const hit = staticExpansionForQuery('mercy and compassion');
    expect(hit?.theme).toBeTruthy();
    expect(hit?.source).toBe('derived');
    expect(staticExpansionForQuery('zxqwkj')).toBeNull();
  });
});

describe('ranking guardrails', () => {
  it('boosts are bounded and never saturate to 1.0', () => {
    expect(applyBrainBoost(0.99, 10)).toBeLessThanOrEqual(0.99);
    expect(applyBrainBoost(0.5, 999)).toBeLessThanOrEqual(0.99);
  });

  it('boosts never alter an unaddressed (silent) verdict score', () => {
    expect(applyBrainBoost(0.4, 0.12, 'unaddressed')).toBe(0.4);
  });
});
