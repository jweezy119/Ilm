/**
 * HTTP routes.
 *
 * Handlers stay thin: validate, call a service, wrap the result. Every response
 * uses the same { success, data } / { success, error } envelope.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  TextIdSchema,
  TextId,
  RecommendationWeightsInputSchema,
  PassageKeySchema as SharedPassageKeySchema,
  ComparisonRequestSchema,
  LicenseTierSchema,
  WorkspaceBundleSchema,
  parseCitation,
} from '@ilm/shared';
import { searchPassages, logSearch, listThemes, getIndexStats } from '../services/search';
import { synthesise } from '../services/tts';
import { crossExamine } from '../services/cross-examine';
import { weighInput } from '../services/weigh';
import { trafficStats } from '../services/traffic';
import {
  getObservabilitySnapshot,
  recordSavantObservation,
  renderPrometheusMetrics,
} from '../services/observability';
import { compareTheme, isKnownTheme } from '../services/compare';
import { getFigure, getFiguresForPassage, listFigures } from '../services/figures';
import {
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
  prisma,
} from '../services/passage';
import { getBookReading } from '../services/reader';
import {
  generateRecommendations,
  getRecommendationExplanation,
  getThematicJourney,
  getThemeMap,
  getUserWeights,
  setUserWeights,
  normalizeWeights,
} from '../services/recommendation';
import { comparePassages, getParallelTranslations, generateComparisonUrl, computeSharedThemes } from '../services/comparison';
import { getCrossReferencesForPassage } from '../services/crossrefs';
import { getPassageJourney, DEFAULT_PER_GROUP } from '../services/journey';
import { getTopics } from '../services/topics';
import { getCitationsForPassage } from '../services/citations';
import { getRelatedPassages } from '../services/related';
import {
  resolveIdentity,
  cookieOptions,
  getLibrary,
  getSavedKeys,
  savePassage,
  removePassage,
  listCollections,
  createCollection,
  deleteCollection,
  LIBRARY_COOKIE,
} from '../services/library';
import { cached, corpusCache, catalogueCache, LruCache } from '../lib/corpus-cache';
import { repairStatus } from '../services/sefaria-repair';
import {
  listJourneys,
  createJourney,
  renameJourney,
  deleteJourney,
  addJourneyNode,
  addJourneyNodesBatch,
  removeJourneyNode,
  setJourneyNodeNote,
  reorderJourney,
  getJourneyGraph,
  JourneyError,
} from '../services/journey-graph';
import { lookupWord } from '../services/lexicon';
import { classifySearchIntent } from '../services/typesafe';
import { getJevJudge, describeJudgeChain, judgeBudget, judgeLatency, layaHealth } from '../services/typesafe-client';
import { getSavantClient } from '../services/savant';
import { isIndexReady, invalidateOramaIndex, indexedTextIds, engineName, compactIndexStats } from '../search/engine';
import { isPackStorageEnabled } from '../lib/pack-store';
import { getEmbeddingConfig } from '../services/embeddings';
import {
  mintLicense,
  verifyLicenseKey,
  getActiveLicenseForWorkspace,
  activateLicenseForWorkspace,
  listLicenses,
  revokeLicense,
  exportWorkspace,
  importWorkspace,
} from '../services/licenses';
import { buildOpenApiSpec, LLMS_FULL_TXT, LLMS_TXT } from '../services/openapi';
import { buildMcpServerCard, handleMcpPayload } from '../services/mcp';
import { getBrainStats, recordCoStudyPair, recordQuerySignal } from '../services/brain';
import { consumeMcpQuota } from '../services/mcp-usage';
import { applySquareSubscriptionEvent, claimSquareLicense, subscriptionFromEvent, verifySquareSignature } from '../services/square';
import { getWordConcordance } from '../services/concordance';
import { auditText, MAX_AUDIT_TEXT_CHARS } from '../services/audit';
import { runSavantDeepRead, SAVANT_SCOPES } from '../services/savant-deep-read';
import { SavantScopeIdSchema } from '@ilm/shared';

import { HttpError } from '../lib/errors';
import {
  boundedString,
  clampInt,
  extractApiKey,
  isSafeTtsLang,
  safeDecodeParam,
} from '../lib/security';

function isAdminAuthorized(request: FastifyRequest): boolean {
  const expected = process.env.ADMIN_TOKEN?.trim();
  if (!expected) return false;
  const auth = request.headers.authorization ?? '';
  const raw = auth.startsWith('Bearer ')
    ? auth.slice(7).trim()
    : String(request.headers['x-admin-token'] ?? '').trim();
  if (!raw) return false;
  const a = Buffer.from(raw);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The single admin gate. Returns a reply when unauthorized, null when allowed. */
function requireAdmin(request: FastifyRequest, reply: FastifyReply): FastifyReply | null {
  if (isAdminAuthorized(request)) return null;
  return fail(reply, 401, 'UNAUTHORIZED', 'Valid ADMIN_TOKEN required');
}

const SearchBodySchema = z.object({
  query: z.string().min(1).max(500),
  intent: z.enum(['comparison', 'explanation', 'thematic_study', 'linguistic_analysis', 'cross_reference', 'reading', 'unknown']).optional(),
  filters: z
    .object({
      texts: z.array(TextIdSchema).optional(),
      books: z.array(z.string()).optional(),
      chapters: z.array(z.number().int().positive()).optional(),
      languages: z.array(z.enum(['arabic', 'hebrew', 'aramaic', 'greek', 'english'])).optional(),
      themes: z.array(z.string()).optional(),
    })
    .optional(),
  limit: z.number().int().positive().max(100).default(20),
  offset: z.number().int().nonnegative().default(0),
  includeScores: z.boolean().default(true),
  // One extra Jev request per search; turn it off for cheap literal search.
  semantic: z.boolean().default(true),
  expand: z.boolean().default(true),
});

