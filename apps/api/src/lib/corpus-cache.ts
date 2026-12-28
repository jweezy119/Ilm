/**
 * A bounded cache for the corpus, which does not change while people read it.
 *
 * ## Why
 *
 * Measured, not assumed. With the cross-reference joins gone, a passage still took
 * about 2.5 seconds and a chapter about 3.5, and neither the web-to-API hop nor
 * anything in the process accounted for it: calling the API directly was the same
 * speed. What was left was the database round trip, to a Supabase pooler in
 * another continent, paid several times per request.
 *
 * The observation that makes this worth doing is that the text does not change. A
 * verse's translation, its alternative translations, its original text and its
 * scored themes are all written by ingestion and then left alone. Two readers
 * opening 2:255 are reading the same string, and the second of them did not
 * need the database to find it out.
 *
 * ## What is not cached
 *
 * Cross-references, which are computed per request and may be refreshed on demand,
 * and the reader's own library, which changes whenever they do anything. Caching
 * either would serve a stale answer, which on this app is worse than a slow one:
 * a cross-reference is a claim about what two texts say to each other, and the
 * whole product rests on not claiming something it has not checked.
 *
 * ## Invalidation
 *
 * Time-based, and short enough to notice. Ingestion replaces the corpus, and an
 * operator running one will want the change visible without a redeploy; the
 * scripts that ingest call `invalidateCorpusCache()` when they finish. A restart
 * clears it for free, since it lives in the process.
 */

interface Entry<T> {
  value: T;
  at: number;
  /** Approximate cost of this entry, in whatever unit `weigh` reports. */
  size: number;
}

export interface CorpusCacheOptions<T = unknown> {
  ttlMs: number;
  /** Hard cap on entry count. */
  max: number;
  /**
   * Optional cap on the sum of `weigh` across entries.
   *
   * The count cap alone is not a memory bound: one chapter of 286 verses is a
   * single entry and can be hundreds of kilobytes, so fifteen hundred of them
   * are not fifteen hundred verses. When this is set, the least-recently-used
   * entries are dropped until both caps hold.
   */
  maxBytes?: number;
  /**
   * Approximate cost of one entry. Defaults to 1, i.e. count-only sizing.
   *
   * Method syntax on purpose: it is bivariant, so a cache of concrete values is
   * still assignable where a cache of `unknown` is expected.
   */
  weigh?(value: T): number;
}

/** Least-recently-used, so the books people are actually reading stay resident. */
export class LruCache<T> {
  private readonly store = new Map<string, Entry<T>>();
  private readonly options: CorpusCacheOptions<T>;
  private bytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(options: CorpusCacheOptions<T>) {
    this.options = options;
  }

  get(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) {
      this.misses += 1;
      return undefined;
    }
    if (Date.now() - hit.at > this.options.ttlMs) {
      this.store.delete(key);
      this.bytes -= hit.size;
      this.misses += 1;
      return undefined;
    }
    // Refresh recency: the Map preserves insertion order.
    this.store.delete(key);
    this.store.set(key, hit);
    this.hits += 1;
    return hit.value;
  }

  set(key: string, value: T): void {
    const previous = this.store.get(key);
    if (previous) {
      this.store.delete(key);
      this.bytes -= previous.size;
    }
    const size = this.options.weigh ? this.options.weigh(value) : 1;
    this.store.set(key, { value, at: Date.now(), size });
    this.bytes += size;

    const overBytes = () => this.options.maxBytes !== undefined && this.bytes > this.options.maxBytes;
    while (this.store.size > this.options.max || overBytes()) {
      const oldest = this.store.keys().next();
      if (oldest.done) break;
      const evicted = this.store.get(oldest.value);
      this.store.delete(oldest.value);
      this.bytes -= evicted?.size ?? 0;
    }
  }

  clear(): void {
    this.store.clear();
    this.bytes = 0;
  }

  delete(key: string): boolean {
    const hit = this.store.get(key);
    if (!hit) return false;
    this.store.delete(key);
    this.bytes -= hit.size;
    return true;
  }

  get stats() {
    const total = this.hits + this.misses;
    return {
      size: this.store.size,
      bytes: this.bytes,
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : Math.round((100 * this.hits) / total),
    };
  }
}

const TEN_MINUTES = 10 * 60_000;
const ONE_HOUR = 60 * 60_000;

/**
 * Approximate bytes, from the JSON length in UTF-16 code units.
 *
 * It is an estimate, not a measurement: the point is to stop one long chapter
 * from counting the same as one short verse. It is only paid on a miss, when the
 * database round trip that produced the value already dominates the cost.
 */
