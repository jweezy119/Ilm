/**
 * Passages, corpus reading, themes, figures and comparison.
 *
 * The largest surface: everything addressed by a passage or a corpus. The
 * coverage helpers live inside the registration function because their memos
 * belong to one app instance, not to the module.
 */

import { createHash } from 'node:crypto';
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TextId, TextIdSchema, parseCitation, ComparisonRequestSchema } from '@ilm/shared';
import { TEXT_TRADITION_ID } from '@ilm/shared/constants';
import { recordProductUsage } from '../services/usage-ledger';
import { PassageKeySchema, RecommendationBodySchema, WeightsBodySchema } from './schemas';
import { ok, fail, parse, identityOf } from './shared';
import { boundedString, clampInt, isSafeTtsLang, safeDecodeParam } from '../lib/security';
import { HttpError, NotFoundError } from '../lib/errors';
import { apiDailyQuotaPreHandler, resolveRateLimitMax } from '../lib/quotas';
import { turnstilePreHandler } from '../lib/turnstile';
import { jevGuard } from '../lib/jev-guard';
import { cached, catalogueCache, onCorpusInvalidated } from '../lib/corpus-cache';
import { setManifestFingerprint } from '../lib/corpus-fingerprint';
import { indexedTextIds, isIndexReady, engineName } from '../search/engine';
import {
  prisma,
  getPassageById,
  getPassageByKey,
  getPassagesByKeys,
  getPassagesByBook,
  getPassagesByChapter,
  getBooks,
  getBook,
  getTextStats,
  getCorpusStats,
  resolvePassage,
} from '../services/passage';
import { getBookReading } from '../services/reader';
import { getCrossReferencesForPassage } from '../services/crossrefs';
import { getPassageJourney, DEFAULT_PER_GROUP } from '../services/journey';
import { getCitationsForPassage } from '../services/citations';
import { getFiguresForPassage, getFigure, listFigures } from '../services/figures';
import { getRelatedPassages } from '../services/related';
import { getTopics } from '../services/topics';
import {
  generateRecommendations,
  getRecommendationExplanation,
  getThematicJourney,
  getThemeMap,
  getUserWeights,
  setUserWeights,
  normalizeWeights,
} from '../services/recommendation';
import { compareTheme, isKnownTheme } from '../services/compare';
import {
  comparePassages,
  getParallelTranslations,
  generateComparisonUrl,
  computeSharedThemes,
} from '../services/comparison';
import { recordCoStudyPair } from '../services/brain';
import { getEmbeddingConfig } from '../services/embeddings';
import { getHistoricalContext } from '../services/historical-context';

export interface Coverage {
indexedPassages: number;
allTexts: string[];
/** Texts the engine has, or null when it has all of them. */
indexedTexts: string[] | null;
}

export interface ManifestFingerprintInput {
totals: { passages: number; books: number; crossReferences: number };
texts: Array<{
textId: string;
passageCount: number;
bookCount: number;
themeCount: number;
crossRefCount: number;
alignmentCount: number;
}>;
traditionsCount: number;
traditionIds: string[];
}

/**
 * Stable fingerprint for the manifest content. It deliberately excludes
 * generatedAt/version so a process restart with unchanged corpus counts keeps
 * the same fingerprint; ingest changes the counts and therefore the fingerprint.
 * /ops displays it as a short label, and clients can use it for ?v= cache keys.
 */
export function manifestFingerprint(input: ManifestFingerprintInput, coverage: Coverage): string {
const stable = {
totals: input.totals,
texts: input.texts.map((text) => ({
textId: text.textId,
passageCount: text.passageCount,
bookCount: text.bookCount,
themeCount: text.themeCount,
crossRefCount: text.crossRefCount,
alignmentCount: text.alignmentCount,
})),
traditionsCount: input.traditionsCount,
traditionIds: input.traditionIds,
allTexts: coverage.allTexts,
indexedTexts: coverage.indexedTexts,
indexedPassages: coverage.indexedPassages,
};
return createHash('sha256').update(JSON.stringify(stable)).digest('hex').slice(0, 16);
}

