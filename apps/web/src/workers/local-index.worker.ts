/**
 * Dedicated OPFS Search Worker (Single-Threaded, NO COOP/COEP required).
 *
 * Owns the OPFS FileSystemSyncAccessHandle (`ilm-compact-v1.bin`) exclusively
 * on the worker thread — the UI never touches the file handle, and
 * SharedArrayBuffer is never used so `/embed/*` teacher iframes remain intact.
 *
 * Handles keyword/structural search over the compact canon (~12,200 passages);
 * passage reads continue to use `ilm-corpus-v1` Cache Storage (`local-cache.ts`).
 */

export const COMPACT_SCHEMA_VERSION = 1;
const OPFS_FILE_NAME = 'ilm-compact-v1.bin';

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
  count: number;
  passages: CompactPassageTuple[];
}

export type WorkerRequest =
  | { id: number; type: 'init'; endpoint: string }
  | { id: number; type: 'search'; query: string; texts?: string[]; limit?: number }
  | { id: number; type: 'status' }
  | { id: number; type: 'clear' };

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
  | { id: number; ok: true; type: 'init'; count: number; fromOpfs: boolean }
  | { id: number; ok: true; type: 'search'; hits: LocalSearchHit[]; total: number; tookMs: number }
  | { id: number; ok: true; type: 'status'; ready: boolean; count: number; bytes: number }
  | { id: number; ok: true; type: 'clear' }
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

async function openOpfsHandle(): Promise<SyncAccessHandleLike> {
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
  const fileHandle = await root.getFileHandle(OPFS_FILE_NAME, { create: true });
  if (typeof fileHandle.createSyncAccessHandle !== 'function') {
    throw new Error('OPFS_UNAVAILABLE');
  }
  return fileHandle.createSyncAccessHandle();
}

async function initIndex(endpoint: string): Promise<{ count: number; fromOpfs: boolean }> {
  if (loadedPassages.length > 0) {
    return { count: loadedPassages.length, fromOpfs: true };
  }

  const handle = await openOpfsHandle();
  try {
    const existingSize = handle.getSize();
    if (existingSize > 0) {
      const buf = new Uint8Array(existingSize);
      handle.read(buf, { at: 0 });
      const parsed = validateCompactPayload(JSON.parse(new TextDecoder().decode(buf)));
      storedBytes = existingSize;
      buildIndex(parsed.passages);
      return { count: parsed.passages.length, fromOpfs: true };
    }

    const res = await fetch(endpoint);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching compact canon`);
    const envelope = (await res.json()) as { success?: boolean; data?: unknown };
    const payload = validateCompactPayload(envelope?.data ?? envelope);
    const encoded = new TextEncoder().encode(JSON.stringify(payload));
    handle.truncate(0);
    handle.write(encoded, { at: 0 });
    handle.flush();
    storedBytes = encoded.byteLength;
    buildIndex(payload.passages);
    return { count: payload.passages.length, fromOpfs: false };
  } finally {
    handle.close();
  }
}

function runSearch(query: string, texts?: string[], limit = 20): { hits: LocalSearchHit[]; total: number; tookMs: number } {
  const started = Date.now();
  const qTokens = [...new Set(tokenize(query))];
  if (qTokens.length === 0 || loadedPassages.length === 0) {
    return { hits: [], total: 0, tookMs: Math.max(1, Date.now() - started) };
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

  const ranked = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.min(50, Math.max(1, limit)));

  const hits: LocalSearchHit[] = ranked.map(([idx, rawScore]) => {
    const [passageKey, textId, book, chapter, verse, translation] = loadedPassages[idx];
    return {
      passageKey,
      textId,
      book,
      chapter,
      verse,
      translation,
      score: Math.round(Math.min(0.99, rawScore / maxPossible) * 1000) / 1000,
    };
  });

  return {
    hits,
    total: scores.size,
    tookMs: Math.max(1, Date.now() - started),
  };
}

async function clearOpfs(): Promise<void> {
  loadedPassages = [];
  invertedIndex = new Map();
  storedBytes = 0;
  try {
    const storage = (globalThis as { navigator?: { storage?: { getDirectory?: () => Promise<unknown> } } }).navigator
      ?.storage;
    if (storage?.getDirectory) {
      const root = (await storage.getDirectory()) as { removeEntry?: (name: string) => Promise<void> };
      await root.removeEntry?.(OPFS_FILE_NAME);
    }
  } catch {
    // Ignore if file does not exist.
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
        const res = runSearch(msg.query, msg.texts, msg.limit);
        return { id: msg.id, ok: true, type: 'search', ...res };
      }
      case 'status':
        return {
          id: msg.id,
          ok: true,
          type: 'status',
          ready: loadedPassages.length > 0,
          count: loadedPassages.length,
          bytes: storedBytes,
        };
      case 'clear':
        await clearOpfs();
        return { id: msg.id, ok: true, type: 'clear' };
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
