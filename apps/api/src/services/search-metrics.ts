/**
 * In-process fast-path metrics for search. Counts and timings only: no raw
 * query text, no user/session identifiers, nothing that leaves the admin ops
 * surface. Surfaced on /api/admin/ops as `searchFastPath`.
 */

const MAX_LATENCY_SAMPLES = 512;

let suggestRequests = 0;
let suggestCacheHits = 0;
let suggestCacheMisses = 0;
let fulltextCacheHits = 0;
let fulltextCacheMisses = 0;
let judgeCacheHits = 0;
let jevCallsAvoided = 0;
let staticExpansionUsed = 0;
const suggestLatencySamples: number[] = [];

function pushLatency(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  suggestLatencySamples.push(ms);
  if (suggestLatencySamples.length > MAX_LATENCY_SAMPLES) suggestLatencySamples.shift();
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

export const searchMetrics = {
  recordSuggestRequest(latencyMs: number, cacheHit: boolean): void {
    suggestRequests += 1;
    if (cacheHit) suggestCacheHits += 1;
    else suggestCacheMisses += 1;
    pushLatency(latencyMs);
  },
  recordFulltextCache(hit: boolean): void {
    if (hit) fulltextCacheHits += 1;
    else fulltextCacheMisses += 1;
  },
  recordJudgeCacheHit(): void {
    judgeCacheHits += 1;
  },
  recordJevCallsAvoided(): void {
    jevCallsAvoided += 1;
  },
  recordStaticExpansion(): void {
    staticExpansionUsed += 1;
    jevCallsAvoided += 1;
  },
};

export interface SearchFastPathMetrics {
  suggest: { requests: number; cacheHits: number; cacheMisses: number; hitRatePct: number; p50Ms: number; p95Ms: number; samples: number };
  fulltextCache: { hits: number; misses: number; hitRatePct: number };
  judgeCacheHits: number;
  jevCallsAvoided: number;
  staticExpansionUsed: number;
}

export function getSearchFastPathMetrics(): SearchFastPathMetrics {
  const sorted = [...suggestLatencySamples].sort((a, b) => a - b);
  const ftTotal = fulltextCacheHits + fulltextCacheMisses;
  return {
    suggest: {
      requests: suggestRequests,
      cacheHits: suggestCacheHits,
      cacheMisses: suggestCacheMisses,
      hitRatePct: suggestCacheHits + suggestCacheMisses === 0 ? 0 : Math.round((100 * suggestCacheHits) / (suggestCacheHits + suggestCacheMisses)),
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      samples: sorted.length,
    },
    fulltextCache: {
      hits: fulltextCacheHits,
      misses: fulltextCacheMisses,
      hitRatePct: ftTotal === 0 ? 0 : Math.round((100 * fulltextCacheHits) / ftTotal),
    },
    judgeCacheHits,
    jevCallsAvoided,
    staticExpansionUsed,
  };
}

/** Test seam. */
export function resetSearchFastPathMetrics(): void {
  suggestRequests = 0;
  suggestCacheHits = 0;
  suggestCacheMisses = 0;
  fulltextCacheHits = 0;
  fulltextCacheMisses = 0;
  judgeCacheHits = 0;
  jevCallsAvoided = 0;
  staticExpansionUsed = 0;
  suggestLatencySamples.length = 0;
}