export async function registerPassageRoutes(app: FastifyInstance): Promise<void> {
let coverageMemo: { at: number; value: Coverage } | null = null;

/** Index coverage, recomputed at most every 60s. See the call site for why. */
/*
 * The embedding count, memoised for much longer than coverage.
 *
 * Five minutes, because the answer changes only when something is ingested or the
 * process restarts, and a stale count on a diagnostics panel is harmless — the
 * panel says how many are embedded out of how many exist, and both of those move
 * together. The first caller after a cold start still pays the scan, which is why
 * it is opt-in rather than merely cached: a free instance sleeps, and a cold start
 * is the common case, not the edge case.
 */
let embeddedMemo: { at: number; value: number } | null = null;

async function embeddedPassageCount(): Promise<number> {
if (embeddedMemo && Date.now() - embeddedMemo.at < 300_000) return embeddedMemo.value;

// Counted in SQL rather than through Prisma's JSON filter, which does not
// match an empty array reliably and reported every row as embedded.
const [{ embedded } = { embedded: 0 }] = await prisma.$queryRaw<Array<{ embedded: number }>>`
  SELECT count(*)::int AS embedded FROM passages WHERE jsonb_array_length(embeddings) > 0
`;
embeddedMemo = { at: Date.now(), value: embedded };
return embedded;
}

let coverageInflight: Promise<Coverage> | null = null;

async function coverageCache(passages: number): Promise<Coverage> {
  if (coverageMemo && Date.now() - coverageMemo.at < 60_000) return coverageMemo.value;
  if (coverageInflight) return coverageInflight;

  // Concurrent misses share one load. Without this, a burst of /api/texts
  // requests could each query the texts table and duplicate the same cheap
  // coverage read while the first load is still in flight.
  coverageInflight = (async () => {
    try {
      // Awaited once, here. The Orama engine answers from configuration; the Postgres
      // engine has to ask the database, and the route used to call this a second time
      // for the same answer.
      const indexedTexts = await indexedTextIds();

      /*
       * The Postgres engine indexes every text, so there is no subset to describe and
       * the DISTINCT plus per-text count below is pure cost on the one route the
       * platform polls. It was enough to push /health past 500ms on a cold pool and
       * get the service restarted for being slow — three queries to report a
       * coverage gap that does not exist.
       */
      /*
       * The corpus list comes from the `texts` table, which holds one row per corpus.
       * A DISTINCT over `passages` is the obvious way to get the same five values and
       * scans 45,453 rows to do it; the texts table is a five-row lookup.
       */
      const rows = await prisma.$queryRaw<Array<{ text_id: string }>>`
        SELECT text_id FROM texts ORDER BY text_id
      `;
      const allTexts = rows.map((r) => r.text_id);
      const value: Coverage = {
        allTexts,
        indexedTexts,
        // A per-text count is only meaningful when the engine holds a subset. When it
        // holds everything, counting again is the same number the caller already has.
        indexedPassages: indexedTexts
          ? await prisma.passage.count({ where: { textId: { in: indexedTexts as never[] } } })
          : passages,
      };
      coverageMemo = { at: Date.now(), value };
      return value;
    } finally {
      coverageInflight = null;
    }
  })();

  return coverageInflight;
}

// ---------------------------------------------------------------------------
// /api/texts manifest
// ---------------------------------------------------------------------------
//
// The route's counts are a snapshot of the corpus, which changes only on ingest.
// Serving a cached snapshot (rather than recomputing per request) keeps a cold
// miss from becoming a multi-second request during a burst. The snapshot is
// invalidated by ingest through the cache callback; if a refresh is slow or
// fails, the last snapshot is served with `stale: true`, and a cold start with
// no snapshot fails fast with 503 instead of holding the request open.

type CorpusStats = Awaited<ReturnType<typeof getCorpusStats>>;

interface CorpusManifest {
  stats: CorpusStats;
  coverage: Coverage;
  generatedAt: number;
  version: number;
  fingerprint: string;
  stale?: boolean;
  partial?: boolean;
}

const MANIFEST_TTL_MS = Number(process.env.CORPUS_MANIFEST_TTL_MS ?? 60 * 60 * 1000);
const MANIFEST_LOAD_TIMEOUT_MS = Number(process.env.CORPUS_MANIFEST_TIMEOUT_MS ?? 3000);
const READY_TIMEOUT_MS = Number(process.env.CORPUS_READY_TIMEOUT_MS ?? 4000);
const CONTEXT_TIMEOUT_MS = Number(process.env.CONTEXT_TIMEOUT_MS ?? 3000);
const CONTEXT_RELATION_TIMEOUT_MS = Number(process.env.CONTEXT_RELATION_TIMEOUT_MS ?? 1500);

let manifest: CorpusManifest | null = null;
let manifestStale: CorpusManifest | null = null;
let manifestVersion = 0;
let manifestBuild: Promise<CorpusManifest> | null = null;

function withTimeout<T>(value: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Corpus manifest load timed out after ${ms}ms`)),
      ms,
    );
    value.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function buildCorpusManifest(): Promise<CorpusManifest> {
  return (async () => {
    const stats = await getCorpusStats();
    const coverage = await coverageCache(stats.totals.passages);
    const fingerprint = manifestFingerprint(stats, coverage);
    // Publish for search-cache partitioning (see lib/corpus-fingerprint.ts).
    setManifestFingerprint(fingerprint);
    return {
      stats,
      coverage,
      generatedAt: Date.now(),
      version: manifestVersion,
      fingerprint,
    };
  })();
}

function startManifestBuild(): Promise<CorpusManifest> {
  if (manifestBuild) return manifestBuild;

  const buildVersion = manifestVersion;
  manifestBuild = buildCorpusManifest().then(
    (value) => {
      // If ingest invalidated the manifest while this load was running, discard
      // the result: it describes the old corpus.
      if (buildVersion === manifestVersion) {
        manifest = value;
        manifestStale = null;
      }
      return value;
    },
    (error) => {
      if (buildVersion === manifestVersion) manifestBuild = null;
      throw error;
    },
  );
  return manifestBuild;
}

async function getCorpusManifest(): Promise<CorpusManifest> {
  if (manifest && Date.now() - manifest.generatedAt <= MANIFEST_TTL_MS) return manifest;

  if (manifest) {
    // Expired but still usable: refresh in the background, answer immediately.
    const stale = manifest;
    manifestVersion += 1;
    void startManifestBuild().catch(() => {});
    return { ...stale, stale: true };
  }

  if (manifestStale) {
    // Ingest replaced the corpus; serve the last snapshot while the fresh one loads.
    manifestVersion += 1;
    void startManifestBuild().catch(() => {});
    return { ...manifestStale, stale: true };
  }

  try {
    return await withTimeout(startManifestBuild(), MANIFEST_LOAD_TIMEOUT_MS);
  } catch {
    if (!manifestStale) {
      throw new HttpError(503, 'CORPUS_UNAVAILABLE', 'Corpus manifest is temporarily unavailable; retry shortly.');
    }
    const stale = manifestStale as CorpusManifest;
    return {
      stats: stale.stats,
      coverage: stale.coverage,
      generatedAt: stale.generatedAt,
      version: stale.version,
      fingerprint: stale.fingerprint,
      stale: true,
      partial: stale.partial,
    };
  }
}

// Register the manifest as a route-level snapshot. It is cleared on ingest, but
// the previous snapshot is retained as stale so requests do not fail mid-deploy.
onCorpusInvalidated(() => {
  if (manifest) manifestStale = manifest;
  manifest = null;
  manifestVersion += 1;
  manifestBuild = null;
  coverageMemo = null;
  coverageInflight = null;
});

// ---------------------------------------------------------------- readiness
/*
 * Fly checks /ready before routing traffic. The old check only asked whether
 * the search index was loaded; it did not know whether the /api/texts manifest
 * existed, so a cold machine could route readers into the 503 path (or, worse,
 * a slow manifest build could masquerade as ready).
 *
 * This lives with the manifest so it can see the same snapshot and build it
 * once, shareably. A 503 here is a real not-ready; Fly holds traffic until it
 * succeeds. Once a snapshot exists, it answers immediately, including a stale
 * snapshot that is being refreshed in the background.
 */
app.get('/ready', async (_request, reply) => {
  if (!isIndexReady()) {
    return reply.status(503).send({
      success: false,
      status: 'not_ready',
      reason: 'compact index is not loaded',
      search: { ready: false, engine: engineName },
    });
  }

  if (!manifest && !manifestStale) {
    try {
      await withTimeout(startManifestBuild(), READY_TIMEOUT_MS);
    } catch (error) {
      return reply.status(503).send({
        success: false,
        status: 'not_ready',
        reason: 'corpus manifest is still loading',
        error: (error as Error).message,
        search: { ready: true, engine: engineName },
      });
    }
  }

  const snapshot = manifest ?? manifestStale;
  if (!snapshot) {
    return reply.status(503).send({
      success: false,
      status: 'not_ready',
      reason: 'corpus manifest is unavailable',
      search: { ready: true, engine: engineName },
    });
  }

  return ok({
    status: 'ready',
    manifest: {
      version: snapshot.version,
      generatedAt: snapshot.generatedAt,
      fingerprint: snapshot.fingerprint,
      stale: snapshot.stale ?? false,
    },
    search: { ready: true, engine: engineName },
  });
});
// ---------------------------------------------------------------- passages
app.get('/api/passages/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const passage = await getPassageById(boundedString(safeDecodeParam(request.params.id), 200));
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${request.params.id}`);
  void recordProductUsage({ surface: 'reading', category: 'total', key: 'passage' });
  void recordProductUsage({ surface: 'reading', category: 'text', key: passage.textId });
  void recordProductUsage({
    surface: 'reading',
    category: 'tradition',
    key: TEXT_TRADITION_ID[passage.textId] ?? 'unknown',
  });
  return ok(passage);
});

