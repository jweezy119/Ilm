import { describe, it, expect, beforeEach } from 'vitest';
import {
  VEC_DIM,
  VEC_HEADER_BYTES,
  MAX_VEC_OPFS_BYTES,
  quantizeTextToInt8,
  buildInt8Matrix,
  cosineInt8,
  blendLexicalAndVector,
  encodeInt8Matrix,
  decodeInt8Matrix,
  filterAndSortHits,
} from './quantized-vec';
import { offloadFilterSort, resetLocalIndexForTests, type WorkerLike } from './local-sqlite';
import { handleWorkerMessage } from '@/workers/local-index.worker';

describe('Int8 quantized vector engine (< 5 MiB OPFS cap) & worker offload (PR e)', () => {
  beforeEach(() => {
    resetLocalIndexForTests();
  });

  it('quantizes EN, AR, HE, and EL deterministically into signed Int8 vectors', () => {
    const samples = [
      'Those who know do not speak; those who speak do not know.',
      'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
      'בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם',
      'Ἐν ἀρχῇ ἦν ὁ λόγος καὶ ὁ λόγος ἦν πρὸς τὸν θεόν',
    ];

    for (const s of samples) {
      const v1 = quantizeTextToInt8(s);
      const v2 = quantizeTextToInt8(s);
      expect(v1.length).toBe(VEC_DIM);
      expect(Array.from(v1)).toEqual(Array.from(v2));
      expect(v1.some((x) => x !== 0)).toBe(true);
      for (const val of v1) {
        expect(val).toBeGreaterThanOrEqual(-127);
        expect(val).toBeLessThanOrEqual(127);
      }
    }
  });

  it('ranks semantically/morphologically closer verses higher than unrelated verses', () => {
    const passages = [
      'Silent stillness and quiet meditation bring inner peace to the wise.',
      'The king gathered chariots and bronze shields for battle in the valley.',
      'Those who know remain silent and guard their speech in wisdom.',
    ];
    const matrix = buildInt8Matrix(passages);
    const q = quantizeTextToInt8('silence and wise speech');

    const sim0 = cosineInt8(q, matrix, 0);
    const sim1 = cosineInt8(q, matrix, 1);
    const sim2 = cosineInt8(q, matrix, 2);

    expect(sim2).toBeGreaterThan(sim1);
    expect(sim0).toBeGreaterThan(sim1);
  });

  it('keeps 12,200 compact-canon passages strictly under 5 MiB and rejects overflow', () => {
    const compactBytes = VEC_HEADER_BYTES + 12_200 * VEC_DIM;
    expect(compactBytes).toBeLessThan(MAX_VEC_OPFS_BYTES);
    expect(compactBytes).toBeLessThan(2 * 1024 * 1024); // ~1.49 MiB

    // Oversized count (> 40,960 rows at 128-dim) must throw VEC_BUDGET_EXCEEDED
    const oversizedCount = Math.floor(MAX_VEC_OPFS_BYTES / VEC_DIM) + 10;
    const fakeMatrix = new Int8Array(oversizedCount * VEC_DIM);
    expect(() => encodeInt8Matrix(fakeMatrix, oversizedCount, VEC_DIM)).toThrow(/VEC_BUDGET_EXCEEDED/);
  });

  it('round-trips binary Int8 matrix encoding and rejects corrupted headers', () => {
    const matrix = buildInt8Matrix(['mercy and compassion', 'justice and truth']);
    const encoded = encodeInt8Matrix(matrix, 2, VEC_DIM);
    const decoded = decodeInt8Matrix(encoded);

    expect(decoded.count).toBe(2);
    expect(decoded.dim).toBe(VEC_DIM);
    expect(Array.from(decoded.matrix)).toEqual(Array.from(matrix));

    const bad = new Uint8Array(encoded);
    bad[0] = 0x00;
    expect(() => decodeInt8Matrix(bad)).toThrow(/SCHEMA_DRIFT/);
  });

  it('blends lexical and vector scores without saturating to 1.00', () => {
    const strong = blendLexicalAndVector(0.95, 0.99);
    const medium = blendLexicalAndVector(0.85, 0.99);
    const weakVec = blendLexicalAndVector(0.95, 0.2);

    expect(strong).toBeLessThan(1.0);
    expect(strong).toBeGreaterThan(medium);
    expect(strong).toBeGreaterThan(weakVec);
  });

  it('offloads filterSort to worker when available and falls back synchronously when unavailable', async () => {
    const sample = [
      { passageKey: 'tao:1:56:1', textId: 'tao', book: 'Tao', chapter: 56, verse: 1, score: 0.72 },
      { passageKey: 'quran:2:1:255', textId: 'quran', book: '2', chapter: 1, verse: 255, score: 0.91 },
      { passageKey: 'gita:2:1:47', textId: 'gita', book: '2', chapter: 1, verse: 47, score: 0.45 },
    ];

    // 1. No worker -> synchronous main-thread fallback
    const syncRes = await offloadFilterSort(sample, { texts: ['quran', 'tao'], sortBy: 'relevance' }, { worker: null });
    expect(syncRes.offloaded).toBe(false);
    expect(syncRes.items.map((x) => x.passageKey)).toEqual(['quran:2:1:255', 'tao:1:56:1']);

    // 2. Active worker -> offloaded off main thread
    const listeners = new Set<(ev: MessageEvent) => void>();
    const fakeWorker: WorkerLike = {
      postMessage(msg) {
        void handleWorkerMessage(msg).then((res) => {
          for (const fn of listeners) fn({ data: res } as MessageEvent);
        });
      },
      addEventListener(type, fn) {
        if (type === 'message') listeners.add(fn as (ev: MessageEvent) => void);
      },
      removeEventListener(type, fn) {
        if (type === 'message') listeners.delete(fn as (ev: MessageEvent) => void);
      },
      terminate() {},
    };

    const workerRes = await offloadFilterSort(
      sample,
      { minScore: 0.5, sortBy: 'canonical' },
      { worker: fakeWorker }
    );
    expect(workerRes.offloaded).toBe(true);
    expect(workerRes.items.map((x) => x.passageKey)).toEqual(['quran:2:1:255', 'tao:1:56:1']);

    // Canonical ordering matches direct helper
    expect(workerRes.items).toEqual(filterAndSortHits(sample, { minScore: 0.5, sortBy: 'canonical' }));
  });
});
