/**
 * Client Coordinator for the Dedicated OPFS Local Search Index (PR d).
 *
 * Guarantees:
 *   1. Feature-flagged (`NEXT_PUBLIC_ILM_LOCAL_SQLITE=1` or Settings opt-in).
 *   2. Lazy-spawned on first search intent — NEVER loaded on first paint.
 *   3. Quota-checked via `navigator.storage.estimate()` before install.
 *   4. `navigator.storage.persist()` requested ONLY after a local query succeeds once.
 *   5. Worker error channel: any worker throw/crash/schema-drift falls back
 *      transparently to the network API and surfaces `unavailableReason`.
 *   6. Coexistence: handles compact-scope search only; passage reads remain on
 *      `ilm-corpus-v1` Cache Storage (`local-cache.ts`). Zero COOP/COEP headers.
 */

import type { Passage, SearchResponse, TextId } from '@ilm/shared';
import type { WorkerRequest, WorkerResponse } from '@/workers/local-index.worker';
import {
  MAX_VEC_OPFS_BYTES,
  filterAndSortHits,
  type FilterSortItem,
  type FilterSortOptions,
} from './quantized-vec';

export const LOCAL_INDEX_OPT_IN_KEY = 'ilm-local-index-opt-in';
export const MIN_REQUIRED_QUOTA_BYTES = 12 * 1024 * 1024; // 12 MB headroom for compact canon
/** Expanded (multi-text) scopes need proportionally more headroom (Phase 2.2). */
export const EXPANDED_MIN_REQUIRED_QUOTA_BYTES = 64 * 1024 * 1024;
export const COMPACT_TEXT_IDS = new Set<TextId>(['quran', 'gita', 'dhammapada', 'tao', 'enoch']);

export type LocalIndexFallbackReason =
  | 'feature_disabled'
  | 'opfs_unavailable'
  | 'quota_exceeded'
  | 'worker_error'
  | 'schema_drift'
  | null;

export interface LocalIndexState {
  enabled: boolean;
  ready: boolean;
  unavailableReason: LocalIndexFallbackReason;
  persistedRequested: boolean;
}

export interface WorkerLike {
  postMessage(msg: WorkerRequest): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent<WorkerResponse>) => void): void;
  addEventListener(type: 'error', listener: (ev: ErrorEvent) => void): void;
  removeEventListener(type: 'message', listener: (ev: MessageEvent<WorkerResponse>) => void): void;
  removeEventListener(type: 'error', listener: (ev: ErrorEvent) => void): void;
  terminate(): void;
}

export interface LocalIndexDeps {
  createWorker?: () => WorkerLike;
  storage?: {
    estimate?: () => Promise<{ quota?: number; usage?: number }>;
    getDirectory?: () => Promise<unknown>;
    persist?: () => Promise<boolean>;
  };
  envFlag?: boolean;
  optInOverride?: boolean;
  /** Manifest fingerprint the requested pack must match (versioning, Phase 2.2). */
  fingerprint?: string;
  /** Allow non-compact scopes (strict opt-in; default compact-only). */
  expandedScope?: boolean;
}

let activeWorker: WorkerLike | null = null;
let activeScopeKey: string | null = null;
let activeFingerprint: string | null = null;
/** Shared in-flight initialisation, so concurrent searches cannot spawn two workers. */
let workerInit: Promise<WorkerLike | null> | null = null;
let nextRequestId = 1;
let state: LocalIndexState = {
  enabled: false,
  ready: false,
  unavailableReason: null,
  persistedRequested: false,
};

export function resetLocalIndexForTests(): void {
  activeWorker?.terminate();
  activeWorker = null;
  activeScopeKey = null;
  activeFingerprint = null;
  workerInit = null;
  nextRequestId = 1;
  state = {
    enabled: false,
    ready: false,
    unavailableReason: null,
    persistedRequested: false,
  };
}

export function getLocalIndexState(): LocalIndexState {
  return { ...state };
}

export function getLocalIndexOptIn(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LOCAL_INDEX_OPT_IN_KEY) === '1';
  } catch {
    return false;
  }
}