app.get(
  '/api/passages/by-key/:key',
  async (request: FastifyRequest<{ Params: { key: string }; Querystring: { refresh?: string } }>, reply: FastifyReply) => {
  const key = boundedString(safeDecodeParam(request.params.key), 200);
  if (!PassageKeySchema.safeParse(key).success) {
    return fail(reply, 400, 'INVALID_KEY', 'Passage keys look like textId:book:chapter:verse, e.g. quran:2:1:255');
  }
    const passage = await getPassageByKey(key);
    if (passage) {
      reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
    }
    if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with key ${key}`);
    return ok({ ...passage, crossReferences: await crossReferencesFor(request, passage.id, request.query.refresh === '1') });
  }
);

/**
 * The curated topics behind the quick links.
 *   GET /api/topics
 *
 * Counts are measured per request rather than stored, because a corpus that
 * gains or loses passages should not leave a stale number on a link the reader
 * is about to trust. Topics under the coverage floor are omitted entirely.
 */
app.get('/api/topics', async (_request, reply) => {
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return ok({ topics: await getTopics() });
});

/**
 * Cross-references, computed on first request and stored after that.
 *   GET /api/passages/:id/cross-references[?refresh=1]
 */
app.get('/api/passages/:id/cross-references', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { refresh?: string } }>, reply: FastifyReply) => {
  const id = boundedString(safeDecodeParam(request.params.id), 200);
  const passage = await getPassageById(id);
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${id}`);

  const result = await getCrossReferencesForPassage(passage.id, { refresh: request.query.refresh === '1' });
  return ok({ references: result.references, computed: result.computed });
});