function approximateBytes(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Sized by what the corpus actually holds.
 *
 * A chapter of 286 verses is the largest thing cached, so the ceiling is counted
 * in bytes as well as entries: 64 MB holds a few thousand of the longest
 * chapters and costs nothing on an instance with room to spare, whereas an entry
 * cap alone would either waste memory on short verses or evict chapters. Both
 * caps hold at once, so the entry count still bounds the per-entry overhead and
 * the Map bookkeeping.
 */
export const corpusCache = new LruCache<unknown>({
  ttlMs: Number(process.env.CORPUS_CACHE_TTL_MS ?? TEN_MINUTES),
  max: 1500,
  maxBytes: Number(process.env.CORPUS_CACHE_MAX_BYTES ?? 64 * 1024 * 1024),
  weigh: approximateBytes,
});

/** Books and translation lists change only with a re-ingest, so they last longer. */
export const catalogueCache = new LruCache<unknown>({
  ttlMs: Number(process.env.CATALOGUE_CACHE_TTL_MS ?? ONE_HOUR),
  max: 200,
});

/**
 * Deterministic full-text results, keyed by the query and its filters.
 *
 * Only the text-search pass is cached. Judge reranking and Central Brain boosts
 * happen after it and depend on learned state, so they are never stored here:
 * what this holds is exactly what the database alone decides.
 *
 * Bounded in entries AND bytes. An entry carries up to a page of passages
 * with their text, so the byte cap is the real memory bound; the TTL is
 * backstop only, because keys are partitioned by manifest fingerprint —
 * a re-ingest changes the fingerprint (and clears this cache) rather than
 * serving the previous corpus' answers.
 */
export const searchCache = new LruCache<unknown>({
  ttlMs: Number(process.env.SEARCH_CACHE_TTL_MS ?? 300_000),
  max: Number(process.env.SEARCH_CACHE_MAX_ENTRIES ?? 400),
  // Entries carry up to 100 passage documents, so the count cap alone is not
  // a memory bound (long passages are ~1KB each). Both caps hold.
  maxBytes: Number(process.env.SEARCH_CACHE_MAX_BYTES ?? 48 * 1024 * 1024),
  weigh: approximateBytes,
});

/**
 * Judge outputs that depend only on the query text (intent, theme expansion).
 * Keyed by normalized query + judge policy/model version (see query-normalize.ts);
 * a hit never touches the judge, so it never increments the Jev spend ledger.
 * Bounded TTL/LRU; intentionally NOT cleared on corpus invalidation — an intent
 * classification does not change when a passage is added.
 */
export const judgeOutputCache = new LruCache<unknown>({
  ttlMs: Number(process.env.JUDGE_OUTPUT_CACHE_TTL_MS ?? 10 * 60_000),
  max: 256,
});

/**
 * Read through the cache, and describe the cost in one place.
 *
 * A miss is a normal miss: the database is still the source of truth and a
 * cache that changes that would be a different and much worse thing.
 *
 * Concurrent misses for the same key share one load. Without this, a chapter
 * opening for twenty readers at once (or a page that asks for a book and its
 * neighbours in parallel) fires twenty database queries and twenty serializations
 * of the same rows; after the first response lands, the rest are cache hits. The
 * promise is shared, not the result, so a failure is also shared rather than
 * leaving half the callers waiting on a cache entry that never appears.
 */
const inflight = new Map<string, Promise<unknown>>();

export async function cached<T>(key: string, load: () => Promise<T>, store = corpusCache): Promise<T> {
  const hit = store.get(key);
  if (hit !== undefined) return hit as T;

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = load().then(
    (value) => {
      store.set(key, value);
      return value;
    },
    (error) => {
      throw error;
    }
  ).finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, promise);
  return promise;
}

const corpusInvalidators = new Set<() => void>();

/**
 * Register a listener that must run when the corpus is replaced. Route-level
 * snapshots (such as the /api/texts manifest) keep a last-known value so a
 * request during ingest can serve stale data instead of falling over.
 */
export function onCorpusInvalidated(invalidator: () => void): void {
  corpusInvalidators.add(invalidator);
}

/**
 * Drop everything. Called when ingestion finishes, so a re-index is visible at
 * once rather than whenever the oldest entries happen to expire.
 */
export function invalidateCorpusCache(): void {
  corpusCache.clear();
  catalogueCache.clear();
  searchCache.clear();
  for (const invalider of corpusInvalidators) invalider();
}
