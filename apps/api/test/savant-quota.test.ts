import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  decideQuota,
  deviceSubject,
  ipSubject,
  monthKey,
  periodFor,
  PRESSURE_VALVE_BONUS,
  resetAtFor,
  tierForLicense,
} from '../src/services/savant-quota';

describe('Savant allowance', () => {
  it('does not use a published fallback for quota subject hashing', () => {
    const source = readFileSync(join(__dirname, '../src/services/savant-quota.ts'), 'utf8');
    expect(source).not.toContain("'ilm-savant-quota-v1'");
    expect(source).toContain('randomBytes(32).toString(\'base64url\')');
  });

  it('buckets by UTC calendar month', () => {
    expect(monthKey(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01');
    // 23:59 on the last of the month in New York is already the next month in UTC.
    expect(monthKey(new Date('2026-01-31T23:59:00-05:00'))).toBe('2026-02');
  });

  it('gives the Researcher pool a lifetime period that never resets', () => {
    expect(periodFor('researcher')).toBe('lifetime');
    expect(periodFor('scholar')).toBe(monthKey());
    expect(resetAtFor('lifetime')).toBeNull();
  });

  it('resets a monthly allowance at the first instant of the next month', () => {
    expect(resetAtFor('2026-12')).toBe('2027-01-01T00:00:00.000Z');
  });

  it('keeps anonymous and paid tiers on a monthly window, not annual', () => {
    const at = new Date('2026-12-31T23:59:59Z');
    expect(periodFor('anonymous', at)).toBe('2026-12');
    expect(periodFor('scholar', at)).toBe('2026-12');
    expect(periodFor('developer', at)).toBe('2026-12');
    expect(resetAtFor('2026-12')).toBe('2027-01-01T00:00:00.000Z');
  });

  it('counts a donation bonus on top of the tier limit', () => {
    const base = decideQuota({ tier: 'anonymous', period: '2026-12', used: 2, bonus: 0, enforced: true });
    expect(base.limit).toBe(3);
    expect(base.remaining).toBe(1);
    expect(base.exhausted).toBe(false);

    const withBonus = decideQuota({
      tier: 'anonymous',
      period: '2026-12',
      used: 3,
      bonus: PRESSURE_VALVE_BONUS,
      enforced: true,
    });
    expect(withBonus.remaining).toBe(PRESSURE_VALVE_BONUS);
    expect(withBonus.exhausted).toBe(false);
  });

  it('is exhausted only when limit and bonus are both spent', () => {
    const spent = decideQuota({ tier: 'scholar', period: '2026-12', used: 30, bonus: 0, enforced: true });
    expect(spent).toMatchObject({ limit: 30, remaining: 0, exhausted: true });
  });

  it('maps license tiers to the published ladder', () => {
    expect(tierForLicense('scholar')).toBe('scholar');
    expect(tierForLicense('developer')).toBe('developer');
    expect(tierForLicense('institution')).toBe('developer');
    expect(tierForLicense('researcher')).toBe('researcher');
  });

  it('stores subjects as irreversible buckets, never the cookie or IP', () => {
    const cookie = 'long-cookie-value-9f3a7c2e5b1d4f6a8c0e2b4d6f8a0c2e';
    expect(deviceSubject(cookie)).toBe(deviceSubject(cookie));
    expect(deviceSubject(cookie)).not.toContain(cookie);
    expect(deviceSubject(cookie)).not.toBe(cookie);
    expect(ipSubject('203.0.113.9')).not.toContain('203.0.113.9');
    expect(ipSubject('203.0.113.9')).not.toBe(ipSubject('203.0.113.10'));
  });
});