/**
 * The themed journey outward from one passage.
 *   GET /api/passages/:id/journey[?limit=n&texts=a,b]
 *
 * Distinct from /cross-references: those are detected links to this passage,
 * capped and flat. This walks the themes the passage carries and collects the
 * other passages sharing each one, so the answer is grouped by context rather
 * than by strength.
 *
 * `texts` restricts the corpora searched, which is how the reader narrows a
 * journey to the traditions they care about instead of scrolling five of them.
 */
app.get('/api/passages/:id/journey', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { limit?: string; texts?: string } }>, reply: FastifyReply) => {
  const id = boundedString(safeDecodeParam(request.params.id), 200);
  const passage = await getPassageById(id);
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${id}`);

  // A limit of 0 or 1000 is a client bug, not a request for everything, so it
  // is clamped rather than honoured. `slice(0, 0)` would return no groups and
  // look like a passage with no themes.
  // Clamped like the theme journey's limit: a per-group page size, not a
  // request for the whole corpus.
  const limit = clampInt(request.query.limit, 1, 20, DEFAULT_PER_GROUP);
  const texts = request.query.texts?.split(',').filter((t): t is TextId => TextIdSchema.safeParse(t).success);

  return ok(await getPassageJourney(passage, { limit, texts }));
});

/**
 * Cross-corpus citations for one passage.
 *   GET /api/passages/:id/citations[?limit=n]
 *
 * Distinct from /cross-references, which is a mixed ranked list. This is only
 * the verbatim cross-corpus matches, with the shared words attached, grouped by
 * which corpus they come from.
 */
app.get('/api/passages/:id/citations', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { limit?: string } }>, reply: FastifyReply) => {
  const id = boundedString(safeDecodeParam(request.params.id), 200);
  const passage = await getPassageById(id);
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${id}`);

  const parsed = Number(request.query.limit);
  const limit = Number.isFinite(parsed) ? Math.min(60, Math.max(1, Math.trunc(parsed))) : undefined;

  return ok(await getCitationsForPassage(passage.id, { limit }));
});

/**
 * Everything on the site that relates to this passage, ranked and labelled.
 *   GET /api/passages/:id/related
 *
 * Merges the three relation families that were previously in three places, each
 * of which answered a third of the question: verbatim citation, model-detected
 * relation, shared theme. Each row says which kind it is, because an eleven-word
 * verbatim run and a shared theme are not the same claim.
 */
/*
 * Which figures a passage names, so the relation is offered from the passage page
 * where a reader meets the figure, and not only from a figure index they would
 * have to know to look for.
 */
app.get('/api/passages/:id/figures', async (request: FastifyRequest<{ Params: { id: string } }>) => {
  return ok({ figures: await getFiguresForPassage(boundedString(request.params.id, 200)) });
});

/**
 * Everything the passage page asks about one passage, in one call.
 *   GET /api/passages/:id/context
 *
 * The page used to make two extra requests for a passage's figures and related
 * passages. Both are independent and resolved in parallel, so the bundle costs
 * the slowest part rather than the sum.
 *
 * Cross-references are deliberately not included. Detection on an uncached
 * passage measured over 90 seconds, and the passage route already returns the
 * stored ones; repeating that call here would make the bundle as slow as its
 * worst dependency. A caller that needs them asks the dedicated route.
 *
 * The passage keeps its single-read dating; the relation lists stay lean.
 */
