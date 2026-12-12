#!/usr/bin/env node
/**
 * Per-route first-load JS performance budget gate (CI).
 *
 * Inspects Next.js 16 App Router build output under `apps/web/.next/`:
 *   - `build-manifest.json` (`rootMainFiles` = shared framework chunks)
 *   - `server/app/[locale]/**\/page_client-reference-manifest.js` (per-route `entryJSFiles`)
 *
 * Enforces:
 *   - Route-specific JS (excluding shared framework): <= 80 KB gzipped
 *   - Total first-load JS (shared + route):           <= 200 KB gzipped
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';

const NEXT_DIR = resolve(process.cwd(), 'apps/web/.next');
const ROUTE_BUDGET_KB = 80;
const TOTAL_BUDGET_KB = 200;

const gzipCache = new Map();
function gzipBytes(relChunkPath) {
  const normalized = relChunkPath.replace(/^\/?_next\//, '');
  if (gzipCache.has(normalized)) return gzipCache.get(normalized);
  const full = join(NEXT_DIR, normalized);
  let bytes = 0;
  try {
    bytes = gzipSync(readFileSync(full)).length;
  } catch {
    bytes = 0;
  }
  gzipCache.set(normalized, bytes);
  return bytes;
}

function walkManifests(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkManifests(full, out);
    } else if (entry === 'page_client-reference-manifest.js') {
      out.push(full);
    }
  }
  return out;
}

function extractRouteChunks(manifestPath) {
  const raw = readFileSync(manifestPath, 'utf8');
  const sandbox = { globalThis: {} };
  vm.runInNewContext(raw, sandbox, { timeout: 1000 });
  const rscManifest = sandbox.globalThis.__RSC_MANIFEST ?? {};
  const chunks = new Set();
  for (const entry of Object.values(rscManifest)) {
    const entryJs = entry?.entryJSFiles ?? {};
    for (const fileList of Object.values(entryJs)) {
      if (!Array.isArray(fileList)) continue;
      for (const f of fileList) {
        if (typeof f === 'string' && f.endsWith('.js')) {
          chunks.add(f.replace(/^\/?_next\//, ''));
        }
      }
    }
  }
  return chunks;
}

const buildManifest = JSON.parse(readFileSync(join(NEXT_DIR, 'build-manifest.json'), 'utf8'));
const rootChunks = new Set(
  (buildManifest.rootMainFiles ?? [])
    .filter((f) => f.endsWith('.js'))
    .map((f) => f.replace(/^\/?_next\//, ''))
);
const sharedBytes = [...rootChunks].reduce((sum, f) => sum + gzipBytes(f), 0);

const appLocaleDir = join(NEXT_DIR, 'server/app/[locale]');
const manifests = walkManifests(appLocaleDir).sort();

const rows = [];
const failures = [];

for (const manifestPath of manifests) {
  const relDir = relative(appLocaleDir, manifestPath).replace(/\/?page_client-reference-manifest\.js$/, '');
  const route = relDir ? `/[locale]/${relDir}` : '/[locale]';
  const allEntryChunks = extractRouteChunks(manifestPath);
  const routeChunks = [...allEntryChunks].filter((c) => !rootChunks.has(c));

  const routeBytes = routeChunks.reduce((sum, f) => sum + gzipBytes(f), 0);
  const totalBytes = sharedBytes + routeBytes;
  const routeKb = routeBytes / 1024;
  const totalKb = totalBytes / 1024;
  const ok = routeKb <= ROUTE_BUDGET_KB && totalKb <= TOTAL_BUDGET_KB;

  rows.push({ route, routeKb, totalKb, chunkCount: routeChunks.length, ok });
  if (!ok) {
    failures.push(
      `${route}: route=${routeKb.toFixed(1)} KB (max ${ROUTE_BUDGET_KB} KB), total=${totalKb.toFixed(1)} KB (max ${TOTAL_BUDGET_KB} KB)`
    );
  }
}

console.log(
  `\nIlm Per-Route JS Budget Check (shared framework: ${(sharedBytes / 1024).toFixed(1)} KB gz | limits: <=${ROUTE_BUDGET_KB} KB route, <=${TOTAL_BUDGET_KB} KB total)\n`
);
for (const r of rows) {
  const badge = r.ok ? 'PASS' : 'FAIL';
  console.log(
    `  [${badge}] ${r.route.padEnd(36)} route: ${r.routeKb.toFixed(1).padStart(5)} KB   total: ${r.totalKb.toFixed(1).padStart(5)} KB`
  );
}

if (failures.length > 0) {
  console.error('\nPerformance budget exceeded:\n  - ' + failures.join('\n  - '));
  process.exit(1);
}

console.log(`\nAll ${rows.length} routes within performance budget.\n`);
