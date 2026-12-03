import { describe, expect, it } from 'vitest';
import { generateLicenseKey, hashLicenseKey, resolveLicenseStatus } from '../src/services/licenses';

describe('licenses service helpers', () => {
  it('generates prefixed CSPRNG license keys with deterministic SHA-256 hashes', () => {
    const sch = generateLicenseKey('scholar');
    const dev = generateLicenseKey('developer');
    const inst = generateLicenseKey('institution');

    expect(sch.rawKey.startsWith('ilm_sch_')).toBe(true);
    expect(dev.rawKey.startsWith('ilm_dev_')).toBe(true);
    expect(inst.rawKey.startsWith('ilm_inst_')).toBe(true);
    expect(sch.keyHash).toBe(hashLicenseKey(sch.rawKey));
    expect(sch.keyHash).toHaveLength(64);
    expect(sch.keyPrefix).toBe(sch.rawKey.slice(0, 14));
  });

  it('resolves active, revoked, and expired license statuses accurately', () => {
    expect(resolveLicenseStatus({ status: 'active', expiresAt: null })).toBe('active');
    expect(
      resolveLicenseStatus({ status: 'active', expiresAt: new Date(Date.now() + 60_000) })
    ).toBe('active');
    expect(
      resolveLicenseStatus({ status: 'active', expiresAt: new Date(Date.now() - 60_000) })
    ).toBe('expired');
    expect(resolveLicenseStatus({ status: 'revoked', expiresAt: null })).toBe('revoked');
  });
});