app.get('/api/passages/:id/context', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
  const id = boundedString(safeDecodeParam(request.params.id), 200);

  // The page's primary read is the passage; a hang there must not leave the
  // browser on a spinner. If the passage itself cannot be read, fail fast with
  // 503 and Retry-After rather than waiting for an unbounded DB query.
  let passage: Awaited<ReturnType<typeof getPassageById>>;
  try {
    passage = await withTimeout(getPassageById(id), CONTEXT_TIMEOUT_MS);
  } catch (error) {
    request.log.warn({ err: error, id }, 'passage context: passage read timed out');
    return reply.status(503).header('Retry-After', '2').send({
      success: false,
      error: { code: 'PASSAGE_UNAVAILABLE', message: 'Passage context is temporarily unavailable; retry shortly.' },
    });
  }
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${id}`);

  // Figures and related passages are enrichment. If either hangs, return the
  // passage with the other side intact and a `degraded` flag; never hold the
  // whole bundle for the slowest enrichment.
  const [figuresResult, relatedResult] = await Promise.allSettled([
    withTimeout(getFiguresForPassage(passage.id), CONTEXT_RELATION_TIMEOUT_MS),
    withTimeout(getRelatedPassages(passage.id, { limit: 8 }), CONTEXT_RELATION_TIMEOUT_MS),
  ]);
  const figures = figuresResult.status === 'fulfilled' ? figuresResult.value : [];
  const related = relatedResult.status === 'fulfilled' ? relatedResult.value : [];
  const degraded = figuresResult.status === 'rejected' || relatedResult.status === 'rejected';
  if (degraded) {
    request.log.warn(
      {
        id,
        figures: figuresResult.status === 'rejected' ? (figuresResult.reason as Error).message : null,
        related: relatedResult.status === 'rejected' ? (relatedResult.reason as Error).message : null,
      },
      'passage context: partial enrichment response',
    );
  }

  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return ok({ passage, figures, related, degraded });
});

app.get('/api/passages/:id/related', async (request: FastifyRequest<{ Params: { id: string }; Querystring: { limit?: string } }>, reply: FastifyReply) => {
  const id = boundedString(safeDecodeParam(request.params.id), 200);
  const passage = await getPassageById(id);
  if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${id}`);

  const parsed = Number(request.query.limit);
  const limit = Number.isFinite(parsed) ? Math.min(20, Math.max(1, Math.trunc(parsed))) : undefined;

  return ok(await getRelatedPassages(passage.id, { limit }));
});

/**
 * Resolve a typed citation to real passages.
 *   GET /api/passages/resolve?ref=John+3:16
 *
 * Parsing happens in @ilm/shared, but existence is checked here: "Gen 1:1"
 * parses to two keys, and a key that is not in the database is a dead link.
 * The response lists only the references that resolve, so the caller can offer
 * a choice without a second round trip to find out which choices are real.
 */
app.get('/api/passages/resolve', async (request: FastifyRequest<{ Querystring: { ref?: string } }>, reply: FastifyReply) => {
  const ref = boundedString(request.query.ref, 200);
  if (ref.length === 0) return fail(reply, 400, 'INVALID_INPUT', 'Pass a reference as ?ref=John+3:16');

  const matches = parseCitation(ref);
  if (matches.length === 0) {
    // Not an error: "mercy" is not a citation, and the caller falls back to
    // searching it. Reported as a successful empty result so the two are
    // distinguishable.
    return ok({ reference: ref, matches: [] });
  }

  const passages = await getPassagesByKeys(matches.map((m) => m.passageKey));
  const found = new Map(passages.map((p) => [p.passageKey, p]));

  return ok({
    reference: ref,
    matches: matches
      .filter((m) => found.has(m.passageKey))
      .map((m) => {
        const passage = found.get(m.passageKey)!;
        return {
          passageId: passage.id,
          passageKey: m.passageKey,
          textId: passage.textId,
          book: m.bookLabel,
          chapter: m.chapter,
          verse: m.verse,
          translation: passage.translation,
          originalText: passage.originalText ?? '',
        };
      }),
  });
});

app.post('/api/passages/batch', async (request: FastifyRequest<{ Body: { keys?: unknown } }>, reply: FastifyReply) => {
  const raw = request.body?.keys;
  const keys = Array.isArray(raw)
    ? raw.filter((k): k is string => typeof k === 'string').map((k) => k.trim().slice(0, 200)).filter(Boolean)
    : [];
  if (keys.length === 0 || keys.length > 50) {
    return fail(reply, 400, 'INVALID_INPUT', 'Provide 1-50 passage keys');
  }
  return ok({ passages: await getPassagesByKeys(keys) });
});

// ---------------------------------------------------------------- texts
/*
 * Corpus statistics, and the home of the numbers that used to sit on /health.
 *
 * Nothing polls this on a timer, so it can afford to be thorough. The embedded
 * count in particular has to parse 45,453 JSONB values, which is ~2s and is why
 * it moved off the liveness route rather than being made faster — there is no
 * faster way to evaluate jsonb_array_length across every row, because when every
 * row matches, a sequential scan is the correct plan.
 */
