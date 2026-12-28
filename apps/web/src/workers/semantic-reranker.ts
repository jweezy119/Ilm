/**
 * Optional on-device semantic reranker (Phase 3.1) — worker-only, opt-in.
 *
 * The neural embedder is NEVER bundled: it is lazy-imported from a pinned CDN
 * build only after the reader opts in, cached by the browser Cache API, and
 * any failure (no WebGPU/WASM, no quota, offline, CDN down) degrades to the
 * lexical ranking that was already computed. Search never waits on download:
 * the coordinator only calls this once a warmup has already succeeded.
 *
 * Model: Xenova/paraphrase-multilingual-MiniLM-L12-v2 (384-dim, covers the
 * corpus scripts), q8. Scores are blended unsaturated (<=0.99); reranking
 * reorders local hits only and never changes verdict/source labels.
 */

export const SEMANTIC_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
export const SEMANTIC_CACHE_NAME = 'transformers-cache';
const SEMANTIC_CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.2/+esm';
const SEMANTIC_WEIGHT = 0.35;
export const SEMANTIC_TOP_N = 20;

export interface SemanticHit {
  passageKey: string;
  translation: string;
  score: number;
  [key: string]: unknown;
}

type FeatureExtractor = (
  input: string | string[],
  options: { pooling: 'mean'; normalize: boolean }
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

let extractorPromise: Promise<FeatureExtractor> | null = null;
let warmLoadMs: number | null = null;

export function semanticLoadMs(): number | null {
  return warmLoadMs;
}

/** Last warmup outcome, readable from the worker global by diagnostics/tests. */
export function semanticDiagnostic(): { ready: boolean; loadMs: number | null; error?: string } {
  return (globalThis as { __ilmSemantic?: { ready: boolean; loadMs: number | null; error?: string } }).__ilmSemantic ?? { ready: false, loadMs: null };
}

function recordDiagnostic(next: { ready: boolean; loadMs: number | null; error?: string }): void {
  (globalThis as { __ilmSemantic?: typeof next }).__ilmSemantic = next;
}

/** Pure blend+sort (unit-tested): unsaturated, stable, length-preserving. */
export function blendSemanticScores<T extends SemanticHit>(hits: readonly T[], sims: readonly number[]): T[] {
  const blended = hits.map((hit, i) => {
    const sim = Math.max(0, Math.min(1, sims[i] ?? 0));
    const score = Math.min(0.99, hit.score * (1 - SEMANTIC_WEIGHT * (1 - sim)));
    return { hit: score === hit.score ? hit : { ...hit, score: Math.round(score * 1000) / 1000 }, index: i };
  });
  return blended
    .sort((a, b) => b.hit.score - a.hit.score || a.index - b.index)
    .map(({ hit }) => hit);
}

/** Pick exactly one device up front. Pure, so the choice is unit-testable. */
export function pickSemanticDevice(hasAdapter: boolean): 'webgpu' | 'wasm' {
  return hasAdapter ? 'webgpu' : 'wasm';
}

/**
 * Probe for a usable GPU adapter. The probe matters: a *failed* WebGPU
 * session attempt poisons onnxruntime-web in the same module instance —
 * a subsequent WASM retry then fails with the WebGPU error (verified live
 * in Chromium). So we never attempt WebGPU blind; no adapter, no attempt.
 */
async function resolveSemanticDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const gpu = (navigator as { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (!gpu?.requestAdapter) return 'wasm';
    const adapter = await gpu.requestAdapter();
    return pickSemanticDevice(Boolean(adapter));
  } catch {
    return 'wasm';
  }
}

async function loadExtractor(): Promise<FeatureExtractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      // webpackIgnore: keep this out of every bundle; it is a separate,
      // opt-in cached asset fetched only on explicit user enable.
      const mod = (await import(
        /* webpackIgnore: true */ SEMANTIC_CDN_URL as string
      )) as { pipeline: (task: string, model: string, opts: Record<string, unknown>) => Promise<unknown> };
      const device = await resolveSemanticDevice();
      const started = Date.now();
      try {
        return (await mod.pipeline('feature-extraction', SEMANTIC_MODEL, {
          dtype: 'q8',
          device,
        })) as FeatureExtractor;
      } finally {
        warmLoadMs = Date.now() - started;
      }
    })().catch((error) => {
      extractorPromise = null;
      warmLoadMs = null;
      console.warn('[semantic] extractor load failed:', error instanceof Error ? error.message : String(error));
      throw error;
    });
  }
  return extractorPromise;
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  const extractor = await loadExtractor();
  const result = await extractor(texts, { pooling: 'mean', normalize: true });
  const { dims } = result;
  const flat = result.data as Float32Array;
  if (dims.length === 2) {
    const [rows, width] = dims;
    return Array.from({ length: rows }, (_, r) => Array.from(flat.slice(r * width, (r + 1) * width)));
  }
  return [Array.from(flat)];
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return Math.max(0, dot / (Math.sqrt(na) * Math.sqrt(nb)));
}

