import type {
  Alignment,
  BookMetadata,
  ComparisonRequest,
  CorpusVerdict,
  CrossRef,
  CrossExaminationResponse,
  HistoricalContext,
  LexiconLookup,
  LicenseInfo,
  ObservabilitySnapshot,
  WorkspaceBundle,
  Passage,
  PassageJourney,
  Recommendation,
  RecommendationWeights,
  ScoreBreakdown,
  SearchResponse,
  TextId,
  Figure,
  FigureSummary,
  ThemeComparison,
  ThemeJourneyStep,
  Topic,
  PassageCitations,
  ResolvedCitation,
  LibraryEntry,
  RelatedPassages,
  JourneySummary,
  JourneyGraph,
  JourneyProgress,
  DiscoveryCheck,
  TextAuditResult,
  SavantDeepReadResult,
  SavantScopeId,
  SavantQuota,
  WeighResponse,
} from '@ilm/shared';

/** The comparison options the API accepts, as the client sends them. */
type CompareOptions = ComparisonRequest['options'];

/**
 * API client.
 *
 * Requests go to the relative /api path, which next.config.js rewrites to the
 * Fastify server. One origin in development means no CORS preflight and no
 * leaking an internal API host into the browser bundle.
 */

import { readLocalCache, writeLocalCache } from './local-cache';

const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** True for 429 responses; callers should show a retry affordance, not a fault. */
export function isRateLimitError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 429;
}

/** Gateway statuses a rolling deploy briefly returns while the API moves. */
const RETRYABLE_STATUS = new Set([502, 503, 504]);
const MAX_ATTEMPTS = 3;

/**
 * Only idempotent methods are retried.
 *
 * A 502/503/504 from the proxy usually means the request never reached the API,
 * but it can also mean it reached it and the answer was lost. Retrying a read
 * costs nothing; retrying a write could apply it twice. POSTs fail fast.
 */
function retriesFor(method: string): number {
  return method === 'GET' || method === 'HEAD' || method === 'PUT' || method === 'DELETE' ? MAX_ATTEMPTS : 1;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Short, jittered backoff: long enough to outlast a DNS blip, short enough to hide. */
const backoffMs = (attempt: number) => 150 * 2 ** (attempt - 1) + Math.random() * 100;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const attempts = retriesFor(method);
  let response: Response | null = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...init,
        // Only when there is a body to describe. Sending
        // `content-type: application/json` with no body — which every GET and
        // every DELETE here did — makes Fastify reject the request outright with
        // FST_ERR_CTP_EMPTY_JSON_BODY, so removing a saved passage failed with a
        // 400 that looked like a server fault rather than a header problem.
        ...(init?.body === undefined ? {} : { headers: { 'content-type': 'application/json', ...init?.headers } }),
      });
    } catch (error) {
      // Caller cancelled (SearchClient aborts stale searches): never retry,
      // never surface as a network failure.
      if (init?.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
        throw new ApiError(0, 'ABORTED', 'Request cancelled');
      }
      if (attempt < attempts) {
        await sleep(backoffMs(attempt));
        continue;
      }
      throw new ApiError(0, 'NETWORK_ERROR', `Could not reach the Ilm API at ${path}. Is it running?`);
    }

    if (!RETRYABLE_STATUS.has(response.status) || attempt === attempts) break;
    // Release the unread body before trying again, so the connection can be
    // reused rather than held open by a discarded response.
    await response.body?.cancel().catch(() => undefined);
    await sleep(backoffMs(attempt));
  }

  const settled = response as Response;
  const payload = await settled.json().catch(() => null);

  if (!settled.ok || payload?.success === false) {
    const error = payload?.error ?? {};
    const retryAfter = Number(settled.headers.get('retry-after'));
    throw new ApiError(
      settled.status,
      error.code ?? 'ERROR',
      error.message ?? `Request failed with ${settled.status}`,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined
    );
  }

  return payload.data as T;
}

