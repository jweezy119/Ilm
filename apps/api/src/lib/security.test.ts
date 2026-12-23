/**
 * The security primitives, pinned.
 *
 * Each of these sits directly on an attack surface, so the behaviour worth
 * testing is the refusal: a malformed escape must not throw, a wildcard origin
 * must not keep credentials, a NaN limit must not reach a query, and an
 * arbitrary header must not be mistaken for an API key.
 */

import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import {
  assertJsonMutationRequest,
  assertTrustedOrigin,
  boundedString,
  clampInt,
  extractApiKey,
  isPersonalizedApiPath,
  isSafeTtsLang,
  parseCorsOrigins,
  rateLimitKey,
  safeDecodeParam,
} from './security';

describe('extractApiKey', () => {
  it('reads an ilm_ key from x-api-key', () => {
    expect(extractApiKey({ 'x-api-key': 'ilm_dev_abc' })).toBe('ilm_dev_abc');
  });

  it('reads a bearer ilm_ key', () => {
    expect(extractApiKey({ authorization: 'Bearer ilm_sch_xyz' })).toBe('ilm_sch_xyz');
  });

  it('ignores a non-ilm_ header', () => {
    expect(extractApiKey({ 'x-api-key': 'not-a-key' })).toBeNull();
    expect(extractApiKey({ authorization: 'Bearer sk-other' })).toBeNull();
  });

  it('ignores a missing header', () => {
    expect(extractApiKey({})).toBeNull();
  });
});

describe('rateLimitKey', () => {
  it('buckets by key, not address, when a key is present', () => {
    const a = rateLimitKey({ headers: { 'x-api-key': 'ilm_dev_a' }, ip: '1.1.1.1' });
    const b = rateLimitKey({ headers: { 'x-api-key': 'ilm_dev_a' }, ip: '2.2.2.2' });
    expect(a).toBe(b);
    expect(a.startsWith('key:')).toBe(true);
    // The raw secret must not be the map key.
    expect(a).not.toContain('ilm_dev_a');
  });

  it('falls back to the address for anonymous callers', () => {
    expect(rateLimitKey({ headers: {}, ip: '1.1.1.1' })).toBe('ip:1.1.1.1');
  });
});

describe('safeDecodeParam', () => {
  it('decodes a normal parameter', () => {
    expect(safeDecodeParam('quran%3A2%3A1%3A255')).toBe('quran:2:1:255');
  });

  it('returns the raw value instead of throwing on a malformed escape', () => {
    expect(safeDecodeParam('100%')).toBe('100%');
    expect(() => decodeURIComponent('100%')).toThrow();
  });

  it('treats a missing parameter as empty', () => {
    expect(safeDecodeParam(undefined)).toBe('');
  });
});

describe('assertTrustedOrigin', () => {
  const original = process.env.ALLOWED_ORIGINS;
  const originalNodeEnv = process.env.NODE_ENV;
  beforeEach(() => {
    process.env.NODE_ENV = 'test';
  });
  afterEach(() => {
    if (original === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = original;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it('allows a missing origin for non-browser clients', () => {
    expect(() => assertTrustedOrigin({ headers: {} })).not.toThrow();
  });

  it('rejects an untrusted origin', () => {
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() => assertTrustedOrigin({ headers: { origin: 'https://evil.example' } })).toThrow();
  });

  it('rejects a sandboxed null origin', () => {
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() => assertTrustedOrigin({ headers: { origin: 'null' } })).toThrow();
  });

  it('allows an explicit configured origin', () => {
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() => assertTrustedOrigin({ headers: { origin: 'https://yadailm.org' } })).not.toThrow();
  });

  it('does not allow localhost in production by default', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOWED_ORIGINS;
    expect(() => assertTrustedOrigin({ headers: { origin: 'http://localhost:3000' } })).toThrow();
  });

  it('does not allow an explicit production origin list to include localhost implicitly', () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() => assertTrustedOrigin({ headers: { origin: 'http://localhost:3000' } })).toThrow();
  });

  it('rejects a cookie-authenticated request with a missing Origin', () => {
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() =>
      assertTrustedOrigin({ headers: { cookie: 'ilm_uid=2bd25f68-db9e-447e-bc07-dcdb105864a1' } })
    ).toThrow();
  });

  it('allows a cookie-less non-browser request with a missing Origin', () => {
    process.env.ALLOWED_ORIGINS = 'https://yadailm.org';
    expect(() => assertTrustedOrigin({ headers: {} })).not.toThrow();
  });
});

