import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getLocalIndexState,
  isCompactScopeOnly,
  MIN_REQUIRED_QUOTA_BYTES,
  resetLocalIndexForTests,
  tryLocalCompactSearch,
  type WorkerLike,
} from './local-sqlite';
import {
  COMPACT_SCHEMA_VERSION,
  handleWorkerMessage,
  validateCompactPayload,
  type WorkerRequest,
  type WorkerResponse,
} from '@/workers/local-index.worker';

const WEB_ROOT = join(__dirname, '..', '..');

function makeMockWorker(
  handler: (msg: WorkerRequest) => WorkerResponse | 'THROW_ERROR'
): { worker: WorkerLike; terminated: () => boolean } {
  const msgListeners = new Set<(ev: MessageEvent<WorkerResponse>) => void>();
  const errListeners = new Set<(ev: ErrorEvent) => void>();
  let isTerminated = false;

  const worker: WorkerLike = {
    postMessage(msg) {
      queueMicrotask(() => {
        const result = handler(msg);
        if (result === 'THROW_ERROR') {
          for (const fn of errListeners) {
            fn({ message: 'simulated worker crash' } as ErrorEvent);
          }
          return;
        }
        for (const fn of msgListeners) {
          fn({ data: result } as MessageEvent<WorkerResponse>);
        }
      });
    },
    addEventListener(type, fn) {
      if (type === 'message') msgListeners.add(fn as (ev: MessageEvent<WorkerResponse>) => void);
      else errListeners.add(fn as (ev: ErrorEvent) => void);
    },
    removeEventListener(type, fn) {
      if (type === 'message') msgListeners.delete(fn as (ev: MessageEvent<WorkerResponse>) => void);
      else errListeners.delete(fn as (ev: ErrorEvent) => void);
    },
    terminate() {
      isTerminated = true;
    },
  };

  return { worker, terminated: () => isTerminated };
}

beforeEach(() => {
  resetLocalIndexForTests();
});

