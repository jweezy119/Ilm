import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';
import { ADMIN_SESSION_COOKIE } from '../../../../lib/admin-session';

describe('admin login route', () => {
  const originalToken = process.env.ADMIN_TOKEN;
  const originalSecret = process.env.ADMIN_SESSION_SECRET;
  const originalAllowedIps = process.env.ADMIN_ALLOWED_IPS;

  afterEach(() => {
    if (originalToken === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = originalToken;
    if (originalSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = originalSecret;
    if (originalAllowedIps === undefined) delete process.env.ADMIN_ALLOWED_IPS;
    else process.env.ADMIN_ALLOWED_IPS = originalAllowedIps;
    vi.useRealTimers();
  });

  function request(token: string, ip = '203.0.113.1') {
    return new NextRequest('http://localhost/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ token }),
    });
  }

  it('sets an HttpOnly session cookie for a valid token', async () => {
    process.env.ADMIN_TOKEN = 'test-admin-token';
    delete process.env.ADMIN_SESSION_SECRET;
    const response = await POST(request('test-admin-token'));
    expect(response.status).toBe(200);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${ADMIN_SESSION_COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toMatch(/SameSite=strict/i);
  });

  it('rejects a bad token without setting a cookie', async () => {
    process.env.ADMIN_TOKEN = 'test-admin-token';
    delete process.env.ADMIN_SESSION_SECRET;
    const response = await POST(request('wrong', '203.0.113.2'));
    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rate-limits repeated attempts from one address', async () => {
    process.env.ADMIN_TOKEN = 'test-admin-token';
    delete process.env.ADMIN_SESSION_SECRET;
    const responses = [];
    for (let index = 0; index < 12; index += 1) {
      responses.push(await POST(request('wrong', '203.0.113.3')));
    }
    expect(responses.every((response) => response.status === 401 || response.status === 429)).toBe(true);
    expect(responses.at(-1)?.status).toBe(429);
  });

  it('rejects logins from addresses outside the allowlist before checking the token', async () => {
    process.env.ADMIN_TOKEN = 'test-admin-token';
    process.env.ADMIN_ALLOWED_IPS = '203.0.113.10';
    const response = await POST(request('wrong', '203.0.113.99'));
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
