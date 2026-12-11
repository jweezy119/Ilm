import { afterEach, describe, expect, it } from 'vitest';
import {
  clearLocalCache,
  getLocalCacheStats,
  MAX_LOCAL_CACHE_ENTRIES,
  readLocalCache,
  writeLocalCache,
} from './local-cache';

function createMockCacheStorage() {
  const buckets = new Map<string, Map<string, Response>>();
  return {
    open: async (name: string) => {
      let bucket = buckets.get(name);
      if (!bucket) {
        bucket = new Map();
        buckets.set(name, bucket);
      }
      return {
        match: async (key: string) => {
          const hit = bucket!.get(key);
          return hit ? hit.clone() : undefined;
        },
        put: async (key: string, res: Response) => {
          bucket!.set(key, res);
        },
        keys: async () => [...bucket!.keys()],
        delete: async (key: string) => bucket!.delete(key),
      };
    },
    delete: async (name: string) => buckets.delete(name),
  };
}

const originalCaches = (globalThis as { caches?: unknown }).caches;

afterEach(() => {
  if (originalCaches === undefined) {
    delete (globalThis as { caches?: unknown }).caches;
  } else {
    (globalThis as { caches?: unknown }).caches = originalCaches;
  }
});

describe('local-cache', () => {
  it('degrades gracefully to no-ops when Cache Storage is unavailable', async () => {
    delete (globalThis as { caches?: unknown }).caches;
    await writeLocalCache('/api/texts', { texts: [] });
    expect(await readLocalCache('/api/texts')).toBeNull();
    expect(await getLocalCacheStats()).toEqual({ entries: 0 });
    await expect(clearLocalCache()).resolves.toBeUndefined();
  });

  it('stores, reads, evicts beyond the mobile cap, and clears entries', async () => {
    (globalThis as { caches?: unknown }).caches = createMockCacheStorage();

    await writeLocalCache('/api/passages/by-key/quran:2:1:255', { verse: 255 });
    expect(await readLocalCache<{ verse: number }>('/api/passages/by-key/quran:2:1:255')).toEqual({
      verse: 255,
    });
    expect(await getLocalCacheStats()).toEqual({ entries: 1 });

    // Fill past MAX_LOCAL_CACHE_ENTRIES and verify oldest entry is evicted
    for (let i = 0; i < MAX_LOCAL_CACHE_ENTRIES + 5; i += 1) {
      await writeLocalCache(`/api/passages/by-key/test:1:1:${i}`, { i });
    }
    const stats = await getLocalCacheStats();
    expect(stats.entries).toBeLessThanOrEqual(MAX_LOCAL_CACHE_ENTRIES);
    expect(await readLocalCache('/api/passages/by-key/quran:2:1:255')).toBeNull();

    await clearLocalCache();
    expect(await getLocalCacheStats()).toEqual({ entries: 0 });
  });
});
