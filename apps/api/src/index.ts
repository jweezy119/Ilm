/**
 * Ilm API — Fastify entry point.
 */

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { loadLocalEnv } from './lib/env';

loadLocalEnv();

import Fastify from 'fastify';
import fastifyCompress from '@fastify/compress';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { registerRoutes } from './routes/api';
import { HttpError } from './lib/errors';
import { initializeOramaIndex } from './search/engine';
import { prisma } from './services/passage';
import { getJevJudge } from './services/typesafe-client';
import { isPackStorageEnabled, loadPackStore } from './lib/pack-store';
import { verifyLicenseKey, recordApiKeyUsage } from './services/licenses';
import { flushTraffic, recordTraffic } from './services/traffic';
import { flushMcpUsage } from './services/mcp-usage';
import { recordHttpObservation, recordRateLimitHit } from './services/observability';
import {
  DEFAULT_BODY_LIMIT_BYTES,
  MAX_PARAM_LENGTH,
  MAX_URL_LENGTH,
  REDACT_PATHS,
  extractApiKey,
  isPersonalizedApiPath,
  parseCorsOrigins,
} from './lib/security';
import { enforceEdgeAccess, rateLimitIp, requestIdentity } from './lib/edge-trust';
import { JevBusyError } from './services/jev-gate';
import { resolveRateLimitMax } from './lib/quotas';
import { enterJevPriority } from './lib/jev-context';

