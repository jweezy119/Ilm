import { NextRequest, NextResponse } from 'next/server';
import { clientIp, isAdminIpAllowed } from './admin-ip';
import { ADMIN_SESSION_COOKIE, verifyAdminSession } from './admin-session';

/**
 * Server-side proxy for /api/admin/*.
 *
 * The browser only ever sees the HttpOnly session cookie. This route verifies
 * it and adds the real ADMIN_TOKEN server-side, so the token is not in the
 * bundle, sessionStorage, or a request header the browser can read.
 */
export async function proxyAdmin(request: NextRequest, path: string[]): Promise<Response> {
  if (!isAdminIpAllowed(clientIp(request.headers))) {
    return NextResponse.json(
      { success: false, error: { code: 'ADMIN_IP_NOT_ALLOWED', message: 'Admin access is not allowed from this address' } },
      { status: 403 }
    );
  }

  if (!verifyAdminSession(request.cookies.get(ADMIN_SESSION_COOKIE)?.value)) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Admin authentication required' } },
      { status: 401 }
    );
  }

  if (path.some((segment) => segment === '.' || segment === '..')) {
    return NextResponse.json(
      { success: false, error: { code: 'INVALID_PATH', message: 'Invalid admin path' } },
      { status: 400 }
    );
  }

  const internal = process.env.NEXT_INTERNAL_API_URL?.trim();
  const token = process.env.ADMIN_TOKEN?.trim();
  if (!internal || !token) {
    return NextResponse.json(
      { success: false, error: { code: 'ADMIN_NOT_CONFIGURED', message: 'Admin proxy is not configured' } },
      { status: 503 }
    );
  }

  const target = new URL(`/api/admin/${path.map(encodeURIComponent).join('/')}`, internal);
  target.search = request.nextUrl.search;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower === 'host' ||
      lower === 'connection' ||
      lower === 'cookie' ||
      lower === 'authorization' ||
      lower === 'content-length' ||
      lower === 'transfer-encoding'
    ) {
      return;
    }
    headers.set(key, value);
  });
  headers.set('x-admin-token', token);
  headers.set('accept', request.headers.get('accept') ?? 'application/json');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    headers.set('content-type', 'application/json');
  }

  const body =
    request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: request.method, headers, body, cache: 'no-store' });
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'UPSTREAM_ERROR', message: 'Could not reach the API' } },
      { status: 502 }
    );
  }

  const response = new Response(upstream.body, {
    status: upstream.status,
    headers: upstream.headers,
  });
  response.headers.set('cache-control', 'no-store');
  response.headers.delete('set-cookie');
  response.headers.delete('content-length');
  return response;
}
