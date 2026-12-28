/**
 * Dedicated OPFS Search Worker (Single-Threaded, NO COOP/COEP required).
 *
 * Owns the OPFS FileSystemSyncAccessHandle files exclusively on the worker
 * thread:
 *   - `ilm-compact-v1.bin`: compact canon passages + inverted index (~12,200 passages)
 *   - `ilm-compact-vec-int8-v1.bin`: 128-dim Int8 quantized matrix (hard <= 5 MiB cap)
 *
 * The UI never touches file handles, SharedArrayBuffer is never used (keeping
 * `/embed/*` teacher iframes intact), and passage reads remain on separate
 * Cache Storage (`local-cache.ts`).
 */

import {
  VEC_DIM,
  MAX_VEC_OPFS_BYTES,
  buildInt8Matrix,
  quantizeTextToInt8,
  cosineInt8,
  blendLexicalAndVector,
  encodeInt8Matrix,
  decodeInt8Matrix,
  filterAndSortHits,
  type FilterSortItem,
  type FilterSortOptions,
} from '../lib/quantized-vec';

export const COMPACT_SCHEMA_VERSION = 1;
const OPFS_FILE_NAME = 'ilm-compact-v1.bin';
const OPFS_VEC_FILE_NAME = 'ilm-compact-vec-int8-v1.bin';

export type CompactPassageTuple = [
  passageKey: string,
  textId: string,
  book: string,
  chapter: number,
  verse: number,
  translation: string,
];

export interface CompactCanonPayload {
  schemaVersion: number;
  scope: string;
  /** Manifest fingerprint the pack was built against (Phase 2.2 versioning). */
  fingerprint?: string;
  count: number;
  passages: CompactPassageTuple[];
}

import {
  clearSemanticReranker,
  estimateModelBytes,
  rerankHitsSemantic,
  semanticLoadMs,
  warmupSemanticReranker,
  type SemanticHit,
} from './semantic-reranker';

export type WorkerRequest =
  | { id: number; type: 'init'; endpoint: string }
  | { id: number; type: 'search'; query: string; texts?: string[]; limit?: number; semantic?: boolean }
  | { id: number; type: 'filterSort'; items: FilterSortItem[]; options?: FilterSortOptions }
  | { id: number; type: 'status' }
  | { id: number; type: 'clear' }
  | { id: number; type: 'semanticWarmup' }
  | { id: number; type: 'semanticRerank'; query: string; hits: SemanticHit[] }
  | { id: number; type: 'semanticClear' };

export interface LocalSearchHit {
  passageKey: string;
  textId: string;
  book: string;
  chapter: number;
  verse: number;
  translation: string;
  score: number;
}

export type WorkerResponse =
  | { id: number; ok: true; type: 'init'; count: number; fromOpfs: boolean; vectorReady: boolean; vectorBytes: number }
  | { id: number; ok: true; type: 'search'; hits: LocalSearchHit[]; total: number; tookMs: number; vectorReranked: boolean }
  | { id: number; ok: true; type: 'filterSort'; items: FilterSortItem[]; tookMs: number }
  | {
      id: number;
      ok: true;
      type: 'status';
      ready: boolean;
      count: number;
      bytes: number;
      vectorReady: boolean;
      vectorBytes: number;
      vectorDim: number;
      fingerprint?: string | null;
      semanticReady?: boolean;
      semanticLoadMs?: number | null;
      semanticModelBytes?: number;
    }
  | { id: number; ok: true; type: 'clear' }
  | { id: number; ok: true; type: 'semanticWarmup'; ready: boolean; loadMs: number | null; modelBytes: number }
  | { id: number; ok: true; type: 'semanticRerank'; hits: LocalSearchHit[]; applied: boolean; latencyMs: number }
  | { id: number; ok: true; type: 'semanticClear' }
  | { id: number; ok: false; code: 'OPFS_UNAVAILABLE' | 'SCHEMA_DRIFT' | 'WORKER_ERROR'; error: string };

