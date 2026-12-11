/**
 * Device-local persistent speed cache for immutable primary-source data.
 *
 * Uses the browser Cache API (`ilm-corpus-v1`) so previously opened passages,
 * chapters, book lists, published lexicon definitions, and shared figures load
 * in ~1–3ms straight from the user's device — surviving tab reloads, PWA
 * relaunches, and flaky mobile signals.
 *
 * Strictly reserved for immutable primary-source endpoints. Live search,
 * weighing, citation audits, and Savant deep-read responses are never stored
 * here, preserving Ilm's rule against stale answers.
 */

export const LOCAL_CORPUS_CACHE_NAME = 'ilm-corpus-v1';
export const MAX_LOCAL_CACHE_ENTRIES = 250;

function hasCacheStorage(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.caches !== 'undefined';
}

function cacheUrlFor(path: string): string {
  const origin =
    typeof globalThis !== 'undefined' && 'location' in globalThis && globalThis.location?.origin
      ? globalThis.location.origin
      : 'https://ilm.local';
  return `${origin}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function readLocalCache<T>(path: string): Promise<T | null> {
  if (!hasCacheStorage()) return null;
  try {
    const cache = await globalThis.caches.open(LOCAL_CORPUS_CACHE_NAME);
    const hit = await cache.match(cacheUrlFor(path));
    if (!hit) return null;
    return (await hit.json()) as T;
  } catch {
    return null;
  }
}

export async function writeLocalCache(path: string, value: unknown): Promise<void> {
  if (!hasCacheStorage()) return;
  try {
    const cache = await globalThis.caches.open(LOCAL_CORPUS_CACHE_NAME);
    const url = cacheUrlFor(path);
    const response = new Response(JSON.stringify(value), {
      headers: { 'content-type': 'application/json' },
    });
    await cache.put(url, response);

    // Keep storage bounded on mobile devices (FIFO eviction).
    const keys = await cache.keys();
    if (keys.length > MAX_LOCAL_CACHE_ENTRIES) {
      const excess = keys.length - MAX_LOCAL_CACHE_ENTRIES;
      await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
    }
  } catch {
    // Private browsing or quota errors must never break reading.
  }
}

export async function getLocalCacheStats(): Promise<{ entries: number }> {
  if (!hasCacheStorage()) return { entries: 0 };
  try {
    const cache = await globalThis.caches.open(LOCAL_CORPUS_CACHE_NAME);
    const keys = await cache.keys();
    return { entries: keys.length };
  } catch {
    return { entries: 0 };
  }
}

export async function clearLocalCache(): Promise<void> {
  if (!hasCacheStorage()) return;
  try {
    await globalThis.caches.delete(LOCAL_CORPUS_CACHE_NAME);
    await globalThis.caches.delete('ilm-corpus-v4');
  } catch {
    // Ignore storage errors.
  }
}