describe('PR (d) Dedicated OPFS Worker & Local Search Index', () => {
  it('falls back transparently when feature flag is disabled', async () => {
    const res = await tryLocalCompactSearch('mercy', ['quran'], 10, {
      envFlag: false,
      optInOverride: false,
    });
    expect(res).toBeNull();
    expect(getLocalIndexState().unavailableReason).toBe('feature_disabled');
  });

  it('falls back transparently when requested scope includes non-compact corpora', async () => {
    expect(isCompactScopeOnly(['quran', 'gita'])).toBe(true);
    expect(isCompactScopeOnly(['quran', 'torah'])).toBe(false);
    const res = await tryLocalCompactSearch('mercy', ['quran', 'torah'], 10, {
      envFlag: true,
    });
    expect(res).toBeNull();
  });

  it('falls back transparently when OPFS is unavailable', async () => {
    const res = await tryLocalCompactSearch('mercy', ['quran'], 10, {
      envFlag: true,
      storage: {}, // no getDirectory
    });
    expect(res).toBeNull();
    expect(getLocalIndexState().unavailableReason).toBe('opfs_unavailable');
  });

  it('checks navigator.storage.estimate() before install and falls back when quota is insufficient', async () => {
    const createWorker = vi.fn();
    const res = await tryLocalCompactSearch('mercy', ['quran'], 10, {
      envFlag: true,
      createWorker,
      storage: {
        getDirectory: async () => ({}),
        estimate: async () => ({ quota: MIN_REQUIRED_QUOTA_BYTES, usage: MIN_REQUIRED_QUOTA_BYTES - 1024 }),
      },
    });
    expect(res).toBeNull();
    expect(getLocalIndexState().unavailableReason).toBe('quota_exceeded');
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('falls back to network on worker throw, terminates wedged worker, and exposes localized unavailable copy', async () => {
    const mock = makeMockWorker((msg) => {
      if (msg.type === 'init') {
        return { id: msg.id, ok: true, type: 'init', count: 100, fromOpfs: true, vectorReady: true, vectorBytes: 12816 };
      }
      return 'THROW_ERROR';
    });

    const res = await tryLocalCompactSearch('mercy', ['quran'], 10, {
      envFlag: true,
      createWorker: () => mock.worker,
      storage: {
        getDirectory: async () => ({}),
        estimate: async () => ({ quota: 100 * 1024 * 1024, usage: 0 }),
      },
    });

    expect(res).toBeNull();
    expect(mock.terminated()).toBe(true);
    expect(getLocalIndexState().unavailableReason).toBe('worker_error');

    for (const loc of ['en', 'ar', 'he']) {
      const messages = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8'));
      expect(messages.settings.localIndexUnavailable.length).toBeGreaterThan(10);
    }
  });

  it('serializes worker protocol and calls navigator.storage.persist() ONLY after first successful query', async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const mock = makeMockWorker((msg) => {
      if (msg.type === 'init') {
        expect(persist).not.toHaveBeenCalled(); // Must NOT persist during init
        return { id: msg.id, ok: true, type: 'init', count: 2, fromOpfs: false, vectorReady: true, vectorBytes: 272 };
      }
      if (msg.type === 'search') {
        return {
          id: msg.id,
          ok: true,
          type: 'search',
          total: 1,
          tookMs: 2,
          vectorReranked: true,
          hits: [
            {
              passageKey: 'tao:tao-te-ching:56:1',
              textId: 'tao',
              book: 'Tao Te Ching',
              chapter: 56,
              verse: 1,
              translation: 'Those who know do not speak.',
              score: 0.92,
            },
          ],
        };
      }
      return { id: msg.id, ok: true, type: 'clear' };
    });

    const response = await tryLocalCompactSearch('know speak', ['tao'], 10, {
      envFlag: true,
      createWorker: () => mock.worker,
      storage: {
        getDirectory: async () => ({}),
        estimate: async () => ({ quota: 100 * 1024 * 1024, usage: 0 }),
        persist,
      },
    });

    expect(response?.results).toHaveLength(1);
    expect(response?.results[0]?.passage.passageKey).toBe('tao:tao-te-ching:56:1');
    expect(response?.rerankSource).toBe('derived');
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('detects schema drift between compact payload and expected API shape', async () => {
    expect(() => validateCompactPayload({ schemaVersion: 999, passages: [] })).toThrow(/SCHEMA_DRIFT/);
    expect(() =>
      validateCompactPayload({ schemaVersion: COMPACT_SCHEMA_VERSION, passages: [['bad-tuple']] })
    ).toThrow(/SCHEMA_DRIFT/);

    const status = await handleWorkerMessage({ id: 1, type: 'status' });
    expect(status.ok).toBe(true);
  });

  it('keeps ilm-corpus-v1 passage cache separate and never introduces COEP / SharedArrayBuffer', () => {
    const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const localSqliteCode = stripComments(readFileSync(join(WEB_ROOT, 'src/lib/local-sqlite.ts'), 'utf8'));
    const workerCode = stripComments(readFileSync(join(WEB_ROOT, 'src/workers/local-index.worker.ts'), 'utf8'));
    const nextConfigCode = stripComments(readFileSync(join(WEB_ROOT, 'next.config.js'), 'utf8'));
    const searchClientCode = stripComments(readFileSync(join(WEB_ROOT, 'src/app/[locale]/SearchClient.tsx'), 'utf8'));

    expect(localSqliteCode).not.toContain('ilm-corpus-v1');
    expect(workerCode).not.toContain('ilm-corpus-v1');
    expect(workerCode).not.toContain('SharedArrayBuffer');
    expect(nextConfigCode).not.toContain('Cross-Origin-Embedder-Policy');
    // SearchClient must lazy-import local-sqlite so 0 bytes land on first paint.
    expect(searchClientCode).toContain("import('@/lib/local-sqlite')");
    expect(searchClientCode).not.toMatch(/^import\s+.*from\s+['"]@\/lib\/local-sqlite['"]/m);
  });
});
