import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SearchResponse } from '@ilm/shared';
import {
  clearSearchResultCache,
  getCachedSearchResult,
  getSearchResultCacheOptIn,
  putCachedSearchResult,
  readPersistedSearchResult,
  resetSearchResultCacheMemory,
  searchResultCacheKey,
  setSearchResultCacheOptIn,
} from './search-result-cache';
import { normalizeQueryKey } from './query-normalize';

const fakeResult = { total: 1, results: [] } as unknown as SearchResponse;

afterEach(() => {
  resetSearchResultCacheMemory();
  vi.restoreAllMocks();
});

describe('normalizeQueryKey (client)', () => {
  it('folds case/whitespace/Latin diacritics, preserves Indic and CJK', () => {
    expect(normalizeQueryKey('  Café  MERCY ')).toBe('cafe mercy');
    expect(normalizeQueryKey('कृष्ण')).toContain('कृष्ण');
    expect(normalizeQueryKey('道德经')).toBe('道德经');
  });
});

describe('searchResultCacheKey', () => {
  it('is stable across case/whitespace variants and changes with fingerprint', () => {
    const a = searchResultCacheKey({ query: 'Mercy', texts: ['quran'], semantic: true, limit: 40, fingerprint: 'fp1' });
    const b = searchResultCacheKey({ query: '  mercy ', texts: ['quran'], semantic: true, limit: 40, fingerprint: 'fp1' });
    const c = searchResultCacheKey({ query: 'mercy', texts: ['quran'], semantic: true, limit: 40, fingerprint: 'fp2' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('separates semantic vs literal and text scope', () => {
    const base = { query: 'mercy', limit: 40, fingerprint: 'fp1' };
    expect(searchResultCacheKey({ ...base, semantic: true })).not.toBe(
      searchResultCacheKey({ ...base, semantic: false })
    );
    expect(searchResultCacheKey({ ...base, semantic: true, texts: ['quran'] })).not.toBe(
      searchResultCacheKey({ ...base, semantic: true, texts: ['nt'] })
    );
  });
});

describe('opt-in flag', () => {
  it('defaults off and round-trips through localStorage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    try {
      expect(getSearchResultCacheOptIn()).toBe(false);
      setSearchResultCacheOptIn(true);
      expect(getSearchResultCacheOptIn()).toBe(true);
      setSearchResultCacheOptIn(false);
      expect(getSearchResultCacheOptIn()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('persisted read resolves null quickly when IndexedDB is unavailable', async () => {
    await expect(readPersistedSearchResult('missing')).resolves.toBeNull();
  });
});

describe('memory cache', () => {
  it('round-trips and expires after TTL', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    putCachedSearchResult('k1', fakeResult);
    expect(getCachedSearchResult('k1')).toBe(fakeResult);
    now.mockReturnValue(1_000_000 + 6 * 60_000);
    expect(getCachedSearchResult('k1')).toBeNull();
  });

  it('clear empties the cache', async () => {
    putCachedSearchResult('k1', fakeResult);
    await clearSearchResultCache();
    expect(getCachedSearchResult('k1')).toBeNull();
  });
});
