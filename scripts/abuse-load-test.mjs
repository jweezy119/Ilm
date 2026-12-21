#!/usr/bin/env node
/**
 * Abuse/load smoke test for the Ilm API.
 *
 * This is deliberately a cheap-route load test: it does not call Jev/TypeSafe,
 * so it cannot accidentally spend model budget. It exercises rate limits, edge
 * rejection, latency, and mixed client behavior. Expensive Jev routes need a
 * separate harness with a stubbed provider; see docs/ABUSE_COST.md.
 *
 * Usage:
 *   node scripts/abuse-load-test.mjs --base-url http://127.0.0.1:4010 \
 *     --requests 120 --concurrency 20 --host ilm-api.internal
 *
 * Options:
 *   --host <hostname>   Send this Host header (used to simulate the trusted
 *                       internal proxy hop). Omit for the public hostname.
 *   --json              Print a JSON object instead of the human summary.
 */
import { performance } from 'node:perf_hooks';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
}
const flag = (name) => args.includes(`--${name}`);

const baseUrl = (arg('base-url', 'http://127.0.0.1:4010')).replace(/\/$/, '');
const total = Number(arg('requests', '120'));
const concurrency = Math.max(1, Number(arg('concurrency', '20')));
const host = arg('host', '');
const asJson = flag('json');

if (!Number.isFinite(total) || total < 1) {
  console.error('--requests must be a positive number');
  process.exit(2);
}

const routes = [
  // Cheap, unauthenticated public reads. No Jev, no TTS upstream.
  { route: '/api/search/suggest', weight: 55, make: () => `/api/search/suggest?q=mercy&limit=5` },
  { route: '/api/lexicon', weight: 25, make: () => `/api/lexicon?word=mercy` },
  { route: '/api/passages/context', weight: 20, make: () => `/api/passages/context/nt:John:3:16?window=2` },
];

function pickRoute() {
  const roll = Math.random();
  let cumulative = 0;
  for (const entry of routes) {
    cumulative += entry.weight;
    if (roll <= cumulative) return entry;
  }
  return routes[routes.length - 1];
}

const statuses = new Map();
const samples = [];
const started = performance.now();

let next = 0;
async function worker() {
  while (true) {
    const index = next++;
    if (index >= total) return;
    const entry = pickRoute();
    const url = `${baseUrl}${entry.make()}`;
    const headers = { accept: 'application/json' };
    if (host) headers.host = host;

    const began = performance.now();
    try {
      const response = await fetch(url, { headers });
      const ms = performance.now() - began;
      samples.push(ms);
      statuses.set(response.status, (statuses.get(response.status) ?? 0) + 1);
      // Drain the body so sockets are reused and the measurement is about the
      // server, not queueing response bytes.
      await response.text();
    } catch (error) {
      samples.push(performance.now() - began);
      statuses.set(0, (statuses.get(0) ?? 0) + 1);
      if (index < 5) console.error(String(error));
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));

const elapsed = performance.now() - started;
const sorted = samples.sort((a, b) => a - b);
const percentile = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
const result = {
  baseUrl,
  host: host || null,
  requests: total,
  concurrency,
  elapsedSeconds: Number((elapsed / 1000).toFixed(2)),
  rps: Number((total / (elapsed / 1000)).toFixed(2)),
  statuses: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
  latencyMs: {
    p50: Number(percentile(0.5).toFixed(1)),
    p95: Number(percentile(0.95).toFixed(1)),
    max: Number(sorted[sorted.length - 1]?.toFixed(1) ?? 0),
  },
};

if (asJson) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`abuse load: ${total} requests / ${concurrency} concurrency in ${result.elapsedSeconds}s (${result.rps} req/s)`);
  console.log(`statuses: ${Object.entries(result.statuses).map(([s, n]) => `${s}:${n}`).join(' ')}`);
  console.log(`latency p50=${result.latencyMs.p50}ms p95=${result.latencyMs.p95}ms max=${result.latencyMs.max}ms`);
}