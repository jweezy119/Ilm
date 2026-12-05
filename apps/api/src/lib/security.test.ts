/**
 * The security primitives, pinned.
 *
 * Each of these sits directly on an attack surface, so the behaviour worth
 * testing is the refusal: a malformed escape must not throw, a wildcard origin
 * must not keep credentials, a NaN limit must not reach a query, and an
 * arbitrary header must not be mistaken for an API key.
 */

import { describe, it, expect } from 'vitest';
import {
  boundedString,
  clampInt,
  extractApiKey,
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

  it('falls back to localhost when unset', () => {
    expect(parseCorsOrigins(undefined)).toEqual({
      origin: ['http://localhost:3000'],
      credentials: true,
    });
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
