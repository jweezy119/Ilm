import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxyAdmin } from './admin-proxy';
import { ADMIN_SESSION_COOKIE, createAdminSession } from './admin-session';

describe('admin proxy', () => {
  const originalSecret = process.env.ADMIN_SESSION_SECRET;
  const originalToken = process.env.ADMIN_TOKEN;
  const originalInternal = process.env.NEXT_INTERNAL_API_URL;
  const originalAllowedIps = process.env.ADMIN_ALLOWED_IPS;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = originalSecret;
    if (originalToken === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = originalToken;
    if (originalInternal === undefined) delete process.env.NEXT_INTERNAL_API_URL;
    else process.env.NEXT_INTERNAL_API_URL = originalInternal;
    if (originalAllowedIps === undefined) delete process.env.ADMIN_ALLOWED_IPS;
    else process.env.ADMIN_ALLOWED_IPS = originalAllowedIps;
    vi.unstubAllGlobals();
  });

  function requestFor(session?: string) {
    const headers: Record<string, string> = {};
    if (session) headers.cookie = `${ADMIN_SESSION_COOKIE}=${session}`;
    return new NextRequest('http://localhost/api/admin/licenses?limit=10', { headers });
  }

  it('forwards an authenticated request with the server-side admin token', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-api-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';
    const session = createAdminSession();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { licenses: [] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await proxyAdmin(requestFor(session!), ['licenses']);

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('http://ilm-api.internal:4000/api/admin/licenses?limit=10');
    expect(init.method).toBe('GET');
    const headers = init.headers as Headers;
    expect(headers.get('x-admin-token')).toBe('test-api-token');
    expect(headers.get('cookie')).toBeNull();
  });

  it('rejects path traversal before calling the API', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-api-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await proxyAdmin(requestFor(createAdminSession() ?? undefined), ['..', 'licenses']);

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid session without calling the API', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-api-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await proxyAdmin(requestFor('forged.session.value'), ['licenses']);

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('denies a request from a non-allowed IP before authenticating', async () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_TOKEN = 'test-api-token';
    process.env.NEXT_INTERNAL_API_URL = 'http://ilm-api.internal:4000';
    process.env.ADMIN_ALLOWED_IPS = '203.0.113.10';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest('http://localhost/api/admin/licenses', {
      headers: {
        cookie: `${ADMIN_SESSION_COOKIE}=${createAdminSession()}`,
        'x-forwarded-for': '203.0.113.99',
      },
    });

    const response = await proxyAdmin(request, ['licenses']);

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
