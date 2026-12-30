import type { TextId } from '@ilm/shared';
import { LruCache } from '../lib/corpus-cache';
import { getManifestFingerprint } from '../lib/corpus-fingerprint';
import { CONCEPT_MAP_VERSION } from './concept-map';

export type VerdictMode = 'weigh' | 'cross-examine';

export interface VerdictCacheInput {
  mode: VerdictMode;
  query: string;
  texts?: readonly TextId[];
  limit?: number;
  exclusions?: readonly string[];
  highRigor?: boolean;
  /** Retrieval/candidate implementation version; bump when selection changes. */
  retrievalVersion?: string;
}

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

function sortedUnique(values: readonly string[] | undefined): string {
  return [...new Set(values ?? [])].sort().join(',');
}

/**
 * Deterministic cache key for a completed weigh/cross-examine response.
 * It intentionally does not include the input kind: the query plus route options
 * determine it, and a cache hit must return before any classification/Jev call.
 */
export function verdictCacheKey(input: VerdictCacheInput): string {
  const policy = (process.env.JUDGE_POLICY ?? process.env.JUDGE_MODE ?? 'jev_first')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  const model = process.env.JUDGE_MODEL_VERSION ?? process.env.TYPESAFE_MODEL ?? 'default';
  const prompt = process.env.JUDGE_PROMPT_VERSION ?? 'v1';
  const parts = [
    'verdict-cache:v2',
    getManifestFingerprint(),
    CONCEPT_MAP_VERSION,
    policy,
    model,
    prompt,
    input.mode,
    input.retrievalVersion ?? 'v1',
    normalizeQuery(input.query),
    sortedUnique(input.texts),
    input.limit ?? 'default',
    sortedUnique(input.exclusions),
    input.highRigor ? '1' : '0',
  ];
  return parts.join('|');
}

const ttlMs = Number(process.env.VERDICT_CACHE_TTL_MS ?? 10 * 60_000);
const verdictCache = new LruCache<unknown>({ ttlMs, max: 256 });
const stats = { hits: 0, misses: 0, jevCallsAvoided: 0 };

export function getVerdictCacheStats() {
  return { ...stats };
}

export function getVerdict<T>(key: string): T | undefined {
  const value = verdictCache.get(key) as T | undefined;
  if (value !== undefined) {
    stats.hits += 1;
    stats.jevCallsAvoided += 1;
    return value;
  }
  stats.misses += 1;
  return undefined;
}

export function setVerdict(key: string, value: unknown): void {
  verdictCache.set(key, value);
}

export function clearVerdictCache(): void {
  verdictCache.clear();
  stats.hits = 0;
  stats.misses = 0;
  stats.jevCallsAvoided = 0;
}
