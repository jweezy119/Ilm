/**
 * Opt-in client result cache (Phase 2.1): memory LRU + a small bounded
 * IndexedDB store, keyed by normalized query + manifest fingerprint +
 * search options. Behind `NEXT_PUBLIC_ILM_SEARCH_RESULT_CACHE=1` or the
 * Settings opt-in flag; lazy/isolated so no bytes ship on first paint.
 *
 * Deliberately separate from `ilm-corpus-v1` (local-cache.ts), which is
 * reserved for immutable primary-source reads.
 */

import type { SearchResponse, TextId } from '@ilm/shared';
import { normalizeQueryKey } from './query-normalize';

export const SEARCH_RESULT_CACHE_OPT_IN_KEY = 'ilm-search-result-cache-opt-in';
const MAX_MEMORY_ENTRIES = 24;
const MAX_IDB_ENTRIES = 24;
const TTL_MS = 5 * 60_000;
const DB_NAME = 'ilm-search-cache-v1';
const STORE = 'results';

interface Entry {
  value: SearchResponse;
  at: number;
}

const memory = new Map<string, Entry>();

export function isSearchResultCacheEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_ILM_SEARCH_RESULT_CACHE === '1') return true;
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SEARCH_RESULT_CACHE_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSearchResultCacheOptIn(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(SEARCH_RESULT_CACHE_OPT_IN_KEY, '1');
    else {
      window.localStorage.removeItem(SEARCH_RESULT_CACHE_OPT_IN_KEY);
      void clearSearchResultCache();
    }
  } catch {
    // Storage restrictions: cache simply stays off.
  }
}

export function searchResultCacheKey(input: {
  query: string;
  texts?: readonly TextId[];
  semantic: boolean;
  limit: number;
  fingerprint?: string | null;
}): string {
  return [
    'v1',
    input.fingerprint?.trim() || 'unknown',
    normalizeQueryKey(input.query),
    [...(input.texts ?? [])].sort().join(','),
    input.semantic ? 'semantic' : 'literal',
    String(input.limit),
  ].join(':');
}

function fresh(entry: Entry | undefined): Entry | null {
  if (!entry) return null;
  if (Date.now() - entry.at > TTL_MS) return null;
  return entry;
}

export function getCachedSearchResult(key: string): SearchResponse | null {
  const hit = fresh(memory.get(key));
  if (!hit) {
    if (memory.has(key)) memory.delete(key);
    return null;
  }
  memory.delete(key);
  memory.set(key, hit);
  return hit.value;
}

export function putCachedSearchResult(key: string, value: SearchResponse): void {
  memory.delete(key);
  memory.set(key, { value, at: Date.now() });
  while (memory.size > MAX_MEMORY_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
  void idbPut(key, value).catch(() => undefined);
}

export async function readPersistedSearchResult(key: string): Promise<SearchResponse | null> {
  // IndexedDB must never block a search: on a slow/hung store, fall through
  // to the network instead of waiting.
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 300));
  const hit = await Promise.race([idbGet(key).catch(() => null), timeout]);
  const valid = fresh(hit ?? undefined);
  return valid ? valid.value : null;
}

export function getSearchResultCacheOptIn(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SEARCH_RESULT_CACHE_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

export async function clearSearchResultCache(): Promise<void> {
  memory.clear();
  await idbClear().catch(() => undefined);
}

/** Test seam. */
export function resetSearchResultCacheMemory(): void {
  memory.clear();
}

// ---------------------------------------------------------------------------
// Minimal IndexedDB (no dependency; every failure degrades to memory-only)
// ---------------------------------------------------------------------------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

async function idbPut(key: string, value: SearchResponse): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await tx(db, 'readwrite', (s) => s.put({ value, at: Date.now() } as Entry, key));
  const keys = (await tx(db, 'readonly', (s) => s.getAllKeys())) as string[];
  if (keys.length > MAX_IDB_ENTRIES) {
    const db2 = await openDb();
    await tx(db2, 'readwrite', (s) => {
      for (const k of keys.slice(0, keys.length - MAX_IDB_ENTRIES)) s.delete(k);
      return s.getAllKeys() as IDBRequest<string[]>;
    }).catch(() => undefined);
  }
}

async function idbGet(key: string): Promise<Entry | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openDb();
  return (await tx(db, 'readonly', (s) => s.get(key) as IDBRequest<Entry>)) ?? null;
}

async function idbClear(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await tx(db, 'readwrite', (s) => s.clear() as IDBRequest<undefined>);
}