const PassageKeySchema = SharedPassageKeySchema;

const RecommendationBodySchema = z.object({
  passageId: z.string().min(1),
  weights: RecommendationWeightsInputSchema.optional(),
  limit: z.number().int().positive().max(25).default(10),
  excludeTexts: z.array(TextIdSchema).optional(),
  excludeSameBook: z.boolean().default(false),
  minScore: z.number().min(0).max(1).default(0.15),
});

// The comparison body is validated by the shared schema rather than a second copy
// here. Two copies is how the passage cap came to disagree with the one the web
// client enforces.

const WeightsBodySchema = z
  .object({
    thematic: z.number().min(0).max(1),
    linguistic: z.number().min(0).max(1),
    historical: z.number().min(0).max(1),
    narrative: z.number().min(0).max(1),
    theological: z.number().min(0).max(1),
  })
  .refine((w) => Math.abs(w.thematic + w.linguistic + w.historical + w.narrative + w.theological - 1) < 0.02, {
    message: 'Weights must sum to 1.0',
  });

// ============================================================================
// HELPERS
// ============================================================================

const ok = (data: unknown) => ({ success: true as const, data });

function fail(reply: FastifyReply, status: number, code: string, message: string, details?: unknown) {
  return reply.status(status).send({ success: false, error: { code, message, ...(details ? { details } : {}) } });
}

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Request body failed validation', result.error.flatten());
  }
  return result.data;
}

// ============================================================================
// ROUTES
// ============================================================================

interface Coverage {
  indexedPassages: number;
  allTexts: string[];
  /** Texts the engine has, or null when it has all of them. */
  indexedTexts: string[] | null;
}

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

async function coverageCache(passages: number): Promise<Coverage> {
  if (coverageMemo && Date.now() - coverageMemo.at < 60_000) return coverageMemo.value;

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
}