/** Approximate cached model bytes (best-effort measurement for Settings). */
export async function estimateModelBytes(): Promise<number> {
  try {
    if (typeof caches === 'undefined') return 0;
    const cache = await caches.open(SEMANTIC_CACHE_NAME);
    const keys = await cache.keys();
    let total = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      const len = res?.headers.get('content-length');
      if (len) total += Number(len) || 0;
    }
    return total;
  } catch {
    return 0;
  }
}

/** Download+load the model in the background and measure startup. */
export async function warmupSemanticReranker(): Promise<{ ready: boolean; loadMs: number | null; modelBytes: number }> {
  const started = Date.now();
  try {
    await embedTexts(['warmup']);
    const loadMs = warmLoadMs ?? Date.now() - started;
    recordDiagnostic({ ready: true, loadMs });
    return { ready: true, loadMs, modelBytes: await estimateModelBytes() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[semantic] warmup failed:', message);
    recordDiagnostic({ ready: false, loadMs: null, error: message.slice(0, 500) });
    return { ready: false, loadMs: null, modelBytes: await estimateModelBytes() };
  }
}

const MAX_DOC_VECTORS = 512;
const docVectorCache = new Map<string, number[]>();

export function semanticVectorCacheSize(): number {
  return docVectorCache.size;
}

function cacheDocVector(passageKey: string, vec: number[]): void {
  docVectorCache.delete(passageKey);
  docVectorCache.set(passageKey, vec);
  while (docVectorCache.size > MAX_DOC_VECTORS) {
    const oldest = docVectorCache.keys().next().value;
    if (oldest === undefined) break;
    docVectorCache.delete(oldest);
  }
}

/** Rerank the top-N hits by on-device embedding similarity; rest keep order. */
export async function rerankHitsSemantic<T extends SemanticHit>(
  query: string,
  hits: readonly T[],
  embed: (texts: string[]) => Promise<number[][]> = embedTexts
): Promise<T[]> {
  const top = hits.slice(0, SEMANTIC_TOP_N);
  const rest = hits.slice(SEMANTIC_TOP_N);
  if (top.length === 0) return [...hits];
  // Only passages never embedded in this worker session pay the embed cost
  // again; the query is always fresh. Repeat searches typically re-embed
  // just the query plus a handful of new candidates.
  const misses = top.filter((h) => !docVectorCache.has(h.passageKey));
  const vectors = await embed([query, ...misses.map((h) => h.translation)]);
  const [queryVec, ...missVecs] = vectors;
  misses.forEach((h, i) => {
    if (missVecs[i]) cacheDocVector(h.passageKey, missVecs[i]);
  });
  const sims = top.map((h) => cosine(queryVec, docVectorCache.get(h.passageKey) ?? []));
  const out = [...blendSemanticScores(top, sims), ...rest];
  (globalThis as { __ilmSemanticRerank?: unknown }).__ilmSemanticRerank = {
    applied: true,
    topBefore: top.slice(0, 3).map((h) => h.passageKey),
    topAfter: out.slice(0, 3).map((h) => h.passageKey),
    sims: sims.slice(0, 5).map((s) => Math.round(s * 1000) / 1000),
  };
  return out;
}

/** Drop the loaded extractor and the cached model asset. */
export async function clearSemanticReranker(): Promise<void> {
  extractorPromise = null;
  warmLoadMs = null;
  docVectorCache.clear();
  try {
    if (typeof caches !== 'undefined') await caches.delete(SEMANTIC_CACHE_NAME);
  } catch {
    // Best-effort: browser may retain cache until eviction.
  }
}