describe('assertJsonMutationRequest', () => {
  it('rejects form-encoded journey writes', () => {
    expect(() =>
      assertJsonMutationRequest({
        method: 'POST',
        url: '/api/journeys/j1/stops',
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://yadailm.org' },
      })
    ).toThrow();
  });

  it('accepts JSON from an allowed origin', () => {
    expect(() =>
      assertJsonMutationRequest({
        method: 'POST',
        url: '/api/journeys/j1/stops',
        headers: { 'content-type': 'application/json', origin: 'https://yadailm.org' },
      })
    ).not.toThrow();
  });

  it('rejects text/plain journey writes', () => {
    expect(() =>
      assertJsonMutationRequest({
        method: 'POST',
        url: '/api/journeys/j1/stops',
        headers: { 'content-type': 'text/plain', origin: 'https://yadailm.org' },
      })
    ).toThrow();
  });

  it('rejects null origin on JSON writes', () => {
    expect(() =>
      assertJsonMutationRequest({
        method: 'PATCH',
        url: '/api/journeys/j1',
        headers: { 'content-type': 'application/json', origin: 'null' },
      })
    ).toThrow();
  });
});

describe('isPersonalizedApiPath', () => {
  it.each([
    '/api/journeys',
    '/api/journeys/j1/progress',
    '/api/gamification/me',
    '/api/users/u1/weights',
    '/api/license/me',
    '/api/workspace/export',
    '/api/savant/quota',
    '/api/library',
    '/api/saved',
  ])('marks %s personalized', (path) => {
    expect(isPersonalizedApiPath(path)).toBe(true);
  });

  it.each(['/api/search', '/api/passages/quran%3A1%3A1%3A1', '/api/health'])('does not mark %s personalized', (path) => {
    expect(isPersonalizedApiPath(path)).toBe(false);
  });
});

describe('boundedString', () => {
  it('trims and truncates', () => {
    expect(boundedString('  abcdef  ', 3)).toBe('abc');
  });

  it('turns non-strings into the empty string', () => {
    expect(boundedString(42, 10)).toBe('');
    expect(boundedString(null, 10)).toBe('');
  });
});

describe('parseCorsOrigins', () => {
  it('keeps credentials for an explicit origin list', () => {
    expect(parseCorsOrigins('https://a.example, https://b.example')).toEqual({
      origin: ['https://a.example', 'https://b.example'],
      credentials: true,
    });
  });

  it('drops credentials when a wildcard is requested', () => {
    expect(parseCorsOrigins('*')).toEqual({ origin: '*', credentials: false });
  });

  it('falls back to localhost plus production origins in development', () => {
    expect(parseCorsOrigins(undefined)).toEqual({
      origin: ['http://localhost:3000', 'https://yadailm.org', 'https://www.yadailm.org'],
      credentials: true,
    });
  });

  it('treats an explicit empty allow list as denial, not a localhost fallback', () => {
    const originalEnv = process.env.NODE_ENV;
    const originalAllowed = process.env.ALLOWED_ORIGINS;
    process.env.NODE_ENV = 'production';
    process.env.ALLOWED_ORIGINS = ',';
    try {
      expect(parseCorsOrigins(',')).toEqual({ origin: [], credentials: false });
      expect(() => assertTrustedOrigin({ headers: { origin: 'http://localhost:3000' } })).toThrow();
    } finally {
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
      if (originalAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
      else process.env.ALLOWED_ORIGINS = originalAllowed;
    }
  });

  it('does not fall back to localhost in production when unset', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(parseCorsOrigins(undefined)).toEqual({
        origin: ['https://yadailm.org', 'https://www.yadailm.org'],
        credentials: true,
      });
    } finally {
      if (original === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = original;
    }
  });
});

describe('isSafeTtsLang', () => {
  it('accepts language tags', () => {
    expect(isSafeTtsLang('en')).toBe(true);
    expect(isSafeTtsLang('ar')).toBe(true);
    expect(isSafeTtsLang('en-US')).toBe(true);
  });

  it('rejects anything that could reshape the upstream URL', () => {
    expect(isSafeTtsLang('en&q=evil')).toBe(false);
    expect(isSafeTtsLang('')).toBe(false);
    expect(isSafeTtsLang(undefined)).toBe(false);
  });
});

describe('clampInt', () => {
  it('clamps into range', () => {
    expect(clampInt('5', 1, 10, 3)).toBe(5);
    expect(clampInt('500', 1, 10, 3)).toBe(10);
    expect(clampInt('-1', 1, 10, 3)).toBe(1);
  });

  it('uses the fallback for a non-number instead of propagating NaN', () => {
    expect(clampInt('abc', 1, 10, 3)).toBe(3);
    expect(clampInt(undefined, 1, 10, 3)).toBe(3);
  });
});
