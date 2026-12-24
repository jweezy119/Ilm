/**
 * Standalone Laya System-1 HTTP Sidecar (`npm run laya:serve -w @ilm/api`)
 *
 * Run this on any machine with >= 4 GB RAM (your local box behind a free
 * Cloudflare Tunnel, or a free 16 GB RAM CPU Hugging Face Space) and point
 * your 1 GB Fly.io `ilm-api` at it via:
 *
 *   JUDGE_MODE=laya-only
 *   LAYA_URL=https://<your-sidecar-url>
 *   LAYA_TOKEN=<shared-secret>
 *   LOCAL_JUDGE_ENABLED=1
 *
 * Features:
 *   - Constant-time Bearer token auth (`LAYA_TOKEN`)
 *   - Bounded concurrency queue (`LAYA_MAX_CONCURRENT`, default 2)
 *   - 256 KB body size limit to prevent abuse / OOM
 *   - GET /health and POST /v1/systemone matching `LayaJudge` and the
 */

import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { Laya } from '@receptron/laya';

const PORT = Number(process.env.LAYA_PORT ?? process.env.PORT ?? 4100);
const HOST = process.env.LAYA_HOST ?? '0.0.0.0';
const TOKEN = process.env.LAYA_TOKEN?.trim() || '';
const MAX_CONCURRENT = Math.max(1, Number(process.env.LAYA_MAX_CONCURRENT ?? 2));
const MAX_BODY_BYTES = 256 * 1024;

let modelPromise: Promise<Laya> | null = null;
let loadedModelDir: string | null = null;
let activeRequests = 0;
let totalServed = 0;

function getLaya(): Promise<Laya> {
  if (!modelPromise) {
    const modelDir = process.env.LAYA_MODEL_DIR?.trim() || undefined;
    const repo = process.env.LAYA_MODEL?.trim() || undefined;
    const cacheDir = process.env.LOCAL_MODEL_CACHE_DIR?.trim() || undefined;
    modelPromise = Laya.load({
      ...(modelDir ? { modelDir } : {}),
      ...(repo ? { repo } : {}),
      ...(cacheDir ? { cacheDir } : {}),
    })
      .then((instance) => {
        loadedModelDir = instance.modelDir;
        console.log(`[laya-server] loaded ONNX bundle from ${instance.modelDir}`);
        return instance;
      })
      .catch((err) => {
        modelPromise = null;
        throw err;
      });
  }
  return modelPromise;
}

function isAuthorized(req: http.IncomingMessage): boolean {
  if (!TOKEN) return true;
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) return false;
  const provided = Buffer.from(header.slice(7));
  const expected = Buffer.from(TOKEN);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(json);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, {
      status: 'ok',
      ready: Boolean(loadedModelDir),
      modelDir: loadedModelDir,
      activeRequests,
      maxConcurrent: MAX_CONCURRENT,
      totalServed,
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/v1/systemone') {
    if (!isAuthorized(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    if (activeRequests >= MAX_CONCURRENT) {
      sendJson(res, 503, { error: 'Laya worker busy' });
      return;
    }

    activeRequests += 1;
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw) as { state?: unknown; questions?: Record<string, unknown> };
      if (!body || typeof body.questions !== 'object' || !body.questions) {
        sendJson(res, 400, { error: 'Missing questions object' });
        return;
      }

      const laya = await getLaya();
      const result = await laya.systemOne(body.state ?? {}, body.questions as never);
      totalServed += 1;
      sendJson(res, 200, result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Request body exceeds 256 KB limit' });
      } else {
        console.error('[laya-server] error:', msg);
        sendJson(res, 500, { error: msg });
      }
    } finally {
      activeRequests -= 1;
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[laya-server] listening on http://${HOST}:${PORT} (auth=${TOKEN ? 'enabled' : 'open'}, maxConcurrent=${MAX_CONCURRENT})`);
  if (process.env.LAYA_PRELOAD !== '0') {
    void getLaya().catch((err) => console.error('[laya-server] preload failed:', err));
  }
});
