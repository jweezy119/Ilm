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

import { isValidTextId } from '@ilm/shared/constants';
import type { TextId } from '@ilm/shared';

export const LOCAL_CORPUS_CACHE_NAME = 'ilm-corpus-v1';
export const MAX_LOCAL_CACHE_ENTRIES = 250;

export interface RecentReadChapter {
  textId: TextId;
  bookId: string;
  bookName: string;
  chapter: number;
  chapterCount: number;
  verseCount: number;
  translationId: string;
}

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

/**
 * The chapters this browser has actually opened.
 *
 * `api.readBook` persists every successful read to `ilm-corpus-v1`, so this is
 * the same cache that serves an offline re-open — not a second "recently read"
 * index that could drift from the text the reader can still reach. The scan is
 * deliberately small (a handful of the newest entries) because the library page
 * should not enumerate the whole corpus cache on mount.
 */
export async function readRecentReadChapters(limit = 5): Promise<RecentReadChapter[]> {
  if (!hasCacheStorage()) return [];
  try {
    const cache = await globalThis.caches.open(LOCAL_CORPUS_CACHE_NAME);
    const readRequests = (await cache.keys()).filter((request) => {
      try {
        return /^\/api\/texts\/[^/]+\/books\/[^/]+\/read$/.test(new URL(request.url).pathname);
      } catch {
        return false;
      }
    });

    const seen = new Set<string>();
    const recent: RecentReadChapter[] = [];
    for (const request of readRequests.slice(-Math.max(limit * 4, limit)).reverse()) {
      const response = await cache.match(request);
      if (!response) continue;
      const data = (await response.json()) as {
        textId?: string;
        bookId?: string;
        bookName?: string;
        chapter?: number;
        chapterCount?: number;
        translationId?: string;
        verses?: unknown[];
      };
      const textId = data.textId;
      if (!data || !textId || !isValidTextId(textId) || !data.bookId || !data.bookName) continue;
      const translationId = data.translationId ?? 'en';
      const key = `${textId}:${data.bookId}:${data.chapter}:${translationId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      recent.push({
        textId,
        bookId: data.bookId,
        bookName: data.bookName,
        chapter: data.chapter ?? 1,
        chapterCount: data.chapterCount ?? 1,
        verseCount: Array.isArray(data.verses) ? data.verses.length : 0,
        translationId,
      });
      if (recent.length >= limit) break;
    }
    return recent;
  } catch {
    return [];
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