async function main(): Promise<void> {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Secrets arrive in headers; nothing that carries one may be logged.
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      ...(process.env.NODE_ENV !== 'production'
        ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
        : {}),
    },
    ajv: { customOptions: { strict: false, coerceTypes: true } },
    // Bounds for the three inputs an unauthenticated caller controls before any
    // route code runs: the body, the URL and a single path segment.
    bodyLimit: Number(process.env.BODY_LIMIT_BYTES ?? DEFAULT_BODY_LIMIT_BYTES),
    maxParamLength: MAX_PARAM_LENGTH,
    // Never trust X-Forwarded-For globally: the public Fly hostname is reachable
    // directly, so a caller could spoof its address and escape per-IP buckets.
    // Edge-trust is decided per request in lib/edge-trust; the socket address is
    // the fallback and is only replaced for a trusted internal/edge hop.
    trustProxy: false,
  });

  // Reject an absurd URL before the router parses it. Kept as a hook rather than
  // a router setting because it applies to the query string too.
  app.addHook('onRequest', async (request, reply) => {
    if (request.raw.url && request.raw.url.length > MAX_URL_LENGTH) {
      return reply.status(414).send({
        success: false,
        error: { code: 'URI_TOO_LONG', message: 'Request URI is too long' },
      });
    }
  });

  // Origin/trust gate and per-request scheduling priority. This runs before the
  // rate limiter so anonymous direct-public expensive traffic is refused with a
  // clear code rather than being counted as an ordinary request, and so a valid
  // key gets Jev queue priority.
  app.addHook('onRequest', async (request, reply) => {
    await enforceEdgeAccess(request, reply);
    if (reply.sent) return;
    const identity = await requestIdentity(request);
    enterJevPriority(identity.kind === 'key' ? 'key' : 'anon');
  });

  // Aggregate traffic counters. /mcp is skipped here because the MCP dispatcher
  // counts each tool call, which is the useful unit; counting the HTTP route too
  // would double every agent request.
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions?.url ?? 'unmatched';
    if (route !== '/metrics') {
      recordHttpObservation(route, reply.statusCode, reply.elapsedTime);
    }
    if (route === '/mcp' || route === '/metrics') return;
    recordTraffic('api', route, reply.elapsedTime, reply.statusCode >= 400);
  });

  // Compress JSON responses >= 1 KB (brotli + gzip) to cut search, chapter,
  // and journey graph payloads by 70-85% over the wire.
  await app.register(fastifyCompress, {
    global: true,
    threshold: 1024,
    encodings: ['br', 'gzip', 'deflate'],
  });

  // Parses the request cookie and exposes `reply.setCookie`, which the library
  // needs to mint an anonymous id. Registered before the routes so that a
  // reader's first request can be given a cookie by the same response that
  // serves it.
  await app.register(fastifyCookie, {});

  await app.register(fastifyHelmet, {
    // The API serves JSON, text and audio, never an HTML document, so a
    // restrictive policy costs nothing and closes off framing and injection if a
    // proxy ever renders a response as a page.
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    // The API is deliberately consumable cross-origin (developer keys, MCP
    // clients); CORS is what gates access, not an embedder policy that would
    // also block an audio element on a legitimate client.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const cors = parseCorsOrigins(process.env.CORS_ORIGIN);
  await app.register(fastifyCors, {
    origin: cors.origin,
    credentials: cors.credentials,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  });

  await app.register(fastifyRateLimit, {
    // Bucket per API key when one is presented, per trusted client address
    // otherwise. Client-supplied headers are ignored unless the request came
    // through the trusted internal/edge hop (see lib/edge-trust).
    keyGenerator: (request) => {
      const rawKey = extractApiKey(request.headers);
      if (rawKey) {
        const hash = createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
        return `key:${hash}`;
      }
      return `ip:${rateLimitIp(request)}`;
    },
    max: async (request) => {
      const rawKey = extractApiKey(request.headers);
      if (rawKey) {
        const lic = await verifyLicenseKey(rawKey);
        if (lic && lic.status === 'active') {
          recordApiKeyUsage(lic.id);
          return resolveRateLimitMax(request);
        }
      }
      return resolveRateLimitMax(request);
    },
    timeWindow: Number(process.env.RATE_LIMIT_WINDOW ?? 60000),
    // The envelope every other response uses, so a client can branch on it.
    errorResponseBuilder: (request, context) => {
      const route = request.routeOptions?.url ?? 'unmatched';
      const ttlSec = Math.ceil(context.ttl / 1000);
      recordRateLimitHit(route);
      request.log.warn({ event: 'http.rate_limited', route, ttlSec }, 'rate limit exceeded');
      return {
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: `Too many requests. Retry in ${ttlSec}s.`,
          // Machine-readable alongside the prose, inside `details` so the
          // shared ApiError schema still describes the payload. The plugin
          // already sets Retry-After and x-ratelimit-* headers; this is for
          // agents that parse the body rather than the headers.
          details: { retryAfterSeconds: ttlSec },
        },
      };
    },
  });

  // User-specific and personalized responses must never be shared by a CDN.
  // This is root-level so it covers routes registered by plugins, including the
  // gamification, library, Savant quota and workspace export surfaces.
  app.addHook('onSend', async (request, reply, payload) => {
    const path = (request.url.split('?')[0] ?? '') as string;
    if (isPersonalizedApiPath(path)) reply.header('Cache-Control', 'private, no-store');
    return payload;
  });

  // Fastify 5 types the handler's error as `unknown`, so the shape Fastify errors
  // actually have is recovered here once rather than asserted at each use.
  app.setErrorHandler((rawError: unknown, request, reply) => {
    if (rawError instanceof HttpError) {
      return reply.status(rawError.statusCode).send({
        success: false,
        error: { code: rawError.code, message: rawError.message, ...(rawError.details ? { details: rawError.details } : {}) },
      });
    }

    if (rawError instanceof ZodError) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Request failed validation', details: rawError.flatten() },
      });
    }

    const error = rawError as { validation?: unknown; statusCode?: number; code?: string; message?: string };

    if (error.validation) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: error.message, details: error.validation },
      });
    }

    const output = error as {
      statusCode?: number;
      output?: { statusCode?: number; payload?: { error?: { code?: string } } };
      code?: string;
      message?: string;
    };
    // fastify-rate-limit raises a 429 error whose status is not consistently
    // exposed on the error object. Detect the limiter by its stable code/message
    // so it cannot fall through to a 500 and lose Retry-After.
    const body = error as { success?: boolean; error?: { code?: string; details?: unknown }; message?: string };
    const isRateLimited =
      output.code === 'RATE_LIMITED' ||
      output.code === 'FASTIFY_RATE_LIMIT' ||
      output.output?.payload?.error?.code === 'RATE_LIMITED' ||
      body.error?.code === 'RATE_LIMITED' ||
      /too many requests/i.test(output.message ?? '');
    const status = isRateLimited
      ? 429
      : typeof error.statusCode === 'number'
        ? error.statusCode
        : typeof output.output?.statusCode === 'number'
          ? output.output.statusCode
          : 500;
    if (status === 429) {
      reply.header('Retry-After', String(error instanceof JevBusyError ? error.retryAfterSeconds : 60));
    }
    if (status >= 500) request.log.error({ err: error }, 'request failed');

    return reply.status(status).send({
      success: false,
      error: {
        code: status === 429 ? 'RATE_LIMITED' : status >= 500 ? 'INTERNAL_ERROR' : (output.code ?? 'ERROR'),
        message:
          status === 429
            ? 'Too many requests. Retry shortly.'
            : status >= 500 && process.env.NODE_ENV === 'production'
              ? 'Something went wrong'
              : output.message ?? 'Request failed',
      },
    });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      success: false,
      error: { code: 'NOT_FOUND', message: `${request.method} ${request.url} is not a route` },
    })
  );

  await registerRoutes(app);

  const jev = getJevJudge();
  if (!jev.available) {
    app.log.warn(`Jev disabled (${jev.reason}). Recommendations and themes fall back to local scoring.`);
  }

  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '0.0.0.0';

  const packMode = isPackStorageEnabled();
  if (packMode) {
    const store = loadPackStore();
    app.log.info(`ILM_STORAGE=pack active (${store.passageCount} passages loaded in memory — Postgres not required)`);
  }

  // Pending migrations are applied before the server accepts traffic.
  //
  // The host's build command generates the Prisma client but does not migrate, so
  // code that reads a new table deploys cleanly and then fails every request that
  // touches it. Doing it here means a schema change cannot ship ahead of its
  // migration.
  //
  // A failure exits non-zero rather than starting: a half-migrated database
  // cannot serve requests anyway, and failing the boot rolls the deploy back to a
  // commit whose code matches the schema, which does work. Starting anyway would
  // leave the service up and returning 500s.
  if (!packMode && process.env.SKIP_MIGRATE !== '1') {
    app.log.info('applying pending migrations');
    /*
     * Run the Prisma CLI directly when it is installed, and fall back to `npx`
     * only if it is not.
     *
     * `npx` has to resolve the package before Prisma even starts, which is pure
     * cold-start latency on every boot. The CLI is a workspace dependency and
     * the image copies node_modules, so the resolved path is normally present.
     */
    let prismaCommand: [string, string[]] = ['npx', ['prisma', 'migrate', 'deploy']];
    try {
      const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js');
      prismaCommand = [process.execPath, [prismaCli, 'migrate', 'deploy']];
    } catch {
      // Not installed in this environment; npx can still find it.
    }
    try {
      execFileSync(...prismaCommand, {
        cwd: new URL('..', import.meta.url).pathname,
        stdio: 'inherit',
        env: process.env,
        timeout: Number(process.env.MIGRATE_TIMEOUT_MS ?? 120_000),
      });
    } catch (error) {
      app.log.error({ err: error }, 'migrate deploy failed — refusing to start with a schema the code does not match');
      process.exit(1);
    }
  }

  // Build the in-process index after migrations and before accepting traffic.
  // A cold first search waited ~10s while the index compiled; readers would hit
  // that on their first query. Boot is slower, but the first page is not.
  await initializeOramaIndex();
  app.log.info('search index ready');

  // The first judge call loads the local reranking model (~6s here). Warm it
  // before serving so the first user search does not pay that cost. This is a
  // convenience, never a boot gate: if the model is slow or unavailable the API
  // still serves, and the first real search falls back to derived scoring.
  const judgeWarmTimeoutMs = Number(process.env.JUDGE_WARM_TIMEOUT_MS ?? 8_000);
  try {
    const { classifySearchIntent } = await import('./services/typesafe');
    await Promise.race([
      classifySearchIntent('warmup'),
      new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`judge warm-up exceeded ${judgeWarmTimeoutMs}ms`)),
          judgeWarmTimeoutMs,
        );
        timer.unref();
      }),
    ]);
  } catch (error) {
    app.log.warn({ err: error }, 'judge warm-up timed out or failed; derived fallback stays active');
  }

  await app.listen({ port, host });
  app.log.info(`Ilm API listening on http://${host}:${port}`);

  void (async () => {
    if (packMode) return;
    try {
      const { startSefariaMaintenance } = await import('./services/sefaria-repair');
      startSefariaMaintenance();
    } catch (error) {
      app.log.error({ err: error }, 'Sefaria translation check failed to start');
    }
  })();

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    await Promise.all([flushTraffic(), flushMcpUsage()]);
    await app.close();
    if (!packMode) await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  console.error('Failed to start Ilm API:', error);
  process.exit(1);
});