export async function registerRoutes(app: FastifyInstance): Promise<void> {
  // ---------------------------------------------------------------- health
  /*
   * Liveness only, and deliberately so.
   *
   * This route was answering with corpus statistics, which meant it counted every
   * passage to report `passagesIndexed` and parsed 45,453 JSONB values to count
   * embedded ones. The second is a full scan by nature — `jsonb_array_length` has
   * to be evaluated per row, and when every row matches the planner rightly
   * prefers a sequential scan to an index range — so it measured 1,988 ms. At
   * that cost the platform's own health check timed out, the service was
   * restarted for being slow, and it did it again on the next cold pool.
   *
   * None of that is a liveness signal. A service that cannot count its own
   * embeddings is still serving requests. So this answers from memory only, and
   * the numbers a reader or an operator actually wants live in /api/corpus,
   * which nothing polls on a timer.
   */
  app.get('/health', async () => {
    const judge = getJevJudge();

    return ok({
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? '0.1.0',
      search: {
        ready: isIndexReady(),
        // Which engine answered, because the two rank differently: the in-process
        // index matches theme names and book slugs, Postgres matches the scripture.
        engine: engineName,
        ...(engineName === 'compact' ? { compact: compactIndexStats() } : {}),
      },
      storage: isPackStorageEnabled() ? 'pack' : 'postgres',
      // Kept for compatibility with anything already reading `jev`, but the chain
      // below is the real answer: `configured` is true only if some engine can run.
      jev: {
        configured: judge.available,
        reason: judge.reason,
        // What a hosted judgment costs in wall-clock time. Zero calls when no
        // key is configured, which is the honest reading rather than an error.
        latency: judgeLatency(),
      },
      // Every engine in the order it is tried, so a reader can see whether a result
      // was judged by the hosted model, by something running locally, or not at all.
      judges: describeJudgeChain(),
      laya: layaHealth(),
      // Long-context generation is a separate engine from the judge chain. Its
      // budget and circuit are reported here for the same reason Jev's are:
      // a silent spend stop is worse than a visible one.
      savant: getSavantClient().health(),
      // What this process has spent on the hosted judge, and the ceiling it will
      // not pass. Surfaced so a budget stop is visible rather than silent.
      budget: {
        spentUsd: Number(judgeBudget().spentUsd.toFixed(6)),
        limitUsd: judgeBudget().limitUsd,
        exhausted: judgeBudget().exhausted,
        refused: judgeBudget().refused,
      },
      /*
       * How often the corpus is being answered without the database.
       *
       * In memory, because it is a property of this process and disappears with
       * it, which makes it a liveness-adjacent number in the same way the rest of
       * this route is: it is here because an operator will want it and nowhere
       * else would look, and it costs nothing to read.
       */
      cache: { corpus: corpusCache.stats, catalogue: catalogueCache.stats },
    });
  });


  app.post('/api/search', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = parse(SearchBodySchema, request.body);
    const result = await searchPassages(body);

    void logSearch({
      query: body.query,
      intent: result.intent,
      filters: body.filters,
      resultCount: result.results.length,
      tookMs: result.tookMs,
      userId: boundedString(headerValue(request, 'x-user-id'), 200) || undefined,
      sessionId: boundedString(headerValue(request, 'x-session-id'), 200) || undefined,
    });

    return ok(result);
  });

  app.get('/api/search/suggest', async (request: FastifyRequest<{ Querystring: { q?: string; limit?: string } }>) => {
    const q = boundedString(request.query.q, 500);
    const limit = clampInt(request.query.limit, 1, 20, 5);
    if (q.length < 2) return ok({ suggestions: [] });

    const result = await searchPassages({ query: q, limit, offset: 0, includeScores: true, semantic: false, expand: true });
    const suggestions = result.results.map((r) => `${r.passage.book} ${r.passage.chapter}:${r.passage.verse}`);
    return ok({ suggestions: [...new Set(suggestions)].slice(0, limit) });
  });

  app.post('/api/search/intent', {
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body: { query?: string } }>) => {
    const query = boundedString(request.body?.query, 500);
    if (query.length < 3) return ok({ intent: 'unknown', confidence: 0, source: 'derived' });
    return ok(await classifySearchIntent(query));
  });

  app.post('/api/cross-examine', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body: { query?: string } }>) => {
    const query = boundedString(request.body?.query, 500);
    if (query.length < 2) return ok({ query, resultsByCorpus: {}, source: 'derived' });
    return ok(await crossExamine(query));
  });

  app.get('/api/cross-examine', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Querystring: { q?: string } }>, reply: FastifyReply) => {
    const query = boundedString(request.query.q, 500);
    if (query.length < 2) return ok({ query, resultsByCorpus: {}, source: 'derived' });
    reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=900');
    return ok(await crossExamine(query));
  });

  /*
   * Weigh a statement or question against the chosen traditions.
   *
   * POST rather than GET because the tradition list is a body-sized set and the
   * input can be a full sentence; the response carries verbatim passages, so it
   * is not cached by intermediaries.
   */
  app.post('/api/weigh', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body: { input?: string; texts?: string[]; limit?: number } }>) => {
    const input = boundedString(request.body?.input, 1000);
    if (input.length < 2) {
      return ok({ input, inputKind: 'statement', overall: 'unknown', traditions: [], source: 'derived', tookMs: 0 });
    }

    const texts = Array.isArray(request.body?.texts)
      ? request.body.texts.filter((t): t is TextId => TextIdSchema.safeParse(t).success)
      : undefined;
    const limit = Math.min(5, Math.max(1, Number(request.body?.limit ?? 3) || 3));

    return ok(await weighInput({ input, texts, limit }));
  });

  // ---------------------------------------------------------------- observability
  /*
   * Prometheus 0.0.4 text exposition for Fly.io managed Grafana (`[metrics]`
   * in fly.toml). Aggregate counters and histograms only — zero PII, zero
   * prompts, zero secrets.
   */
  app.get('/metrics', async (_request, reply: FastifyReply) => {
    reply
      .header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
      .header('Cache-Control', 'no-store');
    return renderPrometheusMetrics();
  });

  app.get('/api/admin/observability', async (request: FastifyRequest, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;
    reply.header('Cache-Control', 'no-store');
    return ok(getObservabilitySnapshot());
  });

  // ---------------------------------------------------------------- traffic
  /*
   * Aggregate counters for the dashboard: per day, per surface, per route or
   * tool. Counts only, so this is safe to serve without a key.
   */
  app.get('/api/traffic/stats', async (request: FastifyRequest<{ Querystring: { days?: string } }>) => {
    const days = Math.min(90, Math.max(1, Number(request.query.days ?? 14) || 14));
    return ok(await trafficStats(days));
  });

  // ---------------------------------------------------------------- central brain
  app.get('/api/brain/stats', async () => ok(await getBrainStats()));

  app.post(
    '/api/signals/interaction',
    async (
      request: FastifyRequest<{ Body: { query?: string; passageKey?: string; action?: string } }>,
      reply: FastifyReply
    ) => {
      const query = boundedString(request.body?.query, 500);
      const passageKey = boundedString(request.body?.passageKey, 200);
      const action = request.body?.action;
      if (query.length < 2 || !passageKey || !PassageKeySchema.safeParse(passageKey).success) {
        return fail(reply, 400, 'INVALID_INPUT', 'query and a valid passageKey are required');
      }
      if (action !== 'click' && action !== 'save' && action !== 'compare') {
        return fail(reply, 400, 'INVALID_INPUT', 'action must be click, save, or compare');
      }
      await recordQuerySignal({ query, passageKey, action });
      return ok({ recorded: true });
    }
  );

  app.post(
    '/api/signals/pair',
    async (
      request: FastifyRequest<{ Body: { sourceKey?: string; targetKey?: string; kind?: string } }>,
      reply: FastifyReply
    ) => {
      const sourceKey = boundedString(request.body?.sourceKey, 200);
      const targetKey = boundedString(request.body?.targetKey, 200);
      const kind = request.body?.kind ?? 'compare';
      if (
        !sourceKey ||
        !targetKey ||
        sourceKey === targetKey ||
        !PassageKeySchema.safeParse(sourceKey).success ||
        !PassageKeySchema.safeParse(targetKey).success
      ) {
        return fail(reply, 400, 'INVALID_INPUT', 'Two distinct, valid passage keys are required');
      }
      if (kind !== 'compare' && kind !== 'journey' && kind !== 'save') {
        return fail(reply, 400, 'INVALID_INPUT', 'kind must be compare, journey, or save');
      }
      await recordCoStudyPair(sourceKey, targetKey, kind);
      return ok({ recorded: true });
    }
  );

  app.get('/api/themes', async () => ok({ themes: await listThemes() }));

  // ---------------------------------------------------------------- tts
  /*
   * The default voice is an unofficial free endpoint with no published quota.
   * One reader replaying a chapter is fine; a crawler hammering /api/tts would
   * get that endpoint blocked for everyone. Cap this route independently of the
   * global 600/60s limit — 30 a minute is still a chapter at normal speed.
   */
  app.get('/api/tts', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Querystring: { text?: string; lang?: string } }>, reply: FastifyReply) => {
    const text = typeof request.query.text === 'string' ? request.query.text.trim() : '';
    const lang = boundedString(request.query.lang, 16) || 'en';
    if (!text) return fail(reply, 400, 'INVALID_INPUT', 'Text is required');
    // The language tag is interpolated into the upstream URL; only a real tag
    // shape is allowed through.
    if (!isSafeTtsLang(lang)) return fail(reply, 400, 'INVALID_INPUT', 'Unsupported language tag');

    /*
     * Google's endpoint truncates or refuses long input, and a long passage is
     * split into pieces by the caller. A clean refusal here beats audio that
     * stops halfway through a verse.
     */
    if (text.length > 500) {
      return fail(reply, 413, 'TOO_LONG', 'That is too long to be spoken in one piece');
    }

    try {
      const { audio, cached } = await synthesise(text, lang);
      reply.header('Content-Type', 'audio/mpeg');
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      // Reported rather than assumed, so the saving can be seen from outside.
      reply.header('x-tts-cache', cached ? 'hit' : 'miss');
      return reply.send(audio);
    } catch (error) {
      request.log.warn({ err: error }, 'tts failed');
      return fail(reply, 502, 'BAD_GATEWAY', 'Failed to fetch TTS');
    }
  });

  app.get('/api/lexicon', async (request: FastifyRequest<{ Querystring: { word?: string } }>, reply: FastifyReply) => {
    const word = (request.query.word ?? '').trim();
    if (!word) throw new HttpError(400, 'VALIDATION_ERROR', 'A word is required');
    reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
    // Bounded so a long sentence cannot be sent as one lookup.
    if (word.length > 64) throw new HttpError(400, 'VALIDATION_ERROR', 'That is too long to be a single word');
    return ok(await lookupWord(word));
  });

  app.get(
    '/api/lexicon/concordance',
    async (request: FastifyRequest<{ Querystring: { word?: string; limit?: string } }>, reply: FastifyReply) => {
      const word = (request.query.word ?? '').trim();
      if (!word) return fail(reply, 400, 'VALIDATION_ERROR', 'A word is required');
      if (word.length > 64) return fail(reply, 400, 'VALIDATION_ERROR', 'That is too long to be a single word');
      const limit = Math.min(12, Math.max(1, Number(request.query.limit ?? 6) || 6));
      reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=900');
      return ok(await getWordConcordance(word, limit));
    }
  );

  app.get(
    '/api/passages/context/:key',
    async (request: FastifyRequest<{ Params: { key: string }; Querystring: { window?: string } }>, reply: FastifyReply) => {
      const key = boundedString(safeDecodeParam(request.params.key), 200);
      if (!key) return fail(reply, 400, 'VALIDATION_ERROR', 'Passage key is required');
      const windowSize = Math.min(5, Math.max(1, Number(request.query.window ?? 3) || 3));
      const focal = (await getPassageByKey(key)) ?? (await resolvePassage(key));
      if (!focal) return fail(reply, 404, 'NOT_FOUND', `Passage not found: ${key}`);

      const chapterPassages = await getPassagesByChapter(focal.textId, focal.book, focal.chapter);
      const focalIdx = chapterPassages.findIndex((p) => p.passageKey === focal.passageKey);
      const slice =
        focalIdx >= 0
          ? chapterPassages.slice(
              Math.max(0, focalIdx - windowSize),
              Math.min(chapterPassages.length, focalIdx + windowSize + 1)
            )
          : [focal];

      reply.header('Cache-Control', 'public, max-age=600, stale-while-revalidate=3600');
      return ok({
        focalPassageKey: focal.passageKey,
        textId: focal.textId,
        book: focal.book,
        chapter: focal.chapter,
        window: windowSize,
        verses: slice.map((p) => ({
          passageKey: p.passageKey,
          verse: p.verse,
          isFocal: p.passageKey === focal.passageKey,
          originalText: p.originalText,
          translation: p.translation,
        })),
      });
    }
  );

  app.get('/api/search/stats', async () => ok(await getIndexStats()));

  // ---------------------------------------------------------------- passages
  app.get('/api/passages/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const passage = await getPassageById(boundedString(safeDecodeParam(request.params.id), 200));
    if (!passage) return fail(reply, 404, 'NOT_FOUND', `No passage with id ${request.params.id}`);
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

  /*
   * The reader's library.
   *
   * Every route below resolves an anonymous id from a cookie, minting one if it is
   * absent and setting it on the reply. There is no account and no signup: a tool
   * people open to check a reference cannot put an email wall in front of "save
   * this verse". The cost is that clearing cookies loses the library, which is
   * why a saved passage is treated as a staging area for a citation rather than
   * as the artefact.
   */
  const identityOf = (request: FastifyRequest, reply: FastifyReply) => {
    // Everything behind an identity is the reader's own data: never let a proxy
    // or browser cache it and hand it to the next person on the connection.
    reply.header('Cache-Control', 'private, no-store');
    const identity = resolveIdentity(request.cookies?.[LIBRARY_COOKIE]);
    if (identity.isNew) reply.setCookie(LIBRARY_COOKIE, identity.userId, cookieOptions());
    return identity.userId;
  };

  app.get('/api/library', async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    return ok({ entries: await getLibrary(userId) });
  });

  /** Just the keys, for the save buttons. Cheaper than the hydrated list. */
  app.get('/api/library/keys', async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    return ok({ keys: await getSavedKeys(userId) });
  });

  app.post('/api/library', async (request: FastifyRequest<{ Body: { passageKey?: string; collectionId?: string | null } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const passageKey = boundedString(request.body?.passageKey, 200);
    if (!passageKey) return fail(reply, 400, 'INVALID_INPUT', 'passageKey is required');
    if (!PassageKeySchema.safeParse(passageKey).success) {
      return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage key');
    }

    try {
      return ok(await savePassage(userId, passageKey, request.body?.collectionId));
    } catch (error) {
      // A key that parses but is not in the corpus is a client bug — a stale
      // bookmark, or a fabricated key — and a 404 is the honest answer.
      return fail(reply, 404, 'NOT_FOUND', error instanceof Error ? error.message : 'Passage not found');
    }
  });

  app.delete('/api/library/:passageKey', async (request: FastifyRequest<{ Params: { passageKey: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const removed = await removePassage(userId, boundedString(safeDecodeParam(request.params.passageKey), 200));
    // Deleting something that is not there is the state the caller wanted, so
    // this is a success rather than a 404.
    return ok({ removed });
  });

  app.get('/api/library/collections', async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    return ok({ collections: await listCollections(userId) });
  });

  app.post('/api/library/collections', async (request: FastifyRequest<{ Body: { name?: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const name = (request.body?.name ?? '').trim();
    if (!name) return fail(reply, 400, 'INVALID_INPUT', 'Collection name is required');
    try {
      return ok({ collection: await createCollection(userId, name) });
    } catch (error) {
      return fail(reply, 400, 'INVALID_INPUT', error instanceof Error ? error.message : 'Could not create collection');
    }
  });

  app.delete('/api/library/collections/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const removed = await deleteCollection(userId, request.params.id);
    return ok({ removed });
  });

  /* ==========================================================================
     Scholar Sync, Developer API Licenses & Portable Workspace Backup
     ========================================================================== */

  app.get('/api/license/me', async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'private, no-store');
    const apiKey = extractApiKey(request.headers);
    if (apiKey) {
      const info = await verifyLicenseKey(apiKey);
      return ok({ license: info, authenticatedVia: info ? 'api_key' : 'none' });
    }
    const userId = identityOf(request, reply);
    const info = await getActiveLicenseForWorkspace(userId);
    return ok({ license: info, authenticatedVia: info ? 'workspace' : 'none' });
  });

  /*
   * Self-serve key for a Square subscription.
   *
   * The buyer supplies the subscription id and the email Square has on the
   * customer. Both are checked against Square before anything is minted, and
   * the subscription can be claimed once.
   */
  app.post('/api/license/claim', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body: { subscriptionId?: string; email?: string } }>, reply: FastifyReply) => {
    const subscriptionId = boundedString(request.body?.subscriptionId, 128);
    const email = boundedString(request.body?.email, 200);
    if (!subscriptionId || !email) {
      return fail(reply, 400, 'INVALID_INPUT', 'Subscription id and email are required');
    }

    const result = await claimSquareLicense({ subscriptionId, email });
    if (result.ok) return ok({ rawKey: result.rawKey, license: result.license });

    const status = result.reason === 'not_configured' ? 503 : result.reason === 'already_claimed' ? 409 : 422;
    const messages: Record<string, string> = {
      not_configured: 'Key claiming is not available right now.',
      unknown_subscription: 'No Square subscription was found with that id.',
      not_active: 'That subscription is not active.',
      email_mismatch: 'That email does not match the subscription.',
      already_claimed: 'A key has already been issued for that subscription.',
    };
    return fail(reply, status, result.reason.toUpperCase(), messages[result.reason] ?? 'Could not claim a key.');
  });

  app.post('/api/license/activate', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body: { key?: string } }>, reply: FastifyReply) => {
    const key = boundedString(request.body?.key, 200);
    if (!key) return fail(reply, 400, 'INVALID_INPUT', 'License key is required');

    const currentUserId = identityOf(request, reply);
    const activated = await activateLicenseForWorkspace(key, currentUserId);
    if (!activated) {
      return fail(reply, 401, 'INVALID_LICENSE', 'License key is invalid, expired, or revoked');
    }

    reply.setCookie(LIBRARY_COOKIE, activated.workspaceUserId, cookieOptions());
    return ok({ license: activated.license, synced: true });
  });

  app.get('/api/workspace/export', async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    return ok(await exportWorkspace(userId));
  });

  app.post('/api/workspace/import', {
    bodyLimit: 512 * 1024,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const bundle = parse(WorkspaceBundleSchema, request.body);
    return ok(await importWorkspace(userId, bundle));
  });

  app.post('/api/admin/licenses', async (request: FastifyRequest<{ Body: { tier?: string; email?: string; expiresInDays?: number; dailyQuota?: number; rateLimitPerMin?: number; squareSubscriptionId?: string } }>, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;
    const tier = parse(LicenseTierSchema, request.body?.tier ?? 'scholar');
    const days = Number(request.body?.expiresInDays);
    const expiresAt = Number.isFinite(days) && days > 0 ? new Date(Date.now() + days * 86_400_000) : null;
    const dailyQuota = Number(request.body?.dailyQuota);
    const rateLimitPerMin = Number(request.body?.rateLimitPerMin);
    const minted = await mintLicense({
      tier,
      email: request.body?.email ?? null,
      expiresAt,
      ...(Number.isFinite(dailyQuota) && dailyQuota >= 0 ? { dailyQuota } : {}),
      ...(Number.isFinite(rateLimitPerMin) && rateLimitPerMin > 0 ? { rateLimitPerMin } : {}),
      ...(request.body?.squareSubscriptionId?.trim()
        ? { squareSubscriptionId: request.body.squareSubscriptionId.trim() }
        : {}),
    });
    return ok(minted);
  });

  /** Per-key MCP usage, the number a quota or an invoice should rest on. */
  app.get('/api/admin/mcp-usage', async (request: FastifyRequest<{ Querystring: { days?: string } }>, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;

    const days = Math.min(90, Math.max(1, Number(request.query.days ?? 7) || 7));
    const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const rows = await prisma.mcpUsageDaily.findMany({
      where: { day: { gte: since } },
      orderBy: [{ day: 'desc' }, { calls: 'desc' }],
      take: 2000,
      include: { license: { select: { keyPrefix: true, tier: true, email: true, dailyQuota: true } } },
    });

    return ok({
      days,
      rows: rows.map((row) => ({
        day: row.day,
        tool: row.tool,
        calls: row.calls,
        errors: row.errors,
        keyPrefix: row.license.keyPrefix,
        tier: row.license.tier,
        email: row.license.email,
        dailyQuota: row.license.dailyQuota,
      })),
    });
  });

  /*
   * Square subscription webhook.
   *
   * Registered in its own scope so the raw-body parser applies here and not to
   * every JSON route: the signature covers the exact bytes Square sent, and
   * re-serialising the parsed object would change them.
   */
  app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
      (request as FastifyRequest & { rawBody?: Buffer }).rawBody = body as Buffer;
      try {
        done(null, JSON.parse((body as Buffer).toString('utf8')));
      } catch (error) {
        done(error as Error, undefined);
      }
    });

    scope.post('/api/webhooks/square', async (request, reply) => {
      const signatureKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim();
      const notificationUrl = process.env.SQUARE_WEBHOOK_URL?.trim();
      if (!signatureKey || !notificationUrl) {
        return fail(reply, 503, 'NOT_CONFIGURED', 'Square webhook is not configured');
      }

      const rawBody = (request as FastifyRequest & { rawBody?: Buffer }).rawBody;
      const header = request.headers['x-square-hmacsha256-signature'];
      const signature = Array.isArray(header) ? header[0] : header;

      if (!rawBody || !verifySquareSignature({ rawBody, header: signature, notificationUrl, signatureKey })) {
        return fail(reply, 401, 'INVALID_SIGNATURE', 'Invalid Square signature');
      }

      const state = subscriptionFromEvent(request.body);
      const applied = state ? await applySquareSubscriptionEvent(state) : { matched: false };
      request.log.info(
        { type: (request.body as { type?: string })?.type, ...applied },
        'square webhook'
      );

      // Always 200 once verified: a non-2xx would make Square retry an event
      // that may never match a license.
      return ok({ received: true, ...applied });
    });
  });

  app.get('/api/admin/licenses', async (request: FastifyRequest, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;
    return ok({ licenses: await listLicenses() });
  });

  app.delete('/api/admin/licenses/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;
    const revoked = await revokeLicense(request.params.id);
    return ok({ revoked });
  });

  const auditCache = new LruCache<Awaited<ReturnType<typeof auditText>>>({
    ttlMs: 10 * 60_000,
    max: 256,
  });

  app.post(
    '/api/audit',
    {
      bodyLimit: 64 * 1024,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
    },
    async (request: FastifyRequest<{ Body: { text?: string } }>, reply: FastifyReply) => {
      const text = typeof request.body?.text === 'string' ? request.body.text.trim() : '';
      if (!text) {
        return fail(reply, 400, 'VALIDATION_ERROR', 'text is required');
      }
      if (text.length > MAX_AUDIT_TEXT_CHARS) {
        return fail(
          reply,
          400,
          'VALIDATION_ERROR',
          `text must be at most ${MAX_AUDIT_TEXT_CHARS.toLocaleString()} characters`
        );
      }
      reply.header('Cache-Control', 'no-store');
      const cacheKey = `audit:${createHash('sha256').update(text).digest('hex')}`;
      const result = await cached(cacheKey, () => auditText(text), auditCache);
      return ok(result);
    }
  );

  app.get('/api/savant/scopes', async (_request, reply: FastifyReply) => {
    const savant = getSavantClient().health();
    reply.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return ok({
      scopes: SAVANT_SCOPES,
      savant: {
        configured: savant.configured,
        model: savant.model,
        budgetExhausted: savant.budget.exhausted,
        circuit: savant.circuit,
      },
    });
  });

  // Compact canon bundle (~12,200 passages) for the opt-in OPFS Dedicated Worker
  // local search index. Schema-versioned with weak ETag + 304 Not Modified so
  // mobile revalidations transfer 0 bytes.
  app.get('/api/corpus/compact', async (request, reply: FastifyReply) => {
    const cachedEntry = await cached(
      'corpus:compact:v1',
      async () => {
        const rows = await prisma.passage.findMany({
          where: {
            OR: [
              { textId: { in: ['quran', 'gita', 'dhammapada', 'tao', 'enoch'] } },
              { textId: 'nt', bookSlug: { in: ['Matthew', 'Mark', 'Luke', 'John'] } },
            ],
          },
          select: {
            passageKey: true,
            textId: true,
            bookSlug: true,
            chapterNum: true,
            verseNum: true,
            primaryTranslation: true,
          },
          orderBy: [{ textId: 'asc' }, { verseOrder: 'asc' }],
        });
        const payload = {
          schemaVersion: 1 as const,
          scope: 'all-compact' as const,
          count: rows.length,
          passages: rows.map((r) => [
            r.passageKey,
            r.textId,
            r.bookSlug,
            r.chapterNum,
            r.verseNum,
            r.primaryTranslation,
          ]),
        };
        const digest = createHash('sha256')
          .update(`${payload.schemaVersion}:${payload.count}:${rows[0]?.passageKey ?? ''}:${rows[rows.length - 1]?.passageKey ?? ''}`)
          .digest('hex')
          .slice(0, 12);
        return { payload, etag: `W/"compact-v1-${payload.count}-${digest}"` };
      },
      catalogueCache
    );

    reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    reply.header('ETag', cachedEntry.etag);
    reply.header('X-Compact-Count', String(cachedEntry.payload.count));

    const ifNoneMatch = request.headers['if-none-match'];
    if (typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === cachedEntry.etag) {
      return reply.code(304).send();
    }

    return ok(cachedEntry.payload);
  });

  app.post(
    '/api/savant/deep-read',
    {
      config: { rateLimit: { max: 3, timeWindow: '1 minute' } },
    },
    async (
      request: FastifyRequest<{ Body: { scope?: string; query?: string } }>,
      reply: FastifyReply
    ) => {
      const parsedScope = SavantScopeIdSchema.safeParse(request.body?.scope);
      if (!parsedScope.success) {
        return fail(reply, 400, 'VALIDATION_ERROR', 'Valid scope is required');
      }
      const query = typeof request.body?.query === 'string' ? request.body.query.trim() : '';
      if (query.length < 3 || query.length > 400) {
        return fail(reply, 400, 'VALIDATION_ERROR', 'query must be between 3 and 400 characters');
      }
      reply.header('Cache-Control', 'no-store');
      const started = performance.now();
      const result = await runSavantDeepRead(parsedScope.data, query);
      const durationMs = performance.now() - started;
      const obs = recordSavantObservation({
        scope: parsedScope.data,
        source: result.source,
        fallbackReason: result.fallbackReason,
        cached: result.telemetry.cached,
        inputTokens: result.telemetry.inputTokens,
        cachedInputTokens: result.telemetry.cachedInputTokens,
        estimatedCostUsd: result.telemetry.estimatedCostUsd,
        durationMs,
      });
      request.log.info(
        {
          event: 'savant.deep_read',
          ...obs,
        },
        'savant deep-read completed'
      );
      return ok(result);
    }
  );

  /* ==========================================================================
     Agent-Native Discovery (/llms.txt, /openapi.json) & Hosted MCP (POST /mcp)
     ========================================================================== */

  app.get('/llms.txt', async (_request, reply: FastifyReply) => {
    reply
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return LLMS_TXT;
  });

  app.get('/llms-full.txt', async (_request, reply: FastifyReply) => {
    reply
      .header('Content-Type', 'text/markdown; charset=utf-8')
      .header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return LLMS_FULL_TXT;
  });

  app.get('/openapi.json', async (_request, reply: FastifyReply) => {
    reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return buildOpenApiSpec();
  });

  app.get('/.well-known/mcp.json', async (_request, reply: FastifyReply) => {
    reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return buildMcpServerCard();
  });

  app.get('/.well-known/mcp/server-card.json', async (_request, reply: FastifyReply) => {
    reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return buildMcpServerCard();
  });

  app.get('/mcp', async (_request, reply: FastifyReply) => {
    reply.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    return buildMcpServerCard();
  });

  app.delete('/mcp', async (_request, reply: FastifyReply) => {
    return reply.status(204).send();
  });

  app.post('/mcp', {
    // A JSON-RPC batch is capped at 20 items in the dispatcher; bounding the body
    // and the rate keeps one caller from spending the instance on a single post.
    bodyLimit: 256 * 1024,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-store');

    /*
     * A key is optional for discovery but is the only identity an agent has.
     * With one, the caller is metered per tool and held to the license's daily
     * quota; without one it stays anonymous and only the aggregate traffic
     * counters see it.
     */
    const rawKey = extractApiKey(request.headers);
    const license = rawKey ? await verifyLicenseKey(rawKey) : null;
    if (rawKey && (!license || license.status !== 'active')) {
      return fail(reply, 401, 'INVALID_LICENSE', 'API key is invalid, expired, or revoked');
    }

    // Only tool calls cost quota; initialize/list/read are free.
    const payload = request.body;
    const items = Array.isArray(payload) ? payload.slice(0, 20) : [payload];
    const toolCalls = items.filter(
      (item) => (item as { method?: string } | null)?.method === 'tools/call'
    ).length;

    if (license) {
      const allowed = await consumeMcpQuota(license.id, license.dailyQuota, toolCalls);
      if (!allowed) {
        return fail(
          reply,
          429,
          'QUOTA_EXCEEDED',
          `Daily MCP quota reached for this key (${license.dailyQuota} calls)`
        );
      }
    }

    const response = await handleMcpPayload(
      request.body ?? {},
      license ? { licenseId: license.id } : undefined
    );
    if (response === null) {
      return reply.status(202).send();
    }
    return reply.status(200).send(response);
  });

  /* ==========================================================================
     Journeys
     ========================================================================== */

  /**
   * One error shape for the whole journey surface.
   *
   * The service already distinguishes "not yours" from "that passage is not in
   * the corpus" from "you have too many", and those are genuinely different
   * answers. What they share is a code the client can branch on, which is why
   * this exists rather than a bare catch.
   */
  const journeyFail = (reply: FastifyReply, error: unknown) => {
    if (error instanceof JourneyError) {
      const code =
        error.status === 404 ? 'NOT_FOUND' : error.status === 409 ? 'CONFLICT' : 'INVALID_INPUT';
      return fail(reply, error.status, code, error.message);
    }
    // Anything else is ours, and the global handler already masks its message in
    // production — so rethrowing rather than reporting it as a bad request.
    throw error;
  };

  app.get('/api/journeys', async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    return ok({ journeys: await listJourneys(userId) });
  });

  app.post('/api/journeys', async (request: FastifyRequest<{ Body: { name?: string; description?: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const body = request.body ?? {};
    const name = boundedString(body.name, 120);
    if (!name) {
      return fail(reply, 400, 'INVALID_INPUT', 'name is required');
    }
    try {
      return ok({ journey: await createJourney(userId, { name, description: boundedString(body.description, 2000) || undefined }) });
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  app.get('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    try {
      return ok({ graph: await getJourneyGraph(userId, request.params.id) });
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  app.patch('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string }; Body: { name?: string; description?: string | null } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    try {
      return ok({
        journey: await renameJourney(userId, request.params.id, {
          ...(request.body?.name !== undefined ? { name: boundedString(request.body.name, 120) } : {}),
          ...(request.body?.description !== undefined
            ? { description: request.body.description === null ? null : boundedString(request.body.description, 2000) }
            : {}),
        }),
      });
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  app.delete('/api/journeys/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    try {
      await deleteJourney(userId, request.params.id);
      return ok({ removed: true });
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  app.post('/api/journeys/:id/nodes', async (request: FastifyRequest<{ Params: { id: string }; Body: { passageKey?: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const passageKey = boundedString(request.body?.passageKey, 200);
    if (!passageKey) return fail(reply, 400, 'INVALID_INPUT', 'passageKey is required');
    if (!PassageKeySchema.safeParse(passageKey).success) {
      return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage key');
    }
    try {
      return ok(await addJourneyNode(userId, request.params.id, passageKey));
    } catch (error) {
      // A key that parses but names no passage is the same client bug as the
      // library's 404: a stale link, or a fabricated key.
      if (error instanceof z.ZodError) {
        return fail(reply, 400, 'INVALID_INPUT', 'That does not look like a passage reference.');
      }
      return journeyFail(reply, error);
    }
  });

  app.post(
    '/api/journeys/:id/nodes/batch',
    async (
      request: FastifyRequest<{
        Params: { id: string };
        Body: { passageKeys?: unknown; notes?: Record<string, string | null> };
      }>,
      reply: FastifyReply
    ) => {
      const userId = identityOf(request, reply);
      const passageKeys = request.body?.passageKeys;
      if (!Array.isArray(passageKeys) || passageKeys.length === 0) {
        return fail(reply, 400, 'INVALID_INPUT', 'passageKeys must be a non-empty array');
      }
      const strings = passageKeys.filter((k): k is string => typeof k === 'string');
      if (strings.length > 200) {
        return fail(reply, 400, 'INVALID_INPUT', 'Add at most 200 passages in one batch');
      }
      try {
        return ok(await addJourneyNodesBatch(userId, request.params.id, strings, request.body?.notes));
      } catch (error) {
        return journeyFail(reply, error);
      }
    }
  );

  app.delete('/api/journeys/:id/nodes/:passageKey', async (request: FastifyRequest<{ Params: { id: string; passageKey: string } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    try {
      return ok(await removeJourneyNode(userId, request.params.id, boundedString(safeDecodeParam(request.params.passageKey), 200)));
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  app.put('/api/journeys/:id/nodes/:passageKey/note', async (request: FastifyRequest<{ Params: { id: string; passageKey: string }; Body: { note?: string | null } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    try {
      return ok(await setJourneyNodeNote(userId, request.params.id, boundedString(safeDecodeParam(request.params.passageKey), 200), boundedString(request.body?.note, 2000) || null));
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  /**
   * The order the reader wants, as passage keys.
   *
   * Deliberately not a list of positions. What the client has after the reader
   * dragged something is an order of rows, and translating it server-side is
   * where two nodes end up claiming one slot.
   */
  app.put('/api/journeys/:id/order', async (request: FastifyRequest<{ Params: { id: string }; Body: { keys?: unknown } }>, reply: FastifyReply) => {
    const userId = identityOf(request, reply);
    const keys = request.body?.keys;
    if (!Array.isArray(keys)) {
      return fail(reply, 400, 'INVALID_INPUT', 'keys must be an array of passage keys');
    }
    if (keys.length > 500) {
      return fail(reply, 400, 'INVALID_INPUT', 'Send at most 500 keys in one reorder');
    }
    try {
      return ok(await reorderJourney(userId, request.params.id, keys.filter((k): k is string => typeof k === 'string')));
    } catch (error) {
      return journeyFail(reply, error);
    }
  });

  /*
   * Whether the Sefaria check is working, without a shell.
   *
   * Two failures look identical from outside and need opposite responses: a
   * deploy that never happened, where the corpus stays broken and the fix is to
   * deploy; and a deploy that ran but cannot reach Sefaria, where the corpus
   * stays broken and the fix is to stop asking Sefaria. `everRan` separates
   * them, and `lastReport` says which happened.
   *
   * Nothing secret is in here — corpus counts and timings. It is on the public
   * API, so it reports the shape of the work rather than any of it.
   */
  app.get('/api/maintenance/sefaria', async () => ok(repairStatus()));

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
    const stats = await getCorpusStats();
    const passages = stats.totals.passages;
    const coverage = await coverageCache(passages);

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
    return ok(reading);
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
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest) => {
    const body = parse(RecommendationBodySchema, request.body);
    return ok(await generateRecommendations({ ...body, weights: normalizeWeights(body.weights) }));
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
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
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

  // ---------------------------------------------------------------- admin
  app.post('/api/admin/reindex', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request: FastifyRequest<{ Body?: { type?: string } }>, reply: FastifyReply) => {
    // Always the same gate as every other admin route. The old check only asked
    // whether an x-admin-token header was present, so any value at all passed.
    const denied = requireAdmin(request, reply);
    if (denied) return denied;

    const job = await prisma.indexingJob.create({
      data: { type: request.body?.type ?? 'full_reindex', status: 'running', startedAt: new Date() },
    });

    try {
      await invalidateOramaIndex();
      const { initializeOramaIndex } = await import('../search/engine');
      await initializeOramaIndex();
      await prisma.indexingJob.update({ where: { id: job.id }, data: { status: 'completed', completedAt: new Date(), progress: 100 } });
      return ok({ jobId: job.id, status: 'completed' });
    } catch (error) {
      await prisma.indexingJob.update({ where: { id: job.id }, data: { status: 'failed', error: (error as Error).message } });
      throw error;
    }
  });

  app.get('/api/admin/jobs/:jobId', async (request: FastifyRequest<{ Params: { jobId: string } }>, reply: FastifyReply) => {
    const denied = requireAdmin(request, reply);
    if (denied) return denied;
    const job = await prisma.indexingJob.findUnique({ where: { id: request.params.jobId } });
    if (!job) return fail(reply, 404, 'NOT_FOUND', `No job ${request.params.jobId}`);
    return ok(job);
  });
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

function headerValue(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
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
