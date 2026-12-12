/*
 * A service worker with a narrow, immutable-only cache.
 *
 * Ilm's live search, weighing, citation audit, and Savant deep-read answers
 * are never cached here — a stale answer is a lie about what the texts say.
 * What IS safe to cache locally on the user's device (and makes mobile reading
 * instant) is the immutable primary-source layer:
 *
 *   - hashed static assets under /_next/static/, and icons/manifest;
 *   - GET /api/topics, /api/texts, /api/texts/.../books, /api/texts/.../chapters/...;
 *   - GET /api/passages/by-key/..., /api/figures..., /api/lexicon...;
 *   - one static offline notice per locale, used only when navigation fails.
 */

const STATIC_CACHE = 'ilm-static-v5';
const TOPICS_CACHE = 'ilm-topics-v4';
const CORPUS_CACHE = 'ilm-corpus-v4';
const MAX_CORPUS_ENTRIES = 250;
const OFFLINE_URLS = ['/en/offline', '/ar/offline', '/he/offline'];
const SHELL_ASSETS = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

const offlineFor = (pathname) => {
  const match = pathname.match(/^\/(en|ar|he)(?:\/|$)/);
  return `/${match ? match[1] : 'en'}/offline`;
};

const isImmutableCorpusApi = (pathname) =>
  pathname === '/api/texts' ||
  pathname.startsWith('/api/texts/') ||
  pathname === '/api/figures' ||
  pathname.startsWith('/api/figures/') ||
  pathname === '/api/lexicon';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all([...OFFLINE_URLS, ...SHELL_ASSETS].map((url) => cache.add(url).catch(() => undefined)))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([STATIC_CACHE, TOPICS_CACHE, CORPUS_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    /\.(?:png|svg|woff2?|webmanifest)$/.test(url.pathname);

  if (isStaticAsset) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      })
    );
    return;
  }

  // Immutable scripture passages, chapters, book lists, figures, and lexicon
  // entries: cache-first for instant device-local speed on mobile & repeat reads.
  if (isImmutableCorpusApi(url.pathname)) {
    event.respondWith(
      caches.open(CORPUS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          await cache.put(request, response.clone());
          const keys = await cache.keys();
          if (keys.length > MAX_CORPUS_ENTRIES) {
            await Promise.all(keys.slice(0, keys.length - MAX_CORPUS_ENTRIES).map((k) => cache.delete(k)));
          }
        }
        return response;
      })
    );
    return;
  }

  if (url.pathname === '/api/topics') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(TOPICS_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return (
            cached ||
            new Response(JSON.stringify({ success: false, error: { code: 'OFFLINE', message: 'Offline' } }), {
              status: 503,
              headers: { 'content-type': 'application/json' },
            })
          );
        })
    );
    return;
  }

  if (request.mode === 'navigate') {
    // Network only while online. The cached page is the failure path, shown
    // solely when the network is gone — never in place of a live answer.
    event.respondWith(
      fetch(request).catch(async () => {
        const offlineUrl = offlineFor(url.pathname);
        return (await caches.match(offlineUrl)) || caches.match('/en/offline');
      })
    );
  }
});