/*
 * `?include=embeddings` is opt-in because the query it guards is ruinous.
 *
 *   SELECT count(*) FROM passages WHERE jsonb_array_length(embeddings) > 0
 *
 * took 53.6 seconds on its own, measured against production: a full scan that
 * evaluates a JSON function over all 45,453 rows, every one of which carries an
 * embedding vector. It sat on this route unguarded and unmemoised, so every
 * page load paid it, and at 61 seconds the whole request crossed the host's
 * 60 second limit and came back as a 500 through the web proxy.
 *
 * Which meant `fetchCoverage()` had been failing silently in production for as
 * long as this route existed: the unindexed markers on the search filters, the
 * partial-coverage warning, and the "this deployment searches only some of the
 * texts" copy were all dead, because the one call they shared never resolved.
 *
 * Only the settings page displays embedding counts. The search page needs
 * coverage and nothing else, so the scan is now asked for explicitly and
 * memoised for anyone who does.
 */
app.get('/api/texts', async (request: FastifyRequest<{ Querystring: { include?: string } }>, reply: FastifyReply) => {
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
  // Serve the cached manifest snapshot instead of recomputing counts on every
  // request. On ingest the previous snapshot is served as stale while a refresh
  // loads; if there is no snapshot at all, fail fast rather than serialize the
  // whole burst behind a cold build.
  const snapshot = await getCorpusManifest();
  const stats = snapshot.stats;
  const passages = stats.totals.passages;
  const coverage = snapshot.coverage;

  const wanted = (request.query?.include ?? '').split(',').includes('embeddings');
  const embeddingConfig = getEmbeddingConfig();

  return ok({
    ...stats,
    search: {
      passagesIndexed: coverage.indexedPassages,
      passagesTotal: passages,
      indexedTexts: coverage.indexedTexts ?? coverage.allTexts,
      unindexedTexts: coverage.allTexts.filter((t) => !new Set(coverage.indexedTexts ?? coverage.allTexts).has(t)),
      partial: coverage.indexedPassages < passages,
    },
    embeddings: {
      provider: embeddingConfig?.provider ?? null,
      model: embeddingConfig?.model ?? null,
      embedded: wanted ? await embeddedPassageCount() : null,
      of: passages,
    },
    manifest: {
      version: snapshot.version,
      generatedAt: snapshot.generatedAt,
      fingerprint: snapshot.fingerprint,
      stale: snapshot.stale ?? false,
      partial: snapshot.partial ?? false,
    },
  });
});

app.get('/api/texts/:textId', async (request: FastifyRequest<{ Params: { textId: string } }>, reply: FastifyReply) => {
  const textId = parse(TextIdSchema, request.params.textId);
  return ok(await getTextStats(textId));
});

app.get('/api/texts/:textId/books', async (request: FastifyRequest<{ Params: { textId: string } }>, reply: FastifyReply) => {
  const textId = parse(TextIdSchema, request.params.textId);
  const books = await getBooks(textId);
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return ok({ textId, books, total: books.length });
});

app.get('/api/texts/:textId/books/:bookId', async (request: FastifyRequest<{ Params: { textId: string; bookId: string } }>, reply: FastifyReply) => {
  const textId = parse(TextIdSchema, request.params.textId);
  const book = await getBook(textId, boundedString(request.params.bookId, 100));
  if (!book) return fail(reply, 404, 'NOT_FOUND', `No book ${request.params.bookId} in ${textId}`);
  return ok(book);
});

/*
 * Reading, as against searching.
 *
 * One chapter per request, with the chapter list, the English translations and
 * the neighbouring books attached, so turning a page needs no further round trip.
 * The original text travels with the English rather than behind a toggle: a
 * reader working through a Hebrew or Arabic scripture wants both at once, and
 * naming the source beside the rendering is this project's standing rule.
 */
app.get('/api/texts/:textId/books/:bookId/read', async (request: FastifyRequest<{ Params: { textId: string; bookId: string }; Querystring: { chapter?: string; translation?: string } }>, reply: FastifyReply) => {
  const textId = parse(TextIdSchema, request.params.textId);
  const bookId = boundedString(request.params.bookId, 100);
  const chapter = request.query.chapter === undefined ? undefined : Number(request.query.chapter);
  if (chapter !== undefined && (!Number.isInteger(chapter) || chapter < 1)) {
    return fail(reply, 400, 'INVALID_CHAPTER', 'Chapter must be a positive integer');
  }
  const reading = await getBookReading(textId, bookId, {
    chapter,
    translationId: boundedString(request.query.translation, 80) || undefined,
  });
  if (!reading) {
    return fail(reply, 404, 'NOT_FOUND', `No book ${bookId} in ${textId}, or it has no English translation`);
  }
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  // Once per book, not once per verse: the dating is book-level and a chapter
  // can hold hundreds of verses.
  return ok({ ...reading, historical: getHistoricalContext(textId, bookId) });
});

