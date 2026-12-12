/**
 * Deterministic Int8 Quantized Vector Engine (< 5 MB OPFS cap).
 *
 * Projects multilingual text (English, Arabic, Hebrew, Greek, Devanagari, CJK)
 * into a 128-dim signed Int8 unit vector via deterministic FNV-1a signed
 * random projection over normalized tokens + character 3-grams.
 *
 * Storage footprint for 12,200 compact-canon passages:
 *   16-byte header + (12,200 * 128 bytes) = 1,561,616 bytes (~1.49 MiB),
 *   strictly below MAX_VEC_OPFS_BYTES (5 MiB).
 *
 * Zero external dependencies, zero WASM model downloads, zero COEP required.
 */

export const VEC_DIM = 128;
export const VEC_MAGIC = 0x494c4d56; // "ILMV"
export const VEC_SCHEMA_VERSION = 1;
export const VEC_HEADER_BYTES = 16;
export const MAX_VEC_OPFS_BYTES = 5 * 1024 * 1024; // 5 MiB hard ceiling

function fnv1a32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function normalizeForVector(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0590-\u05ff\u0600-\u06ff\u0370-\u03ff\u0900-\u097f\u4e00-\u9fff\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministically quantizes a passage or query into a signed Int8 vector
 * in [-127, 127]. Combines whole tokens (weight 2.0) and character 3-grams
 * (weight 0.6) so morphological variants and cross-script cognates still share
 * cosine signal.
 */
export function quantizeTextToInt8(text: string, dim = VEC_DIM): Int8Array {
  const acc = new Float32Array(dim);
  const norm = normalizeForVector(text);
  if (!norm) return new Int8Array(dim);

  const tokens = norm.split(' ').filter((t) => t.length >= 2);
  for (const tok of tokens) {
    const h1 = fnv1a32(tok, 0x811c9dc5);
    const h2 = fnv1a32(tok, 0x9e3779b1);
    const bucket1 = h1 % dim;
    const sign1 = (h1 & 0x80000000) !== 0 ? 1 : -1;
    acc[bucket1] += sign1 * 2.0;

    const bucket2 = h2 % dim;
    const sign2 = (h2 & 0x80000000) !== 0 ? 1 : -1;
    acc[bucket2] += sign2 * 1.25;

    // Character 3-grams capture roots/stems across English, Arabic, Hebrew, Greek.
    if (tok.length >= 3) {
      const padded = `_${tok}_`;
      for (let i = 0; i <= padded.length - 3; i += 1) {
        const tri = padded.slice(i, i + 3);
        const ht = fnv1a32(tri, 0x27d4eb2d);
        const b = ht % dim;
        const s = (ht & 0x80000000) !== 0 ? 1 : -1;
        acc[b] += s * 0.6;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < dim; i += 1) {
    normSq += acc[i] * acc[i];
  }
  const out = new Int8Array(dim);
  if (normSq <= 1e-12) return out;

  const invNorm = 127 / Math.sqrt(normSq);
  for (let i = 0; i < dim; i += 1) {
    const scaled = Math.round(acc[i] * invNorm);
    out[i] = Math.max(-127, Math.min(127, scaled));
  }
  return out;
}

/**
 * Builds a contiguous Int8 matrix (count * dim bytes) for all passages.
 * Throws VEC_BUDGET_EXCEEDED if the serialized payload would exceed 5 MiB.
 */
export function buildInt8Matrix(texts: readonly string[], dim = VEC_DIM): Int8Array {
  const totalBytes = VEC_HEADER_BYTES + texts.length * dim;
  if (totalBytes > MAX_VEC_OPFS_BYTES) {
    throw new Error(
      `VEC_BUDGET_EXCEEDED: ${totalBytes} bytes exceeds ${MAX_VEC_OPFS_BYTES} byte OPFS vector cap`
    );
  }
  const matrix = new Int8Array(texts.length * dim);
  for (let i = 0; i < texts.length; i += 1) {
    const vec = quantizeTextToInt8(texts[i], dim);
    matrix.set(vec, i * dim);
  }
  return matrix;
}

/**
 * Computes cosine similarity between queryVec and row `rowIndex` of a contiguous
 * Int8 matrix, mapped from [-1, 1] into [0, 1] for downstream unsaturated blending.
 */
export function cosineInt8(
  queryVec: Int8Array,
  matrix: Int8Array,
  rowIndex: number,
  dim = VEC_DIM
): number {
  const offset = rowIndex * dim;
  let dot = 0;
  let qNormSq = 0;
  let dNormSq = 0;
  for (let i = 0; i < dim; i += 1) {
    const q = queryVec[i];
    const d = matrix[offset + i];
    dot += q * d;
    qNormSq += q * q;
    dNormSq += d * d;
  }
  if (qNormSq === 0 || dNormSq === 0) return 0;
  const rawCos = dot / (Math.sqrt(qNormSq) * Math.sqrt(dNormSq));
  // Clamp to [0, 1] so negative orthogonal projections never invert lexical scores.
  return Math.max(0, Math.min(1, (rawCos + 1) / 2));
}

/**
 * Unsaturated multiplicative blend (per AGENTS.md):
 *   lexScore * (1 - weight * (1 - vecSim))
 * Preserves relative ordering among strong hits instead of pinning to 1.00.
 */
export function blendLexicalAndVector(lexScore: number, vecSim: number, weight = 0.25): number {
  const clampedLex = Math.max(0, Math.min(0.99, lexScore));
  const clampedSim = Math.max(0, Math.min(1, vecSim));
  const clampedWeight = Math.max(0, Math.min(0.5, weight));
  const blended = clampedLex * (1 - clampedWeight * (1 - clampedSim));
  return Math.round(Math.min(0.99, blended) * 1000) / 1000;
}

export function encodeInt8Matrix(matrix: Int8Array, count: number, dim = VEC_DIM): Uint8Array {
  const expectedBody = count * dim;
  if (matrix.length !== expectedBody) {
    throw new Error(`SCHEMA_DRIFT: matrix length ${matrix.length} !== ${expectedBody}`);
  }
  const totalBytes = VEC_HEADER_BYTES + expectedBody;
  if (totalBytes > MAX_VEC_OPFS_BYTES) {
    throw new Error(
      `VEC_BUDGET_EXCEEDED: ${totalBytes} bytes exceeds ${MAX_VEC_OPFS_BYTES} byte OPFS vector cap`
    );
  }
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  view.setUint32(0, VEC_MAGIC, false);
  view.setUint32(4, VEC_SCHEMA_VERSION, false);
  view.setUint32(8, count, false);
  view.setUint32(12, dim, false);
  buf.set(new Uint8Array(matrix.buffer, matrix.byteOffset, matrix.byteLength), VEC_HEADER_BYTES);
  return buf;
}

export function decodeInt8Matrix(buf: Uint8Array): { matrix: Int8Array; count: number; dim: number } {
  if (buf.byteLength < VEC_HEADER_BYTES) {
    throw new Error('SCHEMA_DRIFT: vector buffer smaller than header');
  }
  if (buf.byteLength > MAX_VEC_OPFS_BYTES) {
    throw new Error(`VEC_BUDGET_EXCEEDED: vector buffer exceeds ${MAX_VEC_OPFS_BYTES} bytes`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = view.getUint32(0, false);
  const schemaVersion = view.getUint32(4, false);
  const count = view.getUint32(8, false);
  const dim = view.getUint32(12, false);
  if (magic !== VEC_MAGIC || schemaVersion !== VEC_SCHEMA_VERSION) {
    throw new Error(`SCHEMA_DRIFT: invalid vector header magic/version`);
  }
  const expectedBody = count * dim;
  if (buf.byteLength !== VEC_HEADER_BYTES + expectedBody) {
    throw new Error(`SCHEMA_DRIFT: vector payload byte length mismatch`);
  }
  const body = buf.slice(VEC_HEADER_BYTES);
  const matrix = new Int8Array(body.buffer, body.byteOffset, body.byteLength);
  return { matrix, count, dim };
}

export interface FilterSortItem {
  passageKey: string;
  textId: string;
  book: string;
  chapter: number;
  verse: number;
  score: number;
}

export interface FilterSortOptions {
  texts?: readonly string[];
  minScore?: number;
  sortBy?: 'relevance' | 'canonical';
  limit?: number;
}

/**
 * Pure deterministic filter + sort shared between the Dedicated Worker and
 * the synchronous main-thread fallback when Worker is unavailable.
 */
export function filterAndSortHits<T extends FilterSortItem>(
  items: readonly T[],
  opts: FilterSortOptions = {}
): T[] {
  const allowed = opts.texts && opts.texts.length > 0 ? new Set(opts.texts) : null;
  const minScore = opts.minScore ?? 0;
  const filtered = items.filter((item) => {
    if (allowed && !allowed.has(item.textId)) return false;
    if (item.score < minScore) return false;
    return true;
  });

  if (opts.sortBy === 'canonical') {
    filtered.sort((a, b) => {
      if (a.textId !== b.textId) return a.textId.localeCompare(b.textId);
      if (a.book !== b.book) return a.book.localeCompare(b.book);
      if (a.chapter !== b.chapter) return a.chapter - b.chapter;
      return a.verse - b.verse;
    });
  } else {
    filtered.sort((a, b) => b.score - a.score);
  }

  return opts.limit && opts.limit > 0 ? filtered.slice(0, opts.limit) : filtered;
}
