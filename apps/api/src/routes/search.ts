/**
 * Search, cross-examination, weighing and word lookup.
 *
 * The read-heavy public surface: everything a reader reaches by typing
 * something. Handlers stay thin and hand the work to a service.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TextId, TextIdSchema } from '@ilm/shared';
import { TEXT_TRADITION_ID } from '@ilm/shared/constants';
import { SearchBodySchema } from './schemas';
import { ok, fail, parse, headerValue } from './shared';
import { boundedString, clampInt, cleanSearchQuery, cleanUserText, isSafeTtsLang, safeDecodeParam } from '../lib/security';
import { HttpError } from '../lib/errors';
import { apiDailyQuotaPreHandler } from '../lib/quotas';
import { jevGuard } from '../lib/jev-guard';
import { turnstilePreHandler } from '../lib/turnstile';
import { requestIdentity } from '../lib/edge-trust';
import { searchPassages, searchSuggest, logSearch, getIndexStats } from '../services/search';
import { getManifestFingerprint } from '../lib/corpus-fingerprint';
import { normalizeQueryKey } from '../lib/query-normalize';
import { searchMetrics } from '../services/search-metrics';
import { crossExamine } from '../services/cross-examine';
import { highRigorRequested, weighInput } from '../services/weigh';
import { getPassageByKey, resolvePassage, getPassagesByChapter } from '../services/passage';
import { lookupWord } from '../services/lexicon';
import { classifySearchIntent } from '../services/typesafe';
import { getWordConcordance } from '../services/concordance';
import { synthesise } from '../services/tts';
import { LruCache } from '../lib/corpus-cache';
import { recordProductUsage } from '../services/usage-ledger';

/**
 * Autocomplete is cheap but not free: it runs the full retrieval path on every
 * keystroke. A 45-second TTL is enough for typing behaviour and bounds the
 * cost of a client that hammers one prefix. Suggestions are not personalized.
 */
const suggestCache = new LruCache<string[]>({ ttlMs: 45_000, max: 500 });

