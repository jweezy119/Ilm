/* eslint-disable @typescript-eslint/no-require-imports */
const createNextIntlPlugin = require('next-intl/plugin');

/** @type {import('next').NextConfig} */

// The browser calls /api/* on its own origin and Next proxies to Fastify. One
// origin in development means no CORS preflight and no internal host in the
// client bundle.
//
// NEXT_INTERNAL_API_URL is read here, at build time. It is deliberately not
// NEXT_PUBLIC_*, which would put the internal host in the browser bundle — but
// that also makes forgetting it silent: the pages render and every search returns
// nothing, because the proxy is still aimed at localhost.
//
// `next build` sets NODE_ENV=production itself, so NODE_ENV cannot distinguish a
// deploy from a local production build. ILM_DEPLOY is set by the deploy config
// (Fly's build args, the Docker compose files) and CI marks CI builds, so those
// are what the hard failure keys off; elsewhere it warns.
const configured = (process.env.NEXT_INTERNAL_API_URL || '').trim();
const isDeploy = process.env.ILM_DEPLOY === 'true' || process.env.CI === 'true';

const MISSING =
  'NEXT_INTERNAL_API_URL is not set. It must point at the Ilm API, e.g. ' +
  'http://ilm-api.internal:4000 on Fly.io. Without it every /api/* request is ' +
  'proxied to http://localhost:4000, so the app renders but returns no results.';

if (isDeploy && !configured) {
  throw new Error(MISSING);
}

if (isDeploy && configured.includes('localhost')) {
  throw new Error(
    `NEXT_INTERNAL_API_URL is "${configured}", which points at localhost. ` +
      'The browser would reach its own machine rather than the API.'
  );
}

if (!configured) {
  console.warn(`[ilm] ${MISSING}`);
}

// The privacy policy promises a way to request deletion of a search log. A
// mailto to hello@example.com is not a mechanism — it is a promise nobody
// keeps — so a deployed build has to name a real address. Local development
// still builds without one and says plainly that contact is not configured.
const CONTACT = (process.env.NEXT_PUBLIC_CONTACT_EMAIL || '').trim();
if (isDeploy && (!CONTACT || CONTACT === 'hello@example.com')) {
  throw new Error(
    'NEXT_PUBLIC_CONTACT_EMAIL must be a real address. The privacy policy and ' +
      'contact page offer a way to request deletion of a search log; a ' +
      'placeholder address would make that promise false.'
  );
}

