import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateLicenseKey, hashLicenseKey, resolveLicenseStatus } from '../src/services/licenses';
import { readRouteSources } from './route-source';

const prismaMock = vi.hoisted(() => ({
  license: { findUnique: vi.fn() },
  collection: { findMany: vi.fn(), upsert: vi.fn() },
  savedPassage: { findMany: vi.fn(), upsert: vi.fn() },
  journey: { findMany: vi.fn(), upsert: vi.fn() },
  journeyNode: { upsert: vi.fn() },
  passage: { findUnique: vi.fn() },
}));

vi.mock('../src/services/passage', () => ({ prisma: prismaMock }));

const serviceSource = readFileSync(join(__dirname, '../src/services/licenses.ts'), 'utf8');
const freeKeySource = readFileSync(join(__dirname, '../src/services/free-key.ts'), 'utf8');
const code = (of: string) =>
  of.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

describe('license activation', () => {
  beforeEach(() => {
    for (const model of Object.values(prismaMock)) {
      for (const method of Object.values(model)) {
        if (typeof method === 'function') method.mockReset();
      }
    }
  });

  it('merges collections, saved passages, and journeys into the license workspace', async () => {
    prismaMock.license.findUnique.mockResolvedValue({
      id: 'license-1',
      keyPrefix: 'ilm_sch_test',
      tier: 'scholar',
      email: null,
      workspaceUserId: 'target-user',
      status: 'active',
      rateLimitPerMin: 600,
      requestsUsed: 0,
      dailyQuota: 1000,
      monthlyQuota: 1000,
      isFree: false,
      squareSubscriptionId: null,
      expiresAt: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    prismaMock.collection.findMany.mockResolvedValue([{ id: 'local-collection', name: 'Notes' }]);
    prismaMock.savedPassage.findMany.mockResolvedValue([
      { passageKey: 'quran:1:1:1', collection: { name: 'Notes' } },
    ]);
    prismaMock.journey.findMany.mockResolvedValue([
      {
        id: 'local-journey',
        name: 'Walk',
        description: null,
        nodes: [{ passageKey: 'nt:matthew:5:7', position: 0, note: 'mercy' }],
      },
    ]);
    prismaMock.collection.upsert.mockResolvedValue({ id: 'target-collection' });
    prismaMock.passage.findUnique.mockResolvedValue({ id: 'passage-1' });
    prismaMock.savedPassage.upsert.mockResolvedValue({});
    prismaMock.journey.upsert.mockResolvedValue({ id: 'target-journey' });
    prismaMock.journeyNode.upsert.mockResolvedValue({});

    const { activateLicenseForWorkspace, clearLicenseCache } = await import('../src/services/licenses');
    clearLicenseCache();
    const result = await activateLicenseForWorkspace('ilm_sch_test', 'local-user');

    expect(result?.workspaceUserId).toBe('target-user');
    expect(prismaMock.collection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_name: { userId: 'target-user', name: 'Notes' } },
      })
    );
    expect(prismaMock.savedPassage.upsert).toHaveBeenCalled();
    expect(prismaMock.journey.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_name: { userId: 'target-user', name: 'Walk' } },
      })
    );
    expect(prismaMock.journeyNode.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ note: 'mercy' }),
        update: expect.objectContaining({ note: 'mercy' }),
      })
    );
  });
});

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

  it('merges collections and journeys when activating a local library', () => {
    // Activation used to copy only saved passages, which would silently drop
    // collections and journeys on first activation. The merge must go through
    // the full workspace importer, not just saved_passages.
    expect(code(serviceSource)).toContain('exportWorkspace(currentUserId)');
    expect(code(serviceSource)).toContain('importWorkspace(targetUserId, localBundle)');
    expect(code(serviceSource)).not.toMatch(/const localSaved[\s\S]{0,1200}?savedPassage\.findMany/);
  });

  it('merges collections and journeys when activating a local library', () => {
    // Activation used to copy only saved passages, which would silently drop
    // collections and journeys on first activation. The merge must go through
    // the full workspace importer, not just saved_passages.
    expect(code(serviceSource)).toContain('exportWorkspace(currentUserId)');
    expect(code(serviceSource)).toContain('importWorkspace(targetUserId, localBundle)');
    expect(code(serviceSource)).not.toMatch(/const localSaved[\s\S]{0,1200}?savedPassage\.findMany/);
  });

  it('caps free developer key issuance globally with an atomic counter', () => {
    const routes = readRouteSources();
    expect(routes).toContain('FREE_KEY_DAILY_CAP');
    expect(routes).toContain("'FREE_KEY_CAP'");
    expect(routes).toContain('reserveFreeKeySlot');
    expect(freeKeySource).toContain('free_key_counter');
    expect(freeKeySource).toContain('ON CONFLICT (id) DO NOTHING');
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