export function setLocalIndexOptIn(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(LOCAL_INDEX_OPT_IN_KEY, '1');
    } else {
      window.localStorage.removeItem(LOCAL_INDEX_OPT_IN_KEY);
      activeWorker?.terminate();
      activeWorker = null;
      workerInit = null;
      state = { enabled: false, ready: false, unavailableReason: null, persistedRequested: false };
    }
  } catch {
    // Ignore storage restrictions.
  }
}

export function isLocalIndexEnabled(deps: LocalIndexDeps = {}): boolean {
  const envEnabled =
    deps.envFlag !== undefined
      ? deps.envFlag
      : process.env.NEXT_PUBLIC_ILM_LOCAL_SQLITE === '1';
  const optIn = deps.optInOverride !== undefined ? deps.optInOverride : getLocalIndexOptIn();
  return envEnabled || optIn;
}

export function isCompactScopeOnly(texts?: readonly TextId[]): boolean {
  if (!texts || texts.length === 0) return false;
  return texts.every((t) => COMPACT_TEXT_IDS.has(t));
}

type WorkerRequestBody =
  | { type: 'init'; endpoint: string }
  | { type: 'search'; query: string; texts?: string[]; limit?: number; semantic?: boolean }
  | { type: 'filterSort'; items: FilterSortItem[]; options?: FilterSortOptions }
  | { type: 'status' }
  | { type: 'clear' };