app.get(
  '/api/texts/:textId/books/:bookId/passages',
  async (request: FastifyRequest<{ Params: { textId: string; bookId: string }; Querystring: { limit?: string; offset?: string } }>, reply: FastifyReply) => {
    const textId = parse(TextIdSchema, request.params.textId);
    const bookId = boundedString(request.params.bookId, 100);
    const limit = clampInt(request.query.limit, 1, 500, 100);
    const offset = clampInt(request.query.offset, 0, Number.MAX_SAFE_INTEGER, 0);
    const passages = await getPassagesByBook(textId, bookId, limit, offset);
    return ok({ textId, book: bookId, passages, total: passages.length, limit, offset });
  }
);

app.get(
  '/api/texts/:textId/books/:bookId/chapters/:chapter',
  async (request: FastifyRequest<{ Params: { textId: string; bookId: string; chapter: string } }>, reply: FastifyReply) => {
    const textId = parse(TextIdSchema, request.params.textId);
    const bookId = boundedString(request.params.bookId, 100);
    const chapter = Number(request.params.chapter);
    if (!Number.isInteger(chapter) || chapter < 1) {
      return fail(reply, 400, 'INVALID_CHAPTER', 'Chapter must be a positive integer');
    }
    return ok({ textId, book: bookId, chapter, passages: await getPassagesByChapter(textId, bookId, chapter) });
  }
);

// ---------------------------------------------------------------- recommendations
app.post('/api/recommendations', {
  // 20/min anonymous, 600/min licensed, optional per-key daily cap, and a
  // semaphore admission check before the expensive ranking starts.
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 32 * 1024,
}, async (request: FastifyRequest) => {
  const body = parse(RecommendationBodySchema, request.body);
  const { passageId, passageKey, locale, weights, ...rest } = body;
  const sourceRef = passageId ?? passageKey;
  if (!sourceRef) throw new HttpError(400, 'MISSING_PASSAGE', 'passageId or passageKey is required');
  const source = await resolvePassage(sourceRef);
  if (!source) throw new NotFoundError(`Passage not found: ${sourceRef}`);
  const recommendations = await generateRecommendations({
    ...rest,
    passageId: source.id,
    passageKey,
    locale,
    weights: normalizeWeights(weights),
  });
  void recordProductUsage({ surface: 'recommendations', category: 'total', key: 'recommendations' });
  return ok(recommendations);
});

app.get(
  '/api/recommendations/explain/:sourceId/:targetId',
  async (request: FastifyRequest<{ Params: { sourceId: string; targetId: string }; Querystring: { weights?: string } }>, reply: FastifyReply) => {
    const weights = parseWeightsParam(request.query.weights);
    return ok(await getRecommendationExplanation(
      boundedString(request.params.sourceId, 200),
      boundedString(request.params.targetId, 200),
      weights
    ));
  }
);

// ---------------------------------------------------------------- themes
app.get('/api/themes/:theme/journey', async (request: FastifyRequest<{ Params: { theme: string }; Querystring: { texts?: string; limit?: string } }>, reply: FastifyReply) => {
  const theme = boundedString(request.params.theme, 100);
  const texts = request.query.texts?.split(',').filter((t): t is TextId => TextIdSchema.safeParse(t).success);
  const limit = clampInt(request.query.limit, 1, 100, 20);
  const cacheKey = `theme-journey:${theme}:${(texts ?? []).slice().sort().join(',')}:${limit}`;
  const journey = await cached(cacheKey, () => getThematicJourney(theme, texts, limit));
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return ok({ theme, journey });
});

app.get('/api/themes/:theme/map', async (request: FastifyRequest<{ Params: { theme: string } }>) => {
  return ok(await getThemeMap(boundedString(request.params.theme, 100)));
});

/*
 * One theme, one column per tradition.
 *
 * `bar` is a query parameter rather than a constant so the reader can move it and
 * see what changes, which is the point: the bar decides which columns exist, so
 * hiding it would make an absence of evidence look like an absence of content.
 *
 * An unknown theme is a 404 rather than an empty comparison. A theme with no
 * labelled passages anywhere is a valid 200 with every column absent, which is a
 * different answer from a theme that does not exist.
 */
/*
 * A figure named across traditions.
 *
 * `?figure=` on the passage route rather than a second one, because the question
 * "which figures does this passage name" is a property of the passage and there
 * is exactly one passage.
 */
app.get('/api/figures', async (_request, reply: FastifyReply) => {
  const figures = await cached('figures:list', () => listFigures(), catalogueCache);
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return ok({ figures });
});

app.get('/api/figures/:slug', async (request: FastifyRequest<{ Params: { slug: string }; Querystring: { limit?: string } }>, reply: FastifyReply) => {
  const slug = boundedString(request.params.slug, 100);
  const limit = clampInt(request.query.limit, 1, 12, 4);
  const figure = await cached(
    `figure:${slug}:${limit}`,
    () => getFigure(slug, limit),
    catalogueCache
  );
  if (!figure) return fail(reply, 404, 'NOT_FOUND', `No figure called "${slug}"`);
  reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  return ok(figure);
});

