import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { routing } from './i18n/routing';

/**
 * Redirects `/compare` to `/en/compare` and negotiates a locale for the rest.
 *
 * Without this the locale lives in a cookie only, so a shared link carries no
 * language and the first request cannot know which catalog to render.
 *
 * The library's anonymous id is deliberately *not* set here. The API mints it on
 * the first `/api/library` call, and that Set-Cookie does survive the rewrite to
 * the API — it was tested, because it looked like it might not. Setting it in
 * middleware as well would mean two mechanisms with different behaviour: cookies
 * set on a middleware response reach the browser only for redirects and not for
 * cached document responses, so a reader would get an id sometimes and not
 * others, with nothing to explain the difference. One mechanism, in the layer
 * that owns the data.
 *
 * The optional Basic gate is for a quick tunnel, which has no DNS or Cloudflare
 * Access in front of it. It guards page requests only; /api and static assets
 * are excluded by the matcher below. Set both variables or neither. Setting only
 * one is a misconfiguration and should lock pages (401) rather than silently
 * leave the site open; the comparison is timing-safe so a wrong user or password
 * does not leak how much of it was correct.
 */
const intlMiddleware = createMiddleware(routing);

function unauthorized(): NextResponse {
  return new NextResponse('Authentication required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Ilm", charset="UTF-8"' },
  });
}

function safeEqual(a: string, b: string): boolean {
  // Edge-runtime safe: no Node crypto in middleware. Compare every byte and
  // accumulate the difference instead of returning on the first mismatch; the
  // length check is the only early exit, which reveals lengths, not contents.
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left[index] ^ right[index];
  }
  return diff === 0;
}

function authorized(request: NextRequest): boolean {
  const user = process.env.ILM_BASIC_USER;
  const password = process.env.ILM_BASIC_PASS;
  if (!user && !password) return true;
  if (!user || !password) return false;

  const header = request.headers.get('authorization');
  if (!header?.startsWith('Basic ')) return false;
  try {
    const [givenUser, ...parts] = atob(header.slice(6)).split(':');
    return safeEqual(givenUser, user) && safeEqual(parts.join(':'), password);
  } catch {
    return false;
  }
}

/**
 * The host that should own every URL, from the same origin the app advertises.
 * Read per call so a test (or a deploy) can change it without a module reload.
 */
function canonicalHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? '').host;
  } catch {
    return '';
  }
}

export default function middleware(request: NextRequest) {
  if (!authorized(request)) return unauthorized();

  /*
   * One origin, one set of URLs.
   *
   * www.yadailm.org serves the same pages as the apex, so without this every
   * page exists twice. The canonical tag hints at the right one; a permanent
   * redirect says it. 308 keeps the method for the rare non-GET.
   */
  // The Host header is authoritative behind the proxy; nextUrl is the fallback
  // for a request constructed without one (tests, some edge runtimes).
  const host = request.headers.get('host') ?? request.nextUrl.host;
  const canonical = canonicalHost();
  if (canonical && host === `www.${canonical}`) {
    const url = request.nextUrl.clone();
    url.protocol = 'https:';
    url.host = canonical;
    url.port = '';
    return NextResponse.redirect(url, 308);
  }

  /*
   * /embed is deliberately outside the locale tree: a teacher pastes one
   * iframe and it should not gain a language segment or the site chrome.
   *
   * It is the one path allowed to be framed. Everything else says DENY, which
   * is why this is set here rather than as a blanket header in next.config.js.
   */
  // /ops is a single English-only page. Keep the public URL /ops and rewrite
  // internally to the localized route so next-intl does not redirect it.
  if (request.nextUrl.pathname === '/ops') {
    const url = request.nextUrl.clone();
    url.pathname = '/en/ops';
    url.search = '';
    return NextResponse.rewrite(url);
  }

  if (request.nextUrl.pathname === '/embed' || request.nextUrl.pathname.startsWith('/embed/')) {
    const response = NextResponse.next();
    response.headers.set('Content-Security-Policy', 'frame-ancestors *');
    return response;
  }

  const response = intlMiddleware(request);
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  // The landing pages are ISR with revalidate=60. Next's default static
  // expireTime is one year and would leak a multi-year stale-while-revalidate
  // window; clamp the document so an edge cannot serve yesterday's passage.
  // The same applies to copy pages whose metadata or body restates corpus
  // counts (/pricing, /developers, /verify), otherwise a future correction
  // could stay on the CDN for a year.
  const locale = request.nextUrl.pathname.match(/^\/(en|ar|he)(?=\/|$)/)?.[1];
  const rest = locale ? request.nextUrl.pathname.slice(locale.length + 1) || '/' : null;
  const isCopyPage = () => {
    if (!rest) return false;
    return (
      rest === '/' ||
      ['/pricing', '/developers', '/verify'].some(
        (path) => rest === path || rest.startsWith(`${path}/`),
      )
    );
  };
  if (isCopyPage()) {
    response.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=60');
  }
  // Ask answers are per-query and must not be shared through caches.
  if (rest === '/ask') response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  // Everything except API routes, the health probe, Next internals, and anything
  // with a file extension. /api and /health are matched exactly: prefixing them
  // would make the browser ask the API for /en/api/health, and a redirected
  // /health is not a health check — Fly and Docker both need a 200 from the
  // rewrite to the API, not a 307 to /en/health.
  //
  // /embed is intentionally still matched: the middleware grants it a framable
  // policy, but the function returns before the locale redirect runs.
  matcher: ['/((?!api|health|mcp|og|opengraph-image|twitter-image|_next|_vercel|.*\\..*).*)'],
};