export async function registerSearchRoutes(app: FastifyInstance): Promise<void> {
app.post('/api/search', {
  // 32 KiB bounds a filter-heavy request before Zod sees it; the route quota is
  // 30/min anonymous and 600/min licensed (see lib/quotas).
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 32 * 1024,
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const body = parse(SearchBodySchema, request.body);
  body.query = cleanSearchQuery(body.query, 500);
  if (!body.query) throw new HttpError(400, 'INVALID_INPUT', 'Query is required');
  if (body.filters) {
    if (body.filters.books) body.filters.books = body.filters.books.map((book) => cleanUserText(book, 100));
    if (body.filters.themes) body.filters.themes = body.filters.themes.map((theme) => cleanUserText(theme, 100));
  }
  const identity = await requestIdentity(request);
  if (identity.kind === 'anon') {
    // Anonymous search is cheap by server-side policy, not by client promise:
    // ignore semantic/expand flags and intent classification, and cap deep
    // pagination. Licensed requests keep the full quality path.
    if (body.offset > 1000) {
      throw new HttpError(400, 'DEEP_PAGINATION', 'Anonymous offset may not exceed 1000; use a licensed key for deeper paging');
    }
    body.semantic = false;
    body.expand = false;
    body.intent = 'unknown';
  } else if (body.offset > 5000) {
    throw new HttpError(400, 'DEEP_PAGINATION', 'Offset may not exceed 5000');
  }
  const result = await searchPassages(body);

  void recordProductUsage({ surface: 'search', category: 'total', key: 'search' });
  void recordProductUsage({
    surface: 'search',
    category: 'literalVsSemantic',
    key: body.semantic ? 'semantic' : body.expand ? 'expanded' : 'literal',
  });
  for (const hit of result.results.slice(0, 50)) {
    void recordProductUsage({ surface: 'search', category: 'text', key: hit.passage.textId });
    void recordProductUsage({
      surface: 'search',
      category: 'tradition',
      key: TEXT_TRADITION_ID[hit.passage.textId] ?? 'unknown',
    });
  }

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

app.get('/api/search/suggest', async (request: FastifyRequest<{ Querystring: { q?: string; limit?: string } }>, reply: FastifyReply) => {
  const startedAt = Date.now();
  const q = cleanSearchQuery(request.query.q, 500);
  // Autocomplete is capped at ten suggestions so a client cannot use it as a
  // paginated passage enumerator; 120/min anonymous and 600/min licensed.
  const limit = clampInt(request.query.limit, 1, 10, 5);
  if (q.length < 2) return ok({ suggestions: [] });

  // Server-memory cache only (this route stays on the Cloudflare bypass list):
  // normalized prefix + manifest fingerprint + limit, short TTL/LRU.
  const sent = (suggestions: string[], cacheHit: boolean) => {
    searchMetrics.recordSuggestRequest(Date.now() - startedAt, cacheHit);
    return reply.header('Cache-Control', 'private, no-store').send({
      success: true,
      data: { suggestions },
    });
  };

  const cacheKey = `${getManifestFingerprint()}:${normalizeQueryKey(q)}:${limit}`;
  const cached = suggestCache.get(cacheKey);
  if (cached) return sent(cached.slice(0, limit), true);

  // Literal fast path: intent forced unknown, semantic/expand off, engine hits
  // only — no Jev calls, no full ranking, no hydration per keystroke.
  const unique = await searchSuggest(q, limit);
  void recordProductUsage({ surface: 'search', category: 'suggest', key: 'suggest' });
  suggestCache.set(cacheKey, unique);
  return sent(unique, false);
});

app.post('/api/search/intent', {
  // Anonymous callers never reach this route (the edge hook returns 403); the
  // daily cap and semaphore apply to licensed callers only.
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 16 * 1024,
}, async (request: FastifyRequest) => {
  const query = cleanSearchQuery((request.body as { query?: string } | undefined)?.query, 500);
  if (query.length < 3) return ok({ intent: 'unknown', confidence: 0, source: 'derived' });
  const intent = await classifySearchIntent(query);
  void recordProductUsage({ surface: 'search', category: 'total', key: 'intent' });
  void recordProductUsage({ surface: 'search', category: 'intent', key: intent.intent });
  return ok(intent);
});

app.post('/api/cross-examine', {
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 16 * 1024,
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const query = cleanSearchQuery((request.body as { query?: string })?.query, 500);
  reply.header('Cache-Control', 'private, no-store');
  if (query.length < 2) return ok({ query, resultsByCorpus: {}, source: 'derived' });
  const result = await crossExamine(query);
  void recordProductUsage({ surface: 'cross_examine', category: 'total', key: 'cross_examine' });
  return ok(result);
});

app.get('/api/cross-examine', {
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const query = cleanSearchQuery((request.query as { q?: string } | undefined)?.q, 500);
  reply.header('Cache-Control', 'private, no-store');
  if (query.length < 2) return ok({ query, resultsByCorpus: {}, source: 'derived' });
  void recordProductUsage({ surface: 'cross_examine', category: 'total', key: 'cross_examine' });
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
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler, jevGuard],
  bodyLimit: 16 * 1024,
}, async (request: FastifyRequest) => {
  const body = request.body as { input?: string; texts?: string[]; limit?: number; highRigor?: boolean } | undefined;
  // Weigh input is a search claim: same length/word/control/surrogate rules as
  // search. It is not allowed to smuggle control bytes or a 201-word wall.
  const input = cleanSearchQuery(body?.input, 1000);
  if (input.length < 2) {
    return ok({
      input,
      inputKind: 'statement',
      overall: 'unknown',
      traditions: [],
      source: 'derived',
      method: 'derived_lexical_overlap',
      provenance: 'derived',
      tookMs: 0,
    });
  }

  const texts = Array.isArray(body?.texts)
    ? body.texts.filter((t): t is TextId => TextIdSchema.safeParse(t).success).slice(0, 20)
    : undefined;
  const limit = Math.min(5, Math.max(1, Number(body?.limit ?? 3) || 3));

  // highRigor is keyed-only. The route still runs the quota, Turnstile and
  // Jev admission guards; the flag only selects escalation inside those limits.
  const identity = await requestIdentity(request);
  const highRigor = highRigorRequested(Boolean(body?.highRigor), identity);

  const weighed = await weighInput({ input, texts, limit, highRigor });
  void recordProductUsage({ surface: 'weigh', category: 'total', key: 'weigh' });
  void recordProductUsage({ surface: 'weigh', category: 'claimStructure', key: weighed.inputKind });
  return ok(weighed);
});
// ---------------------------------------------------------------- tts
/*
 * The default voice is an unofficial free endpoint with no published quota.
 * One reader replaying a chapter is fine; a crawler hammering /api/tts would
 * get that endpoint blocked for everyone. Cap this route independently of the
 * global 600/60s limit — 10 a minute anonymous is still a short clip, and a
 * licensed key gets the higher key bucket.
 */
app.get('/api/tts', {
  preHandler: [apiDailyQuotaPreHandler, turnstilePreHandler],
}, async (request: FastifyRequest, reply: FastifyReply) => {
  const query = request.query as { text?: string; lang?: string } | undefined;
  const text = cleanUserText(query?.text, 500);
  const lang = cleanUserText(query?.lang, 16) || 'en';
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
  const word = cleanUserText(request.query.word, 64);
  if (!word) throw new HttpError(400, 'VALIDATION_ERROR', 'A word is required');
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=86400');
  // Bounded so a long sentence cannot be sent as one lookup.
  if (word.length > 64) throw new HttpError(400, 'VALIDATION_ERROR', 'That is too long to be a single word');
  return ok(await lookupWord(word));
});

app.get(
  '/api/lexicon/concordance',
  async (request: FastifyRequest<{ Querystring: { word?: string; limit?: string } }>, reply: FastifyReply) => {
    const word = cleanUserText(request.query.word, 64);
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
}