interface SyncAccessHandleLike {
  getSize(): number;
  read(buffer: Uint8Array, options?: { at?: number }): number;
  write(buffer: Uint8Array, options?: { at?: number }): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
}

let loadedPassages: CompactPassageTuple[] = [];
let invertedIndex = new Map<string, number[]>();
let storedBytes = 0;
let loadedFingerprint: string | null = null;

let vectorMatrix: Int8Array | null = null;
let vectorDim = VEC_DIM;
let vectorBytes = 0;

function tokenize(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\u0900-\u097f\u4e00-\u9fff\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function validateCompactPayload(raw: unknown): CompactCanonPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('SCHEMA_DRIFT: payload is not an object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== COMPACT_SCHEMA_VERSION) {
    throw new Error(`SCHEMA_DRIFT: expected schemaVersion ${COMPACT_SCHEMA_VERSION}, got ${String(obj.schemaVersion)}`);
  }
  if (!Array.isArray(obj.passages)) {
    throw new Error('SCHEMA_DRIFT: passages must be an array');
  }
  for (let i = 0; i < Math.min(obj.passages.length, 25); i += 1) {
    const row = obj.passages[i];
    if (
      !Array.isArray(row) ||
      row.length !== 6 ||
      typeof row[0] !== 'string' ||
      typeof row[1] !== 'string' ||
      typeof row[2] !== 'string' ||
      typeof row[3] !== 'number' ||
      typeof row[4] !== 'number' ||
      typeof row[5] !== 'string'
    ) {
      throw new Error(`SCHEMA_DRIFT: malformed passage tuple at index ${i}`);
    }
  }
  return obj as unknown as CompactCanonPayload;
}

function buildIndex(passages: CompactPassageTuple[]): void {
  loadedPassages = passages;
  const next = new Map<string, number[]>();
  for (let i = 0; i < passages.length; i += 1) {
    const seen = new Set(tokenize(passages[i][5]));
    for (const tok of seen) {
      const list = next.get(tok);
      if (list) list.push(i);
      else next.set(tok, [i]);
    }
  }
  invertedIndex = next;
}

type OpfsRoot = {
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
    getFile?: () => Promise<File>;
    move?: (name: string) => Promise<void>;
  }>;
  removeEntry?: (name: string) => Promise<void>;
};

async function getOpfsRoot(): Promise<OpfsRoot> {
  const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<unknown> } } }).navigator?.storage;
  if (!storage || typeof storage.getDirectory !== 'function') throw new Error('OPFS_UNAVAILABLE');
  return (await storage.getDirectory()) as OpfsRoot;
}

/**
 * Atomic file replace: write `<name>.tmp`, then move it over `<name>`
 * (FileSystemFileHandle.move, Chrome 122+), falling back to a copy when
 * move is unavailable. A crash mid-write now leaves the old pack intact
 * instead of a truncated one.
 */
async function writeOpfsFileAtomic(fileName: string, bytes: Uint8Array): Promise<void> {
  const tmpName = `${fileName}.tmp`;
  const tmp = await openOpfsHandle(tmpName);
  try {
    tmp.truncate(0);
    tmp.write(bytes, { at: 0 });
    tmp.flush();
  } finally {
    tmp.close();
  }
  const root = await getOpfsRoot();
  const tmpHandle = await root.getFileHandle(tmpName);
  if (typeof tmpHandle.move === 'function') {
    try {
      await tmpHandle.move(fileName);
      return;
    } catch {
      // Fall through to copy.
    }
  }
  if (typeof tmpHandle.getFile === 'function') {
    const buf = new Uint8Array(await (await tmpHandle.getFile()).arrayBuffer());
    const main = await openOpfsHandle(fileName);
    try {
      main.truncate(0);
      main.write(buf, { at: 0 });
      main.flush();
    } finally {
      main.close();
    }
    try {
      await root.removeEntry?.(tmpName);
    } catch {
      // Leftover tmp is inert; overwritten on next write.
    }
    return;
  }
  throw new Error('OPFS_UNAVAILABLE');
}

