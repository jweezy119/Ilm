/**
 * Search, cross-examination, weighing and word lookup.
 *
 * The read-heavy public surface: everything a reader reaches by typing
 * something. Handlers stay thin and hand the work to a service.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { TextId, TextIdSchema } from '@ilm/shared';
import { SearchBodySchema } from './schemas';
import { ok, fail, parse, headerValue } from './shared';
import { boundedString, clampInt, isSafeTtsLang, safeDecodeParam } from '../lib/security';
import { HttpError } from '../lib/errors';
import { searchPassages, logSearch, getIndexStats } from '../services/search';
import { crossExamine } from '../services/cross-examine';
import { weighInput } from '../services/weigh';
import { getPassageByKey, resolvePassage, getPassagesByChapter } from '../services/passage';
import { lookupWord } from '../services/lexicon';
import { classifySearchIntent } from '../services/typesafe';
import { getWordConcordance } from '../services/concordance';
import { synthesise } from '../services/tts';

export async function registerSearchRoutes(app: FastifyInstance): Promise<void> {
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

app.get('/api/search/suggest', async (request: FastifyRequest<{ Querystring: { q?: string; limit?: string } }>, reply: FastifyReply) => {
  const q = boundedString(request.query.q, 500);
  const limit = clampInt(request.query.limit, 1, 20, 5);
  if (q.length < 2) return ok({ suggestions: [] });

  // Autocomplete must be literal: expansion/Judging per keystroke would make
  // the endpoint as expensive as a real search and add latency to typing.
  const result = await searchPassages({ query: q, limit, offset: 0, includeScores: false, semantic: false, expand: false });
  const suggestions = result.results.map((r) => `${r.passage.book} ${r.passage.chapter}:${r.passage.verse}`);
  return reply.header('Cache-Control', 'no-store').send({ success: true, data: { suggestions: [...new Set(suggestions)].slice(0, limit) } });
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
}