const API_ORIGIN = configured || 'http://localhost:4000';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig = {
  reactStrictMode: true,
  // Keep the HTML freshness window at the passage's UTC refresh interval. The
  // default expireTime is one year; combined with revalidate=60 it would emit a
  // multi-year stale-while-revalidate window and let an edge serve yesterday's
  // passage past midnight.
  expireTime: 60,
  poweredByHeader: false,
  transpilePackages: ['@ilm/shared'],
  // Next blocks dev-only assets (including the HMR websocket at /_next/hmr)
  // from any host other than localhost. A Cloudflare quick tunnel serves the
  // dev server from a random *.trycloudflare.com hostname, so without this the
  // page loads but HMR retries forever in the browser console. The wildcard
  // covers the random name on every tunnel restart; see
  // node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/allowedDevOrigins.md
  allowedDevOrigins: ['*.trycloudflare.com'],
  // Baseline browser hardening. A strict script CSP is deliberately left out:
  // Next injects inline bootstrap scripts, and a policy that has not been tested
  // against the real pages would either break them or be so loose it means
  // nothing. These headers are safe for every page.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Framing is decided per path in middleware.ts: DENY everywhere
          // except /embed, which exists to be iframed.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        ],
      },
      {
        // The landing route is ISR with revalidate=60. Next's default expireTime
        // would otherwise emit a one-year stale-while-revalidate window, which
        // can serve yesterday's passage past the UTC day boundary. Clamp the
        // edge/browser freshness to the same minute.
        source: '/en',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=60, stale-while-revalidate=60' },
        ],
      },
      {
        source: '/ar',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=60, stale-while-revalidate=60' },
        ],
      },
      {
        source: '/he',
        headers: [
          { key: 'Cache-Control', value: 'public, s-maxage=60, stale-while-revalidate=60' },
        ],
      },
      {
        // /ops and its internal /en/ops target are private, noindex, and must
        // never be cached by a browser or an intermediate cache.
        source: '/ops',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/en/ops',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        // Unsupported locale variants must not be cached as permanent 404s.
        source: '/ar/ops',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/he/ops',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      { source: '/api/search', destination: `${API_ORIGIN}/api/search` },
      { source: '/api/search/:path*', destination: `${API_ORIGIN}/api/search/:path*` },
      { source: '/api/texts/:path*', destination: `${API_ORIGIN}/api/texts/:path*` },
      { source: '/api/passages/:path*', destination: `${API_ORIGIN}/api/passages/:path*` },
      { source: '/api/themes/:path*', destination: `${API_ORIGIN}/api/themes/:path*` },
      { source: '/api/journeys/:path*', destination: `${API_ORIGIN}/api/journeys/:path*` },
      { source: '/api/gamification/:path*', destination: `${API_ORIGIN}/api/gamification/:path*` },
      // The curated topic list behind the quick links. A new API route has to be
      // added here as well, or the browser gets a 404 from Next while the API is
      // serving it perfectly well one origin over.
      //
      // This one is listed on its own because it is a bare path. Sub-paths of a
      // listed prefix do not need their own entry — /api/passages/:path* already
      // carries both /api/passages/:id/citations and /api/passages/resolve, and
      // rewrites are matched in order, so a specific rule placed after it would be
      // dead configuration.
      { source: '/api/topics', destination: `${API_ORIGIN}/api/topics` },
      // Concept cross-examination. The sidebar calls this path directly, so a
      // missing rewrite here makes its only action a 404 from Next rather than an
      // answer from the API.
      { source: '/api/cross-examine', destination: `${API_ORIGIN}/api/cross-examine` },
      // Weighing and the traffic dashboard. Both are client-fetched, so a
      // missing rewrite here is a 404 from Next even when the API is healthy.
      { source: '/api/weigh', destination: `${API_ORIGIN}/api/weigh` },
      { source: '/api/audit', destination: `${API_ORIGIN}/api/audit` },
      { source: '/api/savant/:path*', destination: `${API_ORIGIN}/api/savant/:path*` },
      { source: '/api/corpus/:path*', destination: `${API_ORIGIN}/api/corpus/:path*` },
      { source: '/api/traffic/:path*', destination: `${API_ORIGIN}/api/traffic/:path*` },
      // Figures. Added with the figure feature and missing from the first attempt, so
      // the page fetched a 404 from Next rather than from the API. The test in
      // src/lib/proxy-routes.test.ts now fails if a new route family is not listed.
      { source: '/api/figures', destination: `${API_ORIGIN}/api/figures` },
      { source: '/api/figures/:path*', destination: `${API_ORIGIN}/api/figures/:path*` },
      // The library. Listed explicitly because it is a bare path with a DELETE
      // child: without this the browser gets a Next HTML error page from
      // /api/library and the save button does nothing at all, which is exactly
      // what happened the first time this was wired.
      { source: '/api/library', destination: `${API_ORIGIN}/api/library` },
      { source: '/api/library/:path*', destination: `${API_ORIGIN}/api/library/:path*` },
      { source: '/api/license/:path*', destination: `${API_ORIGIN}/api/license/:path*` },
      // Admin routes are handled by web route handlers (/api/admin/...), which
      // verify the HttpOnly session cookie and add ADMIN_TOKEN server-side.
      // Do not rewrite them to the API: that would bypass the browser session.
      { source: '/api/workspace/:path*', destination: `${API_ORIGIN}/api/workspace/:path*` },
      { source: '/api/brain/:path*', destination: `${API_ORIGIN}/api/brain/:path*` },
      { source: '/api/signals/:path*', destination: `${API_ORIGIN}/api/signals/:path*` },
      // Aggregate product events. A missing rewrite makes every track() call a
      // 404 from Next rather than a count in the dashboard.
      { source: '/api/events', destination: `${API_ORIGIN}/api/events` },
      { source: '/api/recommendations/:path*', destination: `${API_ORIGIN}/api/recommendations/:path*` },
      { source: '/api/compare/:path*', destination: `${API_ORIGIN}/api/compare/:path*` },
      { source: '/api/lexicon', destination: `${API_ORIGIN}/api/lexicon` },
      { source: '/api/lexicon/:path*', destination: `${API_ORIGIN}/api/lexicon/:path*` },
      { source: '/api/tts', destination: `${API_ORIGIN}/api/tts` },
      { source: '/api/users/:path*', destination: `${API_ORIGIN}/api/users/:path*` },
      { source: '/mcp', destination: `${API_ORIGIN}/mcp` },
      { source: '/.well-known/mcp.json', destination: `${API_ORIGIN}/.well-known/mcp.json` },
      { source: '/.well-known/mcp/server-card.json', destination: `${API_ORIGIN}/.well-known/mcp/server-card.json` },
      { source: '/llms.txt', destination: `${API_ORIGIN}/llms.txt` },
      { source: '/llms-full.txt', destination: `${API_ORIGIN}/llms-full.txt` },
      { source: '/openapi.json', destination: `${API_ORIGIN}/openapi.json` },
      { source: '/health', destination: `${API_ORIGIN}/health` },
    ];
  },
};

// next-intl wraps the config last so its alias for the request config and its
// babel/swc plugins are applied to the user's own configuration.
module.exports = withNextIntl(nextConfig);