async function openOpfsHandle(fileName: string): Promise<SyncAccessHandleLike> {
  const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<unknown> } } }).navigator
    ?.storage;
  if (!storage || typeof storage.getDirectory !== 'function') {
    throw new Error('OPFS_UNAVAILABLE');
  }
  const root = (await storage.getDirectory()) as {
    getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
      createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
    }>;
  };
  const fileHandle = await root.getFileHandle(fileName, { create: true });
  if (typeof fileHandle.createSyncAccessHandle !== 'function') {
    throw new Error('OPFS_UNAVAILABLE');
  }
  return fileHandle.createSyncAccessHandle();
}

async function loadOrBuildVectorIndex(passages: CompactPassageTuple[]): Promise<void> {
  // Respect the hard <= 5 MiB OPFS cap; if the corpus somehow exceeds it,
  // stay lexical-only without failing the worker.
  const estimatedBytes = 16 + passages.length * VEC_DIM;
  if (estimatedBytes > MAX_VEC_OPFS_BYTES) {
    vectorMatrix = null;
    vectorBytes = 0;
    return;
  }

  let handle: SyncAccessHandleLike | null = null;
  let pendingEncoded: Uint8Array | null = null;
  try {
    handle = await openOpfsHandle(OPFS_VEC_FILE_NAME);
    const existingSize = handle.getSize();
    if (existingSize > 0 && existingSize <= MAX_VEC_OPFS_BYTES) {
      const buf = new Uint8Array(existingSize);
      handle.read(buf, { at: 0 });
      const decoded = decodeInt8Matrix(buf);
      if (decoded.count === passages.length && decoded.dim === VEC_DIM) {
        vectorMatrix = decoded.matrix;
        vectorDim = decoded.dim;
        vectorBytes = existingSize;
        return;
      }
    }

    const texts = passages.map((p) => p[5]);
    const matrix = buildInt8Matrix(texts, VEC_DIM);
    const encoded = encodeInt8Matrix(matrix, passages.length, VEC_DIM);
    vectorMatrix = matrix;
    vectorDim = VEC_DIM;
    vectorBytes = encoded.byteLength;
    pendingEncoded = encoded;
  } catch {
    // Non-fatal: build in-memory Int8 matrix if OPFS secondary file is unavailable,
    // or degrade cleanly to lexical-only if quantization fails.
    try {
      const matrix = buildInt8Matrix(
        passages.map((p) => p[5]),
        VEC_DIM
      );
      vectorMatrix = matrix;
      vectorDim = VEC_DIM;
      vectorBytes = 16 + matrix.byteLength;
    } catch {
      vectorMatrix = null;
      vectorBytes = 0;
    }
  } finally {
    handle?.close();
  }
  // Atomic persist after the read handle is closed; failure keeps the
  // in-memory matrix and simply re-derives next load.
  if (pendingEncoded) {
    await writeOpfsFileAtomic(OPFS_VEC_FILE_NAME, pendingEncoded).catch(() => undefined);
  }
}

