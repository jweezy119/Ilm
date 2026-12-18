import { afterEach, describe, expect, it } from 'vitest';
import { clientIp, isAdminIpAllowed } from './admin-ip';

describe('admin IP allowlist', () => {
  const original = process.env.ADMIN_ALLOWED_IPS;

  afterEach(() => {
    if (original === undefined) delete process.env.ADMIN_ALLOWED_IPS;
    else process.env.ADMIN_ALLOWED_IPS = original;
  });

  it('allows everything when no allowlist is configured', () => {
    delete process.env.ADMIN_ALLOWED_IPS;
    expect(isAdminIpAllowed('203.0.113.10')).toBe(true);
    expect(isAdminIpAllowed('unknown')).toBe(true);
  });

  it('matches exact IPv4 addresses and CIDR ranges', () => {
    process.env.ADMIN_ALLOWED_IPS = '203.0.113.10,198.51.100.0/24';
    expect(isAdminIpAllowed('203.0.113.10')).toBe(true);
    expect(isAdminIpAllowed('198.51.100.7')).toBe(true);
    expect(isAdminIpAllowed('198.51.101.7')).toBe(false);
    expect(isAdminIpAllowed('203.0.113.11')).toBe(false);
  });

  it('supports IPv6 CIDR ranges', () => {
    process.env.ADMIN_ALLOWED_IPS = '2001:db8::/32';
    expect(isAdminIpAllowed('2001:db8:1::2')).toBe(true);
    expect(isAdminIpAllowed('2001:db9::2')).toBe(false);
  });

  it('fails closed on malformed entries', () => {
    process.env.ADMIN_ALLOWED_IPS = 'not-an-ip';
    expect(isAdminIpAllowed('203.0.113.10')).toBe(false);
  });

  it('reads the first forwarded IP', () => {
    expect(
      clientIp(new Headers({ 'x-forwarded-for': '203.0.113.10, 10.0.0.1' }))
    ).toBe('203.0.113.10');
    expect(clientIp(new Headers({ 'x-real-ip': '203.0.113.11' }))).toBe('203.0.113.11');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});