function sendWorkerRequest(worker: WorkerLike, req: WorkerRequestBody): Promise<WorkerResponse> {
  const id = nextRequestId++;
  const payload = { ...req, id } as WorkerRequest;

  return new Promise<WorkerResponse>((resolve, reject) => {
    const onMessage = (ev: MessageEvent<WorkerResponse>) => {
      if (ev.data?.id !== id) return;
      cleanup();
      resolve(ev.data);
    };
    const onError = (ev: ErrorEvent) => {
      cleanup();
      reject(new Error(ev?.message || 'Worker crashed'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Worker request timed out'));
    }, 15_000);

    function cleanup() {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    }

    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage(payload);
  });
}

function defaultCreateWorker(): WorkerLike {
  return new Worker(new URL('../workers/local-index.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

function isExpandedScopeEnabled(deps: LocalIndexDeps = {}): boolean {
  return deps.expandedScope ?? process.env.NEXT_PUBLIC_ILM_LOCAL_EXPANDED === '1';
}

function scopeKeyFor(texts?: readonly TextId[], deps: LocalIndexDeps = {}): string {
  if (texts?.length && (isExpandedScopeEnabled(deps) || !isCompactScopeOnly(texts))) {
    return [...texts].sort().join(',');
  }
  return 'compact';
}

function endpointFor(scopeKey: string, fingerprint?: string): string {
  const base =
    scopeKey === 'compact' ? '/api/corpus/compact' : `/api/corpus/compact?texts=${encodeURIComponent(scopeKey)}`;
  return fingerprint && fingerprint !== 'unknown' ? `${base}${base.includes('?') ? '&' : '?'}v=${encodeURIComponent(fingerprint)}` : base;
}

async function ensureWorkerReady(
  deps: LocalIndexDeps = {},
  texts?: readonly TextId[]
): Promise<WorkerLike | null> {
  if (!isLocalIndexEnabled(deps)) {
    state = { ...state, enabled: false, ready: false, unavailableReason: 'feature_disabled' };
    return null;
  }
  state = { ...state, enabled: true };

  const scopeKey = scopeKeyFor(texts, deps);
  const desiredFingerprint = deps.fingerprint && deps.fingerprint !== 'unknown' ? deps.fingerprint : null;

  // Scope or corpus-version change: clear the old pack before replacing it,
  // so a stale OPFS file can never be read as the new scope (Phase 2.2).
  if (
    activeWorker &&
    state.ready &&
    ((activeScopeKey !== null && activeScopeKey !== scopeKey) ||
      (desiredFingerprint !== null && activeFingerprint !== null && activeFingerprint !== desiredFingerprint))
  ) {
    try {
      await sendWorkerRequest(activeWorker, { type: 'clear' });
    } catch {
      // Clear is best-effort; terminating still forces a fresh init+fetch below
      // only when OPFS was cleared. If clear failed we fall through to network
      // by marking not-ready rather than silently keeping the old pack.
    }
    activeWorker.terminate();
    activeWorker = null;
    activeScopeKey = null;
    activeFingerprint = null;
    state = { ...state, ready: false };
  }

  if (activeWorker && state.ready) return activeWorker;

  /*
   * Two searches can ask at once. Without this, the second sees `activeWorker`
   * set but `state.ready` still false, spawns another worker, downloads and
   * parses the compact canon again, and overwrites the first one, which is then
   * leaked. They share the in-flight initialisation instead.
   */
  if (workerInit) return workerInit;
  workerInit = initialiseWorker(deps, scopeKey).finally(() => {
    workerInit = null;
  });
  return workerInit;
}

async function initialiseWorker(deps: LocalIndexDeps, scopeKey: string): Promise<WorkerLike | null> {
  const storage =
    deps.storage ??
    (typeof navigator !== 'undefined' ? (navigator.storage as LocalIndexDeps['storage']) : undefined);

  // 1. OPFS + Worker availability check
  const hasWorkerCtor = Boolean(deps.createWorker) || typeof Worker !== 'undefined';
  if (!hasWorkerCtor || !storage || typeof storage.getDirectory !== 'function') {
    state = { ...state, ready: false, unavailableReason: 'opfs_unavailable' };
    return null;
  }

  // 2. Quota check BEFORE downloading or installing the pack (scaled by scope)
  const requiredQuota = scopeKey === 'compact' ? MIN_REQUIRED_QUOTA_BYTES : EXPANDED_MIN_REQUIRED_QUOTA_BYTES;
  if (typeof storage.estimate === 'function') {
    try {
      const est = await storage.estimate();
      const available = (est.quota ?? 0) - (est.usage ?? 0);
      if (est.quota !== undefined && available < requiredQuota) {
        state = { ...state, ready: false, unavailableReason: 'quota_exceeded' };
        return null;
      }
    } catch {
      state = { ...state, ready: false, unavailableReason: 'opfs_unavailable' };
      return null;
    }
  }

  // 3. Lazy-spawn Dedicated Worker and hydrate compact canon into OPFS
  try {
    const worker = (deps.createWorker ?? defaultCreateWorker)();
    activeWorker = worker;
    const res = await sendWorkerRequest(worker, { type: 'init', endpoint: endpointFor(scopeKey, deps.fingerprint) });
    if (!res.ok) {
      worker.terminate();
      activeWorker = null;
      const reason: LocalIndexFallbackReason =
        res.code === 'OPFS_UNAVAILABLE'
          ? 'opfs_unavailable'
          : res.code === 'SCHEMA_DRIFT'
            ? 'schema_drift'
            : 'worker_error';
      state = { ...state, ready: false, unavailableReason: reason };
      return null;
    }
    activeScopeKey = scopeKey;
    activeFingerprint = deps.fingerprint && deps.fingerprint !== 'unknown' ? deps.fingerprint : null;
    state = { ...state, ready: true, unavailableReason: null };
    return worker;
  } catch {
    activeWorker?.terminate();
    activeWorker = null;
    state = { ...state, ready: false, unavailableReason: 'worker_error' };
    return null;
  }
}

/**
 * Attempts a local-first keyword search on the compact canon via the Dedicated
 * OPFS Worker. Returns `null` on ANY fallback condition (feature disabled,
 * non-compact scope, OPFS unavailable, quota exceeded, worker error, or schema
 * drift) so callers transparently fall back to the network API.
 */
export async function tryLocalCompactSearch(
  query: string,
  texts: readonly TextId[],
  limit = 20,
  deps: LocalIndexDeps = {},
  semantic = true
): Promise<SearchResponse | null> {
  if (!isCompactScopeOnly(texts) && !isExpandedScopeEnabled(deps)) return null;

  const worker = await ensureWorkerReady(deps, texts);
  if (!worker) return null;

  try {
    const res = await sendWorkerRequest(worker, {
      type: 'search',
      query,
      texts: [...texts],
      limit,
      semantic,
    });
    if (!res.ok || res.type !== 'search') {
      state = {
        ...state,
        ready: false,
        unavailableReason: !res.ok && res.code === 'SCHEMA_DRIFT' ? 'schema_drift' : 'worker_error',
      };
      worker.terminate();
      activeWorker = null;
      return null;
    }

    // Request persistent storage ONLY after a local query has actually succeeded once.
    if (!state.persistedRequested) {
      state = { ...state, persistedRequested: true };
      const storage =
        deps.storage ??
        (typeof navigator !== 'undefined' ? (navigator.storage as LocalIndexDeps['storage']) : undefined);
      if (typeof storage?.persist === 'function') {
        void storage.persist().catch(() => false);
      }
    }

    return {
      query: {
        query,
        limit,
        offset: 0,
        includeScores: true,
        semantic: Boolean(res.vectorReranked),
        expand: false,
        filters: { texts: [...texts] },
      },
      total: res.total,
      tookMs: res.tookMs,
      verdict: res.hits.length > 0 ? 'addressed' : 'unaddressed',
      rerankSource: 'derived',
      matchMode: 'exact',
      suggestions: [],
      intent: 'unknown',
      intentSource: 'derived',
      widenedTerms: [],
      expandedTheme: null,
      results: res.hits.map((h) => ({
        score: h.score,
        matchedFields: ['translation'],
        highlights: {},
        passage: {
          id: h.passageKey,
          passageKey: h.passageKey,
          textId: h.textId as TextId,
          book: h.book,
          chapter: h.chapter,
          verse: h.verse,
          originalText: '',
          translation: h.translation,
          language: h.textId === 'quran' ? 'arabic' : 'english',
          themes: [],
        } as unknown as Passage,
      })),
    };
  } catch {
    worker.terminate();
    activeWorker = null;
    state = { ...state, ready: false, unavailableReason: 'worker_error' };
    return null;
  }
}

export async function clearLocalSearchIndex(deps: LocalIndexDeps = {}): Promise<void> {
  if (activeWorker) {
    try {
      await sendWorkerRequest(activeWorker, { type: 'clear' });
    } catch {
      // Ignore errors on clear.
    }
    activeWorker.terminate();
    activeWorker = null;
  }
  state = { ...state, ready: false, unavailableReason: null };
  void deps;
}

export interface LocalIndexStatusSnapshot {
  ready: boolean;
  count: number;
  bytes: number;
  vectorReady: boolean;
  vectorBytes: number;
  vectorDim: number;
  withinVectorBudget: boolean;
}

/**
 * Queries the active worker for its current OPFS + Int8 vector footprint.
 */
export async function getLocalIndexStatus(): Promise<LocalIndexStatusSnapshot | null> {
  if (!activeWorker) return null;
  try {
    const res = await sendWorkerRequest(activeWorker, { type: 'status' });
    if (!res.ok || res.type !== 'status') return null;
    return {
      ready: res.ready,
      count: res.count,
      bytes: res.bytes,
      vectorReady: res.vectorReady,
      vectorBytes: res.vectorBytes,
      vectorDim: res.vectorDim,
      withinVectorBudget: res.vectorBytes <= MAX_VEC_OPFS_BYTES,
    };
  } catch {
    return null;
  }
}

/**
 * Explicit user-initiated warmup (from Settings) that downloads/hydrates the
 * OPFS compact canon + Int8 vector matrix and returns the exact storage footprint.
 */
export async function warmupLocalCompactIndex(
  deps: LocalIndexDeps = {}
): Promise<LocalIndexStatusSnapshot | null> {
  const worker = await ensureWorkerReady({ ...deps, optInOverride: true });
  if (!worker) return null;
  return getLocalIndexStatus();
}

/**
 * Offloads client-side filtering and sorting to the Dedicated Worker when
 * available, falling back seamlessly to synchronous execution on the main
 * thread if `Worker` is unavailable or throws.
 */
export async function offloadFilterSort<T extends FilterSortItem>(
  items: readonly T[],
  options: FilterSortOptions = {},
  deps: { worker?: WorkerLike | null } = {}
): Promise<{ items: T[]; offloaded: boolean }> {
  const worker = deps.worker !== undefined ? deps.worker : activeWorker;
  if (!worker) {
    return { items: filterAndSortHits(items, options), offloaded: false };
  }
  try {
    const res = await sendWorkerRequest(worker, {
      type: 'filterSort',
      items: [...items],
      options,
    });
    if (res.ok && res.type === 'filterSort') {
      return { items: res.items as T[], offloaded: true };
    }
  } catch {
    // Fall back to synchronous main-thread filter/sort.
  }
  return { items: filterAndSortHits(items, options), offloaded: false };
}