async function initIndex(
  endpoint: string
): Promise<{ count: number; fromOpfs: boolean; vectorReady: boolean; vectorBytes: number }> {
  if (loadedPassages.length > 0) {
    return {
      count: loadedPassages.length,
      fromOpfs: true,
      vectorReady: vectorMatrix !== null,
      vectorBytes,
    };
  }

  const handle = await openOpfsHandle(OPFS_FILE_NAME);
  let fromOpfs = false;
  let fetchedEncoded: Uint8Array | null = null;
  try {
    const existingSize = handle.getSize();
    if (existingSize > 0) {
      const buf = new Uint8Array(existingSize);
      handle.read(buf, { at: 0 });
      const parsed = validateCompactPayload(JSON.parse(new TextDecoder().decode(buf)));
      storedBytes = existingSize;
      loadedFingerprint = parsed.fingerprint ?? null;
      buildIndex(parsed.passages);
      fromOpfs = true;
    } else {
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching compact canon`);
      const envelope = (await res.json()) as { success?: boolean; data?: unknown };
      const payload = validateCompactPayload(envelope?.data ?? envelope);
      loadedFingerprint = payload.fingerprint ?? null;
      fetchedEncoded = new TextEncoder().encode(JSON.stringify(payload));
      storedBytes = fetchedEncoded.byteLength;
      buildIndex(payload.passages);
      fromOpfs = false;
    }
  } finally {
    handle.close();
  }
  // Write after closing the read handle: the atomic move needs it closed.
  if (fetchedEncoded) await writeOpfsFileAtomic(OPFS_FILE_NAME, fetchedEncoded);

  await loadOrBuildVectorIndex(loadedPassages);

  return {
    count: loadedPassages.length,
    fromOpfs,
    vectorReady: vectorMatrix !== null,
    vectorBytes,
  };
}

function runSearch(
  query: string,
  texts?: string[],
  limit = 20,
  semantic = true
): { hits: LocalSearchHit[]; total: number; tookMs: number; vectorReranked: boolean } {
  const started = Date.now();
  const qTokens = [...new Set(tokenize(query))];
  if (qTokens.length === 0 || loadedPassages.length === 0) {
    return { hits: [], total: 0, tookMs: Math.max(1, Date.now() - started), vectorReranked: false };
  }

  const allowedTexts = texts && texts.length > 0 ? new Set(texts) : null;
  const scores = new Map<number, number>();
  const N = loadedPassages.length;

  for (const tok of qTokens) {
    const postings = invertedIndex.get(tok);
    if (!postings) continue;
    const idf = Math.log(1 + N / (1 + postings.length));
    for (const idx of postings) {
      if (allowedTexts && !allowedTexts.has(loadedPassages[idx][1])) continue;
      scores.set(idx, (scores.get(idx) ?? 0) + idf);
    }
  }

  const maxPossible = qTokens.reduce((sum, tok) => {
    const df = invertedIndex.get(tok)?.length ?? 0;
    return sum + Math.log(1 + N / (1 + df));
  }, 0.0001);

  const clampedLimit = Math.min(50, Math.max(1, limit));
  const useVectors = semantic && vectorMatrix !== null && vectorMatrix.length === N * vectorDim;
  const qVec = useVectors ? quantizeTextToInt8(query, vectorDim) : null;

  let candidates: Array<[number, number]>;
  let vectorReranked = false;

  if (scores.size > 0) {
    // Filter-then-rerank: take top 200 lexical candidates and rerank with Int8 cosine.
    const pool = [...scores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 200);

    if (useVectors && qVec && vectorMatrix) {
      vectorReranked = true;
      candidates = pool
        .map(([idx, rawScore]): [number, number] => {
          const lexNorm = Math.min(0.99, rawScore / maxPossible);
          const vecSim = cosineInt8(qVec, vectorMatrix!, idx, vectorDim);
          return [idx, blendLexicalAndVector(lexNorm, vecSim, 0.25)];
        })
        .sort((a, b) => b[1] - a[1])
        .slice(0, clampedLimit);
    } else {
      candidates = pool
        .slice(0, clampedLimit)
        .map(([idx, rawScore]): [number, number] => [
          idx,
          Math.round(Math.min(0.99, rawScore / maxPossible) * 1000) / 1000,
        ]);
    }
  } else if (useVectors && qVec && vectorMatrix) {
    // Zero exact lexical hits: scan Int8 matrix off the main thread for semantic candidates.
    vectorReranked = true;
    const scanned: Array<[number, number]> = [];
    for (let i = 0; i < N; i += 1) {
      if (allowedTexts && !allowedTexts.has(loadedPassages[i][1])) continue;
      const sim = cosineInt8(qVec, vectorMatrix, i, vectorDim);
      if (sim >= 0.62) {
        scanned.push([i, Math.round(Math.min(0.92, sim * 0.85) * 1000) / 1000]);
      }
    }
    scanned.sort((a, b) => b[1] - a[1]);
    candidates = scanned.slice(0, clampedLimit);
  } else {
    candidates = [];
  }

  const hits: LocalSearchHit[] = candidates.map(([idx, finalScore]) => {
    const [passageKey, textId, book, chapter, verse, translation] = loadedPassages[idx];
    return {
      passageKey,
      textId,
      book,
      chapter,
      verse,
      translation,
      score: finalScore,
    };
  });

  return {
    hits,
    total: scores.size > 0 ? scores.size : candidates.length,
    tookMs: Math.max(1, Date.now() - started),
    vectorReranked,
  };
}

async function clearOpfs(): Promise<void> {
  loadedPassages = [];
  invertedIndex = new Map();
  storedBytes = 0;
  loadedFingerprint = null;
  vectorMatrix = null;
  vectorBytes = 0;
  try {
    const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<unknown> } } }).navigator
      ?.storage;
    if (storage?.getDirectory) {
      const root = (await storage.getDirectory()) as { removeEntry?: (name: string) => Promise<void> };
      await root.removeEntry?.(OPFS_FILE_NAME).catch(() => {});
      await root.removeEntry?.(OPFS_VEC_FILE_NAME).catch(() => {});
    }
  } catch {
    // Ignore if files do not exist.
  }
}

export async function handleWorkerMessage(msg: WorkerRequest): Promise<WorkerResponse> {
  try {
    switch (msg.type) {
      case 'init': {
        const res = await initIndex(msg.endpoint);
        return { id: msg.id, ok: true, type: 'init', ...res };
      }
      case 'search': {
        const res = runSearch(msg.query, msg.texts, msg.limit, msg.semantic ?? true);
        return { id: msg.id, ok: true, type: 'search', ...res };
      }
      case 'filterSort': {
        const started = Date.now();
        const items = filterAndSortHits(msg.items, msg.options);
        return { id: msg.id, ok: true, type: 'filterSort', items, tookMs: Math.max(1, Date.now() - started) };
      }
      case 'status':
        return {
          id: msg.id,
          ok: true,
          type: 'status',
          ready: loadedPassages.length > 0,
          count: loadedPassages.length,
          bytes: storedBytes,
          vectorReady: vectorMatrix !== null,
          vectorBytes,
          vectorDim,
          fingerprint: loadedFingerprint,
          semanticReady: semanticLoadMs() !== null,
          semanticLoadMs: semanticLoadMs(),
          semanticModelBytes: await estimateModelBytes().catch(() => 0),
        };
      case 'clear':
        await clearOpfs();
        return { id: msg.id, ok: true, type: 'clear' };
      case 'semanticWarmup': {
        const res = await warmupSemanticReranker();
        return { id: msg.id, ok: true, type: 'semanticWarmup', ...res };
      }
      case 'semanticRerank': {
        const started = Date.now();
        try {
          const hits = await rerankHitsSemantic(msg.query, msg.hits);
          return { id: msg.id, ok: true, type: 'semanticRerank', hits: hits as unknown as LocalSearchHit[], applied: true, latencyMs: Date.now() - started };
        } catch {
          return { id: msg.id, ok: true, type: 'semanticRerank', hits: msg.hits as unknown as LocalSearchHit[], applied: false, latencyMs: Date.now() - started };
        }
      }
      case 'semanticClear':
        await clearSemanticReranker();
        return { id: msg.id, ok: true, type: 'semanticClear' };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = message.startsWith('OPFS_UNAVAILABLE')
      ? 'OPFS_UNAVAILABLE'
      : message.startsWith('SCHEMA_DRIFT')
        ? 'SCHEMA_DRIFT'
        : 'WORKER_ERROR';
    return { id: msg.id, ok: false, code, error: message };
  }
}

// Attach listener only when running inside a real Dedicated Worker context.
if (typeof self !== 'undefined' && typeof (self as { postMessage?: unknown }).postMessage === 'function') {
  self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
    void handleWorkerMessage(event.data).then((response) => {
      (self as unknown as Worker).postMessage(response);
    });
  });
}
