import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_SESSION_COOKIE,
  adminTokenMatches,
  createAdminSession,
  verifyAdminSession,
} from './admin-session';

describe('admin session cookie', () => {
  const originalSecret = process.env.ADMIN_SESSION_SECRET;
  const originalToken = process.env.ADMIN_TOKEN;

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = originalSecret;
    if (originalToken === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = originalToken;
    vi.useRealTimers();
  });

  it('round-trips a signed session and rejects tampering', () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session_secret';
    const session = createAdminSession();
    expect(session).not.toBeNull();
    expect(verifyAdminSession(session!)).toBe(true);

    const [nonce, expires, signature] = session!.split('.');
    expect(nonce).toBeTruthy();
    expect(expires).toBeTruthy();
    expect(signature).toBeTruthy();

    const tampered = `${nonce}.${expires}.${(signature === 'A' ? 'B' : 'A')}`;
    expect(verifyAdminSession(tampered)).toBe(false);
    expect(verifyAdminSession(`${nonce}.${expires}`)).toBe(false);
    expect(verifyAdminSession('')).toBe(false);
  });

  it('rejects expired sessions', () => {
    process.env.ADMIN_SESSION_SECRET = 'test-session_secret';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const session = createAdminSession(1000);
    expect(session).not.toBeNull();
    expect(verifyAdminSession(session ?? undefined)).toBe(true);

    vi.setSystemTime(new Date('2026-01-01T00:00:10Z'));
    expect(verifyAdminSession(session ?? undefined)).toBe(false);
  });

  it('does not accept a session without a signing secret', () => {
    delete process.env.ADMIN_SESSION_SECRET;
    delete process.env.ADMIN_TOKEN;
    expect(createAdminSession()).toBeNull();
    expect(verifyAdminSession('anything')).toBe(false);
  });

  it('matches the admin token in constant time without leaking its value', () => {
    process.env.ADMIN_TOKEN = 'correct-horse-battery-staple';
    expect(adminTokenMatches('correct-horse-battery-staple')).toBe(true);
    expect(adminTokenMatches('correct-horse-battery-staple2')).toBe(false);
    expect(adminTokenMatches('')).toBe(false);
  });

  it('login accepts ADMIN_TOKEN even when a separate session secret is set', () => {
    process.env.ADMIN_TOKEN = 'operator-token';
    process.env.ADMIN_SESSION_SECRET = 'separate-session-secret';
    expect(adminTokenMatches('operator-token')).toBe(true);
    expect(adminTokenMatches('separate-session-secret')).toBe(false);
    const session = createAdminSession();
    expect(verifyAdminSession(session ?? undefined)).toBe(true);
  });

  it('uses the dedicated cookie name', () => {
    expect(ADMIN_SESSION_COOKIE).toBe('ilm_admin');
  });
});