const get = <T>(path: string, init?: RequestInit) => request<T>(path, init);
const post = <T>(path: string, body: unknown, init?: RequestInit) =>
  request<T>(path, { ...init, method: 'POST', body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });

/**
 * Bounded client-side read cache with in-flight request deduplication.
 *
 * Cuts repeat navigations (e.g. Topics, Concept Starters, Journey Graphs, and
 * immutable passages) down to 0ms while keeping mutations strictly fresh via
 * explicit prefix invalidation.
 */
const MAX_READ_CACHE = 120;
const readCache = new Map<string, { value: unknown; expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

function cachedGet<T>(path: string, ttlMs: number, persistLocal = false): Promise<T> {
  const now = Date.now();
  const hit = readCache.get(path);
  if (hit && hit.expiresAt > now) {
    // Refresh LRU recency
    readCache.delete(path);
    readCache.set(path, hit);
    return Promise.resolve(hit.value as T);
  }
  if (hit) readCache.delete(path);

  const pending = inFlight.get(path);
  if (pending) return pending as Promise<T>;

  const storeInRam = (value: T): T => {
    readCache.set(path, { value, expiresAt: Date.now() + ttlMs });
    while (readCache.size > MAX_READ_CACHE) {
      const oldest = readCache.keys().next().value;
      if (oldest === undefined) break;
      readCache.delete(oldest);
    }
    return value;
  };

  const run = async (): Promise<T> => {
    if (persistLocal) {
      const localHit = await readLocalCache<T>(path);
      if (localHit !== null) {
        return storeInRam(localHit);
      }
    }
    const fresh = await get<T>(path);
    if (persistLocal) {
      void writeLocalCache(path, fresh);
    }
    return storeInRam(fresh);
  };

  const promise = run().finally(() => {
    inFlight.delete(path);
  });
  inFlight.set(path, promise);
  return promise;
}

function invalidateCache(prefix: string): void {
  for (const key of readCache.keys()) {
    if (key.startsWith(prefix)) readCache.delete(key);
  }
}

export function clearApiReadCache(): void {
  readCache.clear();
  inFlight.clear();
}

export function prefetchJourneyGraph(id: string): void {
  void cachedGet<{ graph: JourneyGraph }>(`/api/journeys/${encodeURIComponent(id)}`, 30_000).catch(() => undefined);
}

export function prefetchThemeJourney(theme: string, limit = 24): void {
  void cachedGet<{ theme: string; journey: Array<ThemeJourneyStep & { passageKey: string }> }>(
    `/api/themes/${encodeURIComponent(theme)}/journey?limit=${limit}`,
    5 * 60_000
  ).catch(() => undefined);
}

/**
 * Speculatively warm an immutable passage on pointerdown / touchstart so by
 * the time a mobile tap completes (~100ms later), the passage is already local.
 * Skipped when Data Saver (`saveData`) is enabled.
 */
export function prefetchPassageByKey(key: string): void {
  if (!key) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } })?.connection;
  if (conn?.saveData) return;
  void cachedGet<Passage>(`/api/passages/by-key/${encodeURIComponent(key)}`, 10 * 60_000, true).catch(() => undefined);
}

// ============================================================================
// Types mirrored from the API's own responses
// ============================================================================

export interface TextStats {
  textId: TextId;
  name: string;
  originalLanguage: string | null;
  direction: 'rtl' | 'ltr';
  passageCount: number;
  bookCount: number;
  themeCount: number;
  crossRefCount: number;
  alignmentCount: number;
}

export interface CorpusStats {
  texts: TextStats[];
  totals: { passages: number; books: number; crossReferences: number };
  /**
   * Search coverage, not just a count.
   *
   * `passagesIndexed` alone would be misleading if the engine held a subset: it
   * reads as "the corpus is 12,082 passages long" when the truth is "12,082 of
   * 45,453 are searchable and the rest are not". The unindexed text ids are
   * carried so the interface can say which, rather than leaving a reader to
   * conclude those texts are simply missing.
   */
  search: {
    passagesIndexed: number;
    passagesTotal: number;
    indexedTexts: string[];
    unindexedTexts: string[];
    partial: boolean;
  };
  /**
   * Null `embedded` means the count was not requested — the scan behind it takes
   * roughly fifty seconds, so it is opt-in rather than absent-by-accident. Null
   * means "not asked", never "zero".
   */
  embeddings: { provider: string | null; model: string | null; embedded: number | null; of: number };
  /** Corpus manifest identity; client caches key on this to avoid stale results. */
  manifest?: { version: number; generatedAt: number; fingerprint: string; stale: boolean; partial: boolean };
}

