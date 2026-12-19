/**
 * Health, metrics, traffic and the Central Brain's small surface.
 *
 * These are the routes an operator or the platform polls, so they are kept
 * together and kept cheap: nothing here scans the corpus.
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { PassageKeySchema } from './schemas';
import { ok, fail, requireAdmin } from './shared';
import { boundedString } from '../lib/security';
import { getJevJudge, describeJudgeChain, judgeBudget, judgeLatency, layaHealth } from '../services/typesafe-client';
import { getSavantClient } from '../services/savant';
import { isIndexReady, engineName, compactIndexStats } from '../search/engine';
import { isPackStorageEnabled } from '../lib/pack-store';
import { corpusCache, catalogueCache, searchCache } from '../lib/corpus-cache';
import { getObservabilitySnapshot, renderPrometheusMetrics } from '../services/observability';
import { recordTraffic, trafficStats } from '../services/traffic';
import { getBrainStats, recordQuerySignal, recordCoStudyPair } from '../services/brain';
import { getHaReadiness } from '../services/ha-readiness';
import { listThemes } from '../services/search';
import { isWebEvent } from '../lib/product-events';

export async function registerSystemRoutes(app: FastifyInstance): Promise<void> {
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
    ha: getHaReadiness(),
    /*
     * How often the corpus is being answered without the database.
     *
     * In memory, because it is a property of this process and disappears with
     * it, which makes it a liveness-adjacent number in the same way the rest of
     * this route is: it is here because an operator will want it and nowhere
     * else would look, and it costs nothing to read.
     */
    cache: { corpus: corpusCache.stats, catalogue: catalogueCache.stats, search: searchCache.stats },
  });
});
// ---------------------------------------------------------------- readiness
/*
 * Fly's traffic check must be able to distinguish "process is up" from
 * "corpus is searchable". /health stays liveness-only and cheap; /ready is the
 * one the platform probes before routing traffic, and it fails while the compact
 * index is still loading. A 503 here is a real "not ready", not a restart.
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
  return ok({ status: 'ready', search: { ready: true, engine: engineName } });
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

/*
 * Aggregate product events from the web client.
 *
 * A name and a count, in the same daily counter as API and MCP traffic. No
 * identity, no query text, no passage, no timing: the question this answers is
 * "which surface is used", not "who used it". Unknown names are rejected so the
 * public endpoint cannot be used to fill the dashboard with arbitrary rows.
 */
app.post(
  '/api/events',
  { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
  async (request: FastifyRequest<{ Body: { event?: string } }>, reply: FastifyReply) => {
    const event = boundedString(request.body?.event, 64);
    if (!isWebEvent(event)) return fail(reply, 400, 'INVALID_INPUT', 'Unknown event');
    recordTraffic('web', event, 0);
    return ok({ recorded: true });
  }
);
}
