import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearVerdictCache,
  getVerdict,
  getVerdictCacheStats,
  setVerdict,
  verdictCacheKey,
} from '../src/services/verdict-cache';

describe('deterministic verdict cache key', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    clearVerdictCache();
  });

  it('is stable for identical options and changes with mode/query/texts/limit/highRigor/retrieval', () => {
    const base = {
      mode: 'weigh' as const,
      query: 'Is God merciful?',
      texts: ['quran', 'nt'] as const,
      limit: 2,
    };
    expect(verdictCacheKey(base)).toBe(verdictCacheKey({ ...base, texts: ['nt', 'quran'] }));
    expect(verdictCacheKey(base)).not.toBe(verdictCacheKey({ ...base, query: 'Is God compassionate?' }));
    expect(verdictCacheKey(base)).not.toBe(verdictCacheKey({ ...base, mode: 'cross-examine' }));
    expect(verdictCacheKey(base)).not.toBe(verdictCacheKey({ ...base, limit: 3 }));
    expect(verdictCacheKey(base)).not.toBe(verdictCacheKey({ ...base, highRigor: true }));
    expect(verdictCacheKey(base)).not.toBe(
      verdictCacheKey({ ...base, retrievalVersion: 'v4' })
    );
    expect(verdictCacheKey(base)).not.toBe(
      verdictCacheKey({ ...base, exclusions: ['quran'] })
    );
  });

  it('includes policy/model/prompt/concept/fingerprint in the scope', () => {
    const base = { mode: 'weigh' as const, query: 'dharma', texts: ['quran'] as const, limit: 2 };
    const before = verdictCacheKey(base);
    vi.stubEnv('JUDGE_POLICY', 'policy-b');    expect(verdictCacheKey(base)).not.toBe(before);
    vi.stubEnv('JUDGE_MODEL_VERSION', 'judge-b');
    expect(verdictCacheKey(base)).not.toBe(before);
    vi.stubEnv('JUDGE_PROMPT_VERSION', 'prompt-b');
    expect(verdictCacheKey(base)).not.toBe(before);
  });

  it('reports hits/misses and Jev calls avoided', () => {
    const key = verdictCacheKey({ mode: 'weigh', query: 'dharma', texts: ['quran'], limit: 2 });
    clearVerdictCache();
    expect(getVerdict(key)).toBeUndefined();
    setVerdict(key, { ok: true });
    expect(getVerdict(key)).toEqual({ ok: true });
    expect(getVerdictCacheStats()).toMatchObject({ hits: 1, misses: 1, jevCallsAvoided: 1 });
  });

  it('expires after its TTL', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T00:00:00Z') });
    const key = verdictCacheKey({ mode: 'weigh', query: 'dharma', texts: ['quran'], limit: 2 });
    setVerdict(key, { ok: true });
    expect(getVerdict(key)).toEqual({ ok: true });
    vi.advanceTimersByTime(10 * 60_000 + 1);
    expect(getVerdict(key)).toBeUndefined();
    vi.useRealTimers();
  });
});