/** A book opened for reading. One chapter, with the means to turn the page. */
export interface BookReading {
  textId: TextId;
  bookId: string;
  bookName: string;
  bookNameOriginal: string | null;
  chapterCount: number;
  verseCount: number;
  previous: { bookId: string; name: string } | null;
  next: { bookId: string; name: string } | null;
  chapters: Array<{ chapter: number; verseCount: number }>;
  translations: Array<{
    id: string;
    name: string;
    translator: string | null;
    year: number | null;
    isPrimary: boolean;
  }>;
  translationId: string;
  chapter: number;
  /** Dating and origin for the book, stated once. Absent when none is recorded. */
  historical?: HistoricalContext;
  verses: Array<{
    passageKey: string;
    chapter: number;
    verse: number;
    text: string;
    originalText: string;
    language: string;
    translationId: string;
    translationName: string;
    themes: string[];
  }>;
}

export interface Health {
  status: string;
  /**
   * Liveness, deliberately. The corpus counts and embedding totals this used to
   * carry cost about two seconds — counting embedded passages parses every JSONB
   * value in the table — and the platform polls this route on a timer, so it was
   * restarting the service for being slow. Those numbers are on `CorpusStats` now,
   * which nothing polls.
   */
  search: {
    ready: boolean;
    /** 'postgres' searches the scripture; 'orama' matches theme names and book slugs. */
    engine?: 'postgres' | 'orama';
  };
  jev: {
    configured: boolean;
    reason: string;
    /** Hosted round-trips since the process started; zero until a key is used. */
    latency?: { calls: number; avgMs: number; maxMs: number; lastMs: number };
  };
  /** Every engine in the order it is tried. */
  judges: Array<{ id: string; label: string; available: boolean; reason: string }>;
  /** What this process has spent on the hosted judge, and the ceiling it will not pass. */
  budget: { spentUsd: number; limitUsd: number | null; exhausted: boolean; refused: number };
}

export type { CorpusVerdict };

/** Aggregate request counters from the traffic dashboard endpoint. */
export interface TrafficStats {
  days: number;
  sinceDay: string;
  totals: { calls: number; errors: number; avgMs: number; mcpCalls: number; apiCalls: number };
  byDay: Array<{ day: string; calls: number; errors: number; mcpCalls: number; apiCalls: number }>;
  mcp: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
  api: Array<{ name: string; calls: number; errors: number; avgMs: number }>;
}

export interface RecommendationExplanation {
  scores: ScoreBreakdown;
  source: 'jev' | 'derived';
  breakdown: Array<{ dimension: string; score: number; weight: number; contribution: number; evidence: string[] }>;
  summary: string;
}

export interface ComparisonResult {
  passages: Passage[];
  alignments: Alignment[];
  sharedThemes: Array<{ theme: string; passages: Record<string, string[]>; avgScore: number }>;
  crossReferences: Array<{
    sourcePassageId: string;
    targetPassageId: string;
    type: string;
    strength: number;
    notes: string;
  }>;
  metadata: { textCount: number; totalVerses: number; totalPairs: number; jevConfigured: boolean; cachedPairs: number; generatedAt: string };
  shareUrl: string;
}

export interface RecommendationResponse {
  recommendations: Array<Recommendation & { passageKey: string }>;
  sourcePassage: Passage;
  weights: RecommendationWeights;
  /** Whether any recommendation here was model-judged. */
  source: 'jev' | 'derived';
  /** How many came from the affinity cache rather than this request. */
  cachedCount: number;
  generatedAt: string;
}