app.get('/api/themes/:theme/compare', async (request: FastifyRequest<{ Params: { theme: string }; Querystring: { bar?: string; texts?: string; per?: string } }>, reply: FastifyReply) => {
  const theme = boundedString(request.params.theme, 100);
  if (!isKnownTheme(theme)) return fail(reply, 404, 'NOT_FOUND', `"${theme}" is not a theme in the taxonomy`);

  const requested = Number(request.query.bar);
  const bar = Number.isFinite(requested) ? Math.min(Math.max(requested, 0), 1) : undefined;
  const texts = request.query.texts?.split(',').filter((t): t is TextId => TextIdSchema.safeParse(t).success);
  const per = Number(request.query.per);
  const perColumn = Number.isFinite(per) ? Math.min(Math.max(per, 1), 10) : undefined;

  return ok(await compareTheme(theme, { bar, texts, perColumn }));
});

app.get('/api/themes/:theme/shared', async (request: FastifyRequest<{ Params: { theme: string }; Querystring: { keys: string } }>, reply: FastifyReply) => {
  const keys = (request.query.keys ?? '')
    .split(',')
    .map((key) => key.trim().slice(0, 200))
    .filter((key) => key && PassageKeySchema.safeParse(key).success)
    .slice(0, 50);
  if (keys.length < 2) return fail(reply, 400, 'INVALID_INPUT', 'Pass at least two passage keys as ?keys=a,b');

  const passages = await getPassagesByKeys(keys);
  return ok({ theme: boundedString(request.params.theme, 100), sharedThemes: computeSharedThemes(passages) });
});

// ---------------------------------------------------------------- weights
/*
 * A reader's weights belong to the reader, not to whatever id is in the path.
 *
 * This used to read and write `request.params.userId` with no authentication,
 * which let anyone overwrite anyone else's preferences by guessing an id. The
 * anonymous cookie is the only identity this app has, so it is the one used;
 * the path segment remains for URL compatibility and is deliberately ignored.
 */
app.get('/api/users/:userId/weights', async (request: FastifyRequest<{ Params: { userId: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  return ok(await getUserWeights(userId));
});

app.put('/api/users/:userId/weights', async (request: FastifyRequest<{ Params: { userId: string } }>, reply: FastifyReply) => {
  const userId = identityOf(request, reply);
  const weights = parse(WeightsBodySchema, request.body);
  await setUserWeights(userId, weights);
  return ok(weights);
});

// ---------------------------------------------------------------- comparison
app.post('/api/compare', {
  // Compare is model-heavy on some paths; keep it on the same budget as weigh.
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 32 * 1024,
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const body = parse(ComparisonRequestSchema, request.body);
  const result = await comparePassages(body);
  // Anonymously record co-studied pairs so the Central Brain learns which
  // cross-corpus passages readers actually study side-by-side.
  const keys = result.passages.map((p) => p.passageKey);
  if (keys.length >= 2) {
    for (let i = 0; i < keys.length; i += 1) {
      for (let j = i + 1; j < keys.length; j += 1) {
        void recordCoStudyPair(keys[i], keys[j], 'compare');
      }
    }
  }
  return ok({ ...result, shareUrl: generateComparisonUrl(keys) });
});

app.get(
  '/api/compare/translations/:textId/:book/:chapter/:verse',
  async (request: FastifyRequest<{ Params: { textId: string; book: string; chapter: string; verse: string }; Querystring: { translations?: string } }>) => {
    const textId = parse(TextIdSchema, request.params.textId);
    const chapter = Number(request.params.chapter);
    const verse = Number(request.params.verse);
    if (!Number.isInteger(chapter) || !Number.isInteger(verse) || chapter < 1 || verse < 1) {
      throw new HttpError(400, 'INVALID_REFERENCE', 'Chapter and verse must be positive integers');
    }
    const translations = (request.query.translations ?? '')
      .split(',')
      .map((t) => t.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 10);
    return ok(await getParallelTranslations(textId, boundedString(request.params.book, 100), chapter, verse, translations));
  }
);
}

/**
 * Cross-references for a passage, or an empty list if detection fails.
 * A slow first load should still show the passage, so detection never fails the
 * request.
 */
async function crossReferencesFor(request: FastifyRequest, passageId: string, refresh: boolean) {
try {
  return (await getCrossReferencesForPassage(passageId, { refresh })).references;
} catch (error) {
  request.log.warn({ err: error }, 'cross-reference detection failed; serving the passage without them');
  return [];
}
}

function parseWeightsParam(raw?: string) {
if (!raw) return undefined;
try {
  const parsed = JSON.parse(raw) as Record<string, number>;
  const weights = WeightsBodySchema.safeParse(parsed);
  return weights.success ? weights.data : undefined;
} catch {
  return undefined;
}
}