export interface ThemeMap {
  center: string;
  related: Array<{ theme: string; sharedPassages: number; avgScore: number }>;
}

// ============================================================================
// Endpoints
// ============================================================================

export const api = {
  health: () => get<Health>('/health'),

  /** Aggregate traffic counters: per day, per surface, per route or tool. */
  traffic: (days = 14) => get<TrafficStats>(`/api/traffic/stats?days=${days}`),

  /**
   * Ask the same question of every corpus. Uses GET so identical shared /ask
   * links benefit from HTTP caching and client-side in-flight deduplication.
   */
  crossExamine: (query: string) =>
    get<CrossExaminationResponse>(`/api/cross-examine?q=${encodeURIComponent(query)}`),

  search: (
    body: {
      query: string;
      limit?: number;
      offset?: number;
      intent?: string;
      /** Re-rank by meaning with Jev. One extra request; defaults to true. */
      semantic?: boolean;
      /** Widen the query with the vocabulary of the theme it names. */
      expand?: boolean;
      filters?: { texts?: TextId[]; books?: string[]; themes?: string[]; chapters?: number[] };
    },
    init?: { signal?: AbortSignal }
  ) => post<SearchResponse>('/api/search', body, init),

  /**
   * Weigh a statement or question against the chosen traditions.
   *
   * Returns a closed-set stance and 0-1 strength per passage plus a per-tradition
   * rollup; the only text in the reply is scripture itself.
   */
  weigh: (body: { input: string; texts?: TextId[]; limit?: number }) =>
    post<WeighResponse>('/api/weigh', body),

  suggest: (query: string, limit = 5, init?: { signal?: AbortSignal }) =>
    get<{ suggestions: string[] }>(`/api/search/suggest?q=${encodeURIComponent(query)}&limit=${limit}`, init),

  themes: () => get<{ themes: string[] }>('/api/themes'),

  /**
   * Corpus statistics.
   *
   * `includeEmbeddings` costs about fifty seconds, so it is opt-in. Every caller
   * on a page load wants the coverage block; only the settings page displays the
   * embedding counts, and it is the one that asks.
   */
  corpus: (options: { includeEmbeddings?: boolean } = {}) =>
    get<CorpusStats>(`/api/texts${options.includeEmbeddings ? '?include=embeddings' : ''}`),

  /** One chapter of a book, in English, with navigation and translations attached. */
  readBook: (textId: TextId, bookId: string, options: { chapter?: number; translation?: string } = {}) => {
    const params = new URLSearchParams();
    if (options.chapter) params.set('chapter', String(options.chapter));
    if (options.translation) params.set('translation', options.translation);
    const query = params.toString();
    return cachedGet<BookReading>(
      `/api/texts/${textId}/books/${encodeURIComponent(bookId)}/read${query ? `?${query}` : ''}`,
      10 * 60_000,
      true
    );
  },

  text: (textId: TextId) => cachedGet<TextStats>(`/api/texts/${textId}`, 10 * 60_000, true),

  books: (textId: TextId) =>
    cachedGet<{ textId: TextId; books: BookMetadata[]; total: number }>(`/api/texts/${textId}/books`, 10 * 60_000, true),

  book: (textId: TextId, bookId: string) =>
    cachedGet<BookMetadata>(`/api/texts/${textId}/books/${encodeURIComponent(bookId)}`, 10 * 60_000, true),

  chapter: (textId: TextId, bookId: string, chapter: number) =>
    cachedGet<{ textId: TextId; book: string; chapter: number; passages: Passage[] }>(
      `/api/texts/${textId}/books/${encodeURIComponent(bookId)}/chapters/${chapter}`,
      10 * 60_000,
      true
    ),

  passage: (id: string) => get<Passage>(`/api/passages/${encodeURIComponent(id)}`),

  /**
   * Everything the passage page needs about one passage: the text with its
   * dating, cross-references, named figures and related passages.
   */
  passageStudy: (id: string) =>
    get<{
      passage: Passage;
      figures: Array<{ slug: string; name: string; form: string; stance: string }>;
      related: RelatedPassages;
    }>(`/api/passages/${encodeURIComponent(id)}/context`),

  passageByKey: (key: string) =>
    cachedGet<Passage>(`/api/passages/by-key/${encodeURIComponent(key)}`, 10 * 60_000, true),

  crossReferences: (passageId: string, refresh = false) =>
    get<{ references: Array<CrossRef & { targetPassageKey: string }>; computed: boolean }>(
      `/api/passages/${encodeURIComponent(passageId)}/cross-references${refresh ? '?refresh=1' : ''}`
    ),

  /**
   * The themed journey outward from a passage.
   *
   * Takes the passage id rather than its key because the API resolves either, and
   * the passage page already holds the id.
   */
  passageJourney: (passageId: string, options: { limit?: number; texts?: string[] } = {}) => {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', String(options.limit));
    if (options.texts?.length) params.set('texts', options.texts.join(','));
    const query = params.toString();
    return get<PassageJourney>(`/api/passages/${encodeURIComponent(passageId)}/journey${query ? `?${query}` : ''}`);
  },

  passagesByKeys: (keys: string[]) => post<{ passages: Passage[] }>('/api/passages/batch', { keys }),

  recommendations: (body: {
    passageId: string;
    weights?: Partial<RecommendationWeights>;
    limit?: number;
    excludeTexts?: TextId[];
    minScore?: number;
  }) => post<RecommendationResponse>('/api/recommendations', body),

  explain: (sourceId: string, targetId: string) =>
    get<RecommendationExplanation>(`/api/recommendations/explain/${encodeURIComponent(sourceId)}/${encodeURIComponent(targetId)}`),

  /**
   * `syncScrolling` is the one option the server cannot act on — it is a display
   * instruction, and passing it keeps the request shape honest about what the page
   * is doing rather than silently dropping it.
   */
  compare: (passageKeys: string[], options?: Partial<CompareOptions>) =>
    post<ComparisonResult>('/api/compare', {
      passageIds: passageKeys,
      options: { includeAlignments: true, includeThemes: true, includeCrossRefs: true, syncScrolling: true, ...options },
    }),

  /**
   * Dictionary entries for a word in its original script.
   *
   * The Sefaria lexicons are Hebrew and Aramaic, so this answers for the Torah,
   * Talmud and Old Testament and returns `notFound` elsewhere rather than
   * pretending an Arabic or Greek word has no entry because nothing was asked.
   */
  lexicon: (word: string) =>
    cachedGet<LexiconLookup>(`/api/lexicon?word=${encodeURIComponent(word)}`, 15 * 60_000, true),

  concordance: (word: string, limit = 6) =>
    cachedGet<{
      word: string;
      totalOccurrences: number;
      countsByCorpus: Array<{ textId: string; count: number }>;
      samples: Array<{
        passageKey: string;
        textId: TextId;
        reference: string;
        originalText: string;
        translation: string;
      }>;
    }>(`/api/lexicon/concordance?word=${encodeURIComponent(word)}&limit=${limit}`, 60_000),

  passageContext: (passageKey: string, windowSize = 3) =>
    cachedGet<{
      focalPassageKey: string;
      textId: TextId;
      book: string;
      chapter: number;
      window: number;
      verses: Array<{
        passageKey: string;
        verse: number;
        isFocal: boolean;
        originalText: string;
        translation: string;
      }>;
    }>(`/api/passages/context/${encodeURIComponent(passageKey)}?window=${windowSize}`, 60_000),

  /**
   * The reader's saved passages, newest first, hydrated.
   *
   * Identity is an anonymous cookie the API mints on first contact — there is no
   * account — so this works with no arguments and no prior setup.
   */
  /* Journeys: the reader's own path through the corpora. */

  journeys: () => get<{ journeys: JourneySummary[] }>('/api/journeys'),

  journeyGraph: (id: string) =>
    cachedGet<{ graph: JourneyGraph }>(`/api/journeys/${encodeURIComponent(id)}`, 30_000),

  createJourney: (name: string, description?: string) =>
    post<{ journey: JourneySummary }>('/api/journeys', { name, ...(description ? { description } : {}) }),

  // The second argument is named changes rather than patch so it does not shadow
  // the PATCH helper above it.
  renameJourney: (id: string, changes: { name?: string; description?: string | null }) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return patch<{ journey: JourneySummary }>(`/api/journeys/${encodeURIComponent(id)}`, changes);
  },

  deleteJourney: (id: string) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return del<{ removed: boolean }>(`/api/journeys/${encodeURIComponent(id)}`);
  },

  addJourneyNode: (id: string, passageKey: string) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return post<{ added: boolean; position: number }>(`/api/journeys/${encodeURIComponent(id)}/nodes`, { passageKey });
  },

  addJourneyNodesBatch: (id: string, passageKeys: string[], notes?: Record<string, string | null>) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return post<{ added: string[]; skipped: number }>(`/api/journeys/${encodeURIComponent(id)}/nodes/batch`, {
      passageKeys,
      ...(notes ? { notes } : {}),
    });
  },

  removeJourneyNode: (id: string, passageKey: string) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return del<{ removed: boolean }>(
      `/api/journeys/${encodeURIComponent(id)}/nodes/${encodeURIComponent(passageKey)}`
    );
  },

  saveJourneyNote: (id: string, passageKey: string, note: string | null, idempotencyKey?: string) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return put<{ note: string | null }>(
      `/api/journeys/${encodeURIComponent(id)}/nodes/${encodeURIComponent(passageKey)}/note`,
      { note, ...(idempotencyKey ? { idempotencyKey } : {}) }
    );
  },

  journeyProgress: (id: string) =>
    get<JourneyProgress>(`/api/journeys/${encodeURIComponent(id)}/progress`),

  gamificationMe: () => get<JourneyProgress>('/api/gamification/me'),

  journeyStop: (id: string, passageKey: string, idempotencyKey: string) =>
    post<{
      xpGained: number;
      journeyCompleted: boolean;
      progress: JourneyProgress;
      duplicate: boolean;
    }>(`/api/journeys/${encodeURIComponent(id)}/stops`, { passageKey, idempotencyKey }),

  journeyCheck: (id: string, passageKey: string) =>
    get<DiscoveryCheck>(`/api/journeys/${encodeURIComponent(id)}/checks/${encodeURIComponent(passageKey)}`),

  journeyAnswer: (
    id: string,
    passageKey: string,
    answer: string,
    idempotencyKey: string
  ) =>
    post<{
      correct: boolean;
      reveal: {
        passageKey: string;
        targetPassageKey?: string;
        targetTextId?: string;
        edgeKind?: string;
        provenance?: 'jev' | 'derived' | 'manual';
        theme?: string;
      };
      xpGained: number;
      progress: JourneyProgress;
      duplicate: boolean;
    }>(`/api/journeys/${encodeURIComponent(id)}/checks`, {
      passageKey,
      answer,
      idempotencyKey,
    }),

  /**
   * The order as passage keys rather than positions: what the client has after
   * the reader dragged a row is a sequence of rows.
   */
  reorderJourney: (id: string, keys: string[]) => {
    invalidateCache(`/api/journeys/${encodeURIComponent(id)}`);
    return put<{ positions: Array<{ passageKey: string; position: number }> }>(
      `/api/journeys/${encodeURIComponent(id)}/order`,
      { keys }
    );
  },

  library: () => get<{ entries: LibraryEntry[] }>('/api/library'),

  /** Just the keys, for the save buttons. Much smaller than the hydrated list. */
  libraryKeys: () => get<{ keys: string[] }>('/api/library/keys'),

  savePassage: (passageKey: string, collectionId?: string | null) => {
    invalidateCache('/api/library');
    return post<{ passageKey: string; saved: boolean }>('/api/library', {
      passageKey,
      ...(collectionId !== undefined ? { collectionId } : {}),
    });
  },

  unsavePassage: (passageKey: string) => {
    invalidateCache('/api/library');
    return del<{ removed: boolean }>(`/api/library/${encodeURIComponent(passageKey)}`);
  },

  collections: () =>
    get<{ collections: Array<{ id: string; name: string; passageCount: number; createdAt: string }> }>('/api/library/collections'),

  createCollection: (name: string) => {
    invalidateCache('/api/library/collections');
    return post<{ collection: { id: string; name: string; passageCount: number; createdAt: string } }>('/api/library/collections', { name });
  },

  deleteCollection: (id: string) => {
    invalidateCache('/api/library/collections');
    invalidateCache('/api/library');
    return del<{ removed: boolean }>(`/api/library/collections/${encodeURIComponent(id)}`);
  },

  /**
   * Admin calls go through web route handlers so the operator token never
   * reaches the browser; the client only holds an HttpOnly session cookie.
   */
  admin: {
    // No token in the browser: the web route handler verifies the HttpOnly
    // admin session and adds ADMIN_TOKEN server-side.
    licenses: () =>
      fetch('/api/admin/licenses', { cache: 'no-store' })
        .then((r) => r.json())
        .then((env) => {
          if (!env?.success) throw new ApiError(400, 'ADMIN_ERROR', env?.error?.message ?? 'Admin request failed');
          return env.data as { licenses: LicenseInfo[] };
        }),

    mint: (body: { tier: string; email?: string; dailyQuota?: number; rateLimitPerMin?: number; expiresInDays?: number; squareSubscriptionId?: string }) =>
      fetch('/api/admin/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then((r) => r.json())
        .then((env) => {
          if (!env?.success) throw new ApiError(400, 'ADMIN_ERROR', env?.error?.message ?? 'Mint failed');
          return env.data as { rawKey: string; license: LicenseInfo };
        }),

    revoke: (id: string) =>
      fetch(`/api/admin/licenses/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
        .then((r) => r.json())
        .then((env) => {
          if (!env?.success) throw new ApiError(400, 'ADMIN_ERROR', env?.error?.message ?? 'Revoke failed');
          return env.data as { revoked: boolean };
        }),

    mcpUsage: (days = 7) =>
      fetch(`/api/admin/mcp-usage?days=${days}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((env) => {
          if (!env?.success) throw new ApiError(400, 'ADMIN_ERROR', env?.error?.message ?? 'Usage request failed');
          return env.data as {
            days: number;
            rows: Array<{ day: string; tool: string; calls: number; errors: number; keyPrefix: string; tier: string; email: string | null; dailyQuota: number }>;
          };
        }),

    observability: () =>
      fetch('/api/admin/observability', { cache: 'no-store' })
        .then((r) => r.json())
        .then((env) => {
          if (!env?.success) throw new ApiError(400, 'ADMIN_ERROR', env?.error?.message ?? 'Observability request failed');
          return env.data as ObservabilitySnapshot;
        }),
  },

  licenseMe: (apiKey?: string) =>
    apiKey
      ? fetch(`/api/license/me`, { headers: { 'X-API-Key': apiKey } })
          .then((r) => r.json())
          .then((env) => {
            if (!env?.success) throw new ApiError(400, 'LICENSE_ERROR', env?.error?.message ?? 'Failed to check key');
            return env.data as { license: LicenseInfo | null; authenticatedVia: string };
          })
      : get<{ license: LicenseInfo | null; authenticatedVia: string }>('/api/license/me'),

  /** Turn a paid Square subscription into an API key, once. */
  claimLicense: (body: { subscriptionId: string; email: string }) =>
    post<{ rawKey: string; license: LicenseInfo }>('/api/license/claim', body),

  /** Issue a self-serve free developer key: 500 MCP calls/month, read-only. */
  claimFreeDevKey: () =>
    post<{ rawKey: string; license: LicenseInfo }>('/api/license/dev-free', {}),

  activateLicense: (key: string) => {
    invalidateCache('/api/library');
    invalidateCache('/api/library/collections');
    invalidateCache('/api/journeys');
    return post<{ license: LicenseInfo; synced: boolean }>('/api/license/activate', { key });
  },

  exportWorkspace: () => get<WorkspaceBundle>('/api/workspace/export'),

  importWorkspace: (bundle: WorkspaceBundle) => {
    invalidateCache('/api/library');
    invalidateCache('/api/library/collections');
    invalidateCache('/api/journeys');
    return post<{
      collectionsImported: number;
      passagesImported: number;
      journeysImported: number;
      truncated?: { collections: number; savedPassages: number; journeyNodes: number };
    }>('/api/workspace/import', bundle);
  },

  /**
   * Everything on the site that relates to a passage, in one ranked list.
   *
   * Supersedes `crossReferences` and `citations` on the passage page: those answer
   * a third of the question each, and this labels every row with which kind of
   * relation it is.
   */
  related: (passageId: string) =>
    get<RelatedPassages>(`/api/passages/${encodeURIComponent(passageId)}/related`),

  /**
   * Cross-corpus citations for a passage: other texts that share these words.
   *
   * Distinct from `crossReferences`, which mixes quotations, allusions, shared
   * themes and a corpus agreeing with itself into one ranked list of eight.
   */
  citations: (passageId: string) =>
    get<PassageCitations>(`/api/passages/${encodeURIComponent(passageId)}/citations`),

  /**
   * Resolve a typed reference to real passages.
   *
   * Existence is checked server-side, so a reference that parses but names a
   * passage the corpus does not have comes back as an empty list rather than a
   * dead link.
   */
  resolveCitation: (reference: string) =>
    get<{ reference: string; matches: ResolvedCitation[] }>(
      `/api/passages/resolve?ref=${encodeURIComponent(reference)}`
    ),

  /**
   * The curated quick-link topics, with coverage measured per request.
   * A topic below the floor is omitted rather than served as a dead end.
   */
  topics: () => cachedGet<{ topics: Topic[] }>('/api/topics', 10 * 60_000),

  journey: (theme: string, limit = 20) =>
    cachedGet<{ theme: string; journey: Array<ThemeJourneyStep & { passageKey: string }> }>(
      `/api/themes/${encodeURIComponent(theme)}/journey?limit=${limit}`,
      5 * 60_000
    ),

  themeMap: (theme: string) => get<ThemeMap>(`/api/themes/${encodeURIComponent(theme)}/map`),

  figures: () => cachedGet<{ figures: FigureSummary[] }>('/api/figures', 15 * 60_000, true),
  figure: (slug: string) => cachedGet<Figure>(`/api/figures/${encodeURIComponent(slug)}`, 15 * 60_000, true),
  passageFigures: (passageId: string) =>
    get<{ figures: Array<{ slug: string; name: string; form: string; stance: string }> }>(
      `/api/passages/${encodeURIComponent(passageId)}/figures`
    ),

  /**
   * One theme, one column per tradition.
   *
   * `bar` is sent rather than left to a server default because the bar decides
   * which columns exist, so it is the reader's to see and move — and a link with
   * the bar in it is shareable, which a reader comparing two traditions at a
   * particular strictness wants to send to someone.
   */
  themeCompare: (theme: string, options: { bar?: number } = {}) =>
    get<ThemeComparison>(
      `/api/themes/${encodeURIComponent(theme)}/compare${options.bar === undefined ? '' : `?bar=${options.bar}`}`
    ),

  weights: (userId: string) => get<RecommendationWeights>(`/api/users/${encodeURIComponent(userId)}/weights`),

  saveWeights: (userId: string, weights: RecommendationWeights) =>
    put<RecommendationWeights>(`/api/users/${encodeURIComponent(userId)}/weights`, weights),

  audit: (text: string) => post<TextAuditResult>('/api/audit', { text }),

  savantDeepRead: (scope: SavantScopeId, query: string) =>
    post<SavantDeepReadResult>('/api/savant/deep-read', { scope, query }),

  /** This caller's own whole-canon deep-read allowance. */
  savantQuota: () => get<SavantQuota>('/api/savant/quota'),
};

export default api;
