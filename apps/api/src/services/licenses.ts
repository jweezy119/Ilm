/**
 * License Keys, Cross-Device Scholar Sync, Workspace Export/Import & API Metering.
 *
 * Designed for $0/month external auth overhead:
 *   - Raw license keys (`ilm_sch_...`, `ilm_dev_...`, `ilm_inst_...`) are minted
 *     from CSPRNG bytes and returned ONCE; only their SHA-256 hex digest is stored.
 *   - Verification hits a 60s in-process LRU cache (<1 ms) before touching Postgres.
 *   - Activating a Scholar key binds the reader's `ilm_uid` cookie to the license's
 *     canonical `workspaceUserId` (migrating any unsaved local bookmarks on first
 *     activation), giving instant cross-device sync without passwords or email servers.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { LicenseInfo, LicenseStatus, LicenseTier, WorkspaceBundle } from '@ilm/shared';
import { prisma } from './passage';
import type { Prisma } from '@prisma/client';
import { LruCache } from '../lib/corpus-cache';
import { getLicenseUsage } from './mcp-usage';
import { savantLimitForLicense } from './savant-quota';

const PREFIX_BY_TIER: Record<LicenseTier, string> = {
  scholar: 'ilm_sch_',
  developer: 'ilm_dev_',
  institution: 'ilm_inst_',
  researcher: 'ilm_res_',
};

const DEFAULT_RATE_LIMIT: Record<LicenseTier, number> = {
  scholar: 600,
  developer: 1200,
  institution: 2400,
  researcher: 1200,
};

/**
 * The export/import contract. Export truncates to these limits, so import must
 * accept the full export rather than a smaller slice. Reporting overflow keeps a
 * hand-written or future bundle from failing silently when it exceeds the
 * backup's supported shape.
 */
export const WORKSPACE_EXPORT_LIMITS = {
  collections: 200,
  savedPassages: 5_000,
  journeys: 200,
  journeyNodes: 1_000,
} as const;

export interface WorkspaceImportTruncation {
  collections: number;
  savedPassages: number;
  journeyNodes: number;
}

export interface WorkspaceImportResult {
  collectionsImported: number;
  passagesImported: number;
  journeysImported: number;
  truncated: WorkspaceImportTruncation;
}

const licenseCache = new LruCache<LicenseInfo | null>({ ttlMs: 60_000, max: 500 });

export function clearLicenseCache(): void {
  licenseCache.clear();
}

export function hashLicenseKey(rawKey: string): string {
  return createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function generateLicenseKey(tier: LicenseTier): { rawKey: string; keyHash: string; keyPrefix: string } {
  const prefix = PREFIX_BY_TIER[tier];
  const token = randomBytes(20).toString('base64url');
  const rawKey = `${prefix}${token}`;
  return {
    rawKey,
    keyHash: hashLicenseKey(rawKey),
    keyPrefix: rawKey.slice(0, 14),
  };
}

export function resolveLicenseStatus(row: { status: string; expiresAt: Date | null }): LicenseStatus {
  if (row.status === 'revoked') return 'revoked';
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return 'expired';
  return 'active';
}

function toLicenseInfo(row: {
  id: string;
  keyPrefix: string;
  tier: string;
  email: string | null;
  workspaceUserId: string;
  status: string;
  rateLimitPerMin: number;
  requestsUsed: number;
  dailyQuota: number;
  apiDailyQuota: number;
  monthlyQuota: number;
  isFree: boolean;
  squareSubscriptionId: string | null;
  expiresAt: Date | null;
  createdAt: Date;
}): LicenseInfo {
  return {
    id: row.id,
    keyPrefix: row.keyPrefix,
    tier: row.tier as LicenseTier,
    email: row.email,
    workspaceUserId: row.workspaceUserId,
    status: resolveLicenseStatus(row),
    rateLimitPerMin: row.rateLimitPerMin,
    requestsUsed: row.requestsUsed,
    dailyQuota: row.dailyQuota,
    apiDailyQuota: row.apiDailyQuota,
    monthlyQuota: row.monthlyQuota,
    readOnlyQuota: row.monthlyQuota,
    savantQuota: savantLimitForLicense(row.tier, row.isFree),
    isFree: row.isFree,
    squareSubscriptionId: row.squareSubscriptionId,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function mintLicense(
  input: {
    tier: LicenseTier;
    email?: string | null;
    workspaceUserId?: string;
    rateLimitPerMin?: number;
    dailyQuota?: number;
    apiDailyQuota?: number;
    monthlyQuota?: number;
    isFree?: boolean;
    squareSubscriptionId?: string | null;
    expiresAt?: Date | null;
  },
  db: Prisma.TransactionClient = prisma
): Promise<{ rawKey: string; license: LicenseInfo }> {
  const { rawKey, keyHash, keyPrefix } = generateLicenseKey(input.tier);
  const workspaceUserId = input.workspaceUserId?.trim() || randomUUID();
  const rateLimitPerMin = input.rateLimitPerMin ?? DEFAULT_RATE_LIMIT[input.tier];

  const row = await db.license.create({
    data: {
      keyHash,
      keyPrefix,
      tier: input.tier,
      email: input.email?.trim() || null,
      workspaceUserId,
      status: 'active',
      rateLimitPerMin,
      ...(input.dailyQuota !== undefined ? { dailyQuota: input.dailyQuota } : {}),
      ...(input.apiDailyQuota !== undefined ? { apiDailyQuota: input.apiDailyQuota } : {}),
      ...(input.monthlyQuota !== undefined ? { monthlyQuota: input.monthlyQuota } : {}),
      ...(input.isFree !== undefined ? { isFree: input.isFree } : {}),
      ...(input.squareSubscriptionId ? { squareSubscriptionId: input.squareSubscriptionId } : {}),
      expiresAt: input.expiresAt ?? null,
    },
  });

  const license = toLicenseInfo(row);
  licenseCache.set(keyHash, license);
  return { rawKey, license };
}

export async function verifyLicenseKey(rawKey: string): Promise<LicenseInfo | null> {
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith('ilm_')) return null;

  const keyHash = hashLicenseKey(trimmed);
  const cached = licenseCache.get(keyHash);
  if (cached !== undefined) {
    if (!cached) return null;
    if (cached.expiresAt && new Date(cached.expiresAt).getTime() < Date.now()) {
      return { ...cached, status: 'expired' };
    }
    return cached;
  }

  const row = await prisma.license.findUnique({ where: { keyHash } });
  if (!row) {
    licenseCache.set(keyHash, null);
    return null;
  }
  const info = toLicenseInfo(row);
  licenseCache.set(keyHash, info);
  return info;
}

export async function getActiveLicenseForWorkspace(workspaceUserId: string): Promise<LicenseInfo | null> {
  const row = await prisma.license.findFirst({
    where: { workspaceUserId, status: 'active' },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) return null;
  const info = toLicenseInfo(row);
  return info.status === 'active' ? info : null;
}

/** Attach current-month usage to a license for dashboards and the pricing page. */
export async function withUsage(license: LicenseInfo): Promise<LicenseInfo> {
  const usage = await getLicenseUsage(license.id, license);
  return {
    ...license,
    monthlyUsage: usage.monthlyUsed,
    readOnlyUsage: usage.readOnlyUsed,
    savantUsage: usage.savantUsed,
    savantQuota: usage.savantQuota,
    savantRemaining: usage.savantRemaining,
  };
}

/**
 * Activate a license key on this browser/device.
 *
 * If the reader already has collections, saved passages, or journeys under their
 * local anonymous `currentUserId`, those rows are merged into the license's
 * canonical `workspaceUserId` so activating never loses prior work. Copying only
 * saved passages would silently drop collections and journeys on first activation.
 */
export async function activateLicenseForWorkspace(
  rawKey: string,
  currentUserId: string
): Promise<{ license: LicenseInfo; workspaceUserId: string } | null> {
  const info = await verifyLicenseKey(rawKey);
  if (!info || info.status !== 'active') return null;

  const targetUserId = info.workspaceUserId;
  if (currentUserId && currentUserId !== targetUserId) {
    const localBundle = await exportWorkspace(currentUserId);
    if (
      localBundle.collections.length > 0 ||
      localBundle.savedPassages.length > 0 ||
      localBundle.journeys.length > 0
    ) {
      await importWorkspace(targetUserId, localBundle);
    }
  }

  return { license: info, workspaceUserId: targetUserId };
}

export async function listLicenses(): Promise<LicenseInfo[]> {
  const rows = await prisma.license.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return rows.map(toLicenseInfo);
}

export async function revokeLicense(id: string): Promise<boolean> {
  const row = await prisma.license.findUnique({ where: { id }, select: { keyHash: true } });
  if (!row) return false;
  await prisma.license.update({ where: { id }, data: { status: 'revoked' } });
  licenseCache.clear();
  return true;
}

/**
 * Usage metering is written at most once per license per window.
 *
 * The increment used to fire on every request, which turned the rate limiter
 * itself into a write amplifier: a caller with a valid key could drive an
 * unbounded stream of UPDATEs by making requests. A coarse count is enough for
 * metering and costs a bounded number of writes.
 */
const USAGE_WRITE_INTERVAL_MS = 30_000;
const usageRecordedAt = new Map<string, number>();

/** Non-blocking, throttled usage increment for Developer / Institution API keys. */
export function recordApiKeyUsage(licenseId: string): void {
  const now = Date.now();
  if (now - (usageRecordedAt.get(licenseId) ?? 0) < USAGE_WRITE_INTERVAL_MS) return;
  // The map is keyed by license id, which is bounded by the license table, but
  // clear it if a deployment ever mints more than this many keys.
  if (usageRecordedAt.size > 5000) usageRecordedAt.clear();
  usageRecordedAt.set(licenseId, now);

  void prisma.license
    .update({ where: { id: licenseId }, data: { requestsUsed: { increment: 1 } } })
    .catch(() => {
      // Telemetry write failures must never break an API response.
    });
}

// ============================================================================
// Portable Workspace Backup / Restore (JSON)
// ============================================================================

export async function exportWorkspace(userId: string): Promise<WorkspaceBundle> {
  const [collections, saved, journeys] = await Promise.all([
    prisma.collection.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, take: WORKSPACE_EXPORT_LIMITS.collections }),
    prisma.savedPassage.findMany({
      where: { userId },
      include: { collection: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      // A bundle is a backup, not a database dump; bounding it keeps one
      // workspace from exhausting memory on a shared instance.
      take: WORKSPACE_EXPORT_LIMITS.savedPassages,
    }),
    prisma.journey.findMany({
      where: { userId },
      include: { nodes: { orderBy: { position: 'asc' }, take: WORKSPACE_EXPORT_LIMITS.journeyNodes } },
      orderBy: { updatedAt: 'desc' },
      take: WORKSPACE_EXPORT_LIMITS.journeys,
    }),
  ]);

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    collections: collections.map((c) => ({ name: c.name })),
    savedPassages: saved.map((s) => ({
      passageKey: s.passageKey,
      collectionName: s.collection?.name ?? null,
    })),
    journeys: journeys.map((j) => ({
      name: j.name,
      description: j.description,
      nodes: j.nodes.map((n) => ({
        passageKey: n.passageKey,
        position: n.position,
        note: n.note,
      })),
    })),
  };
}

export async function importWorkspace(
  userId: string,
  bundle: WorkspaceBundle
): Promise<WorkspaceImportResult> {
  const colIdByName = new Map<string, string>();

  const collectionsOverflow = Math.max(
    0,
    bundle.collections.length - WORKSPACE_EXPORT_LIMITS.collections
  );
  const passagesOverflow = Math.max(
    0,
    bundle.savedPassages.length - WORKSPACE_EXPORT_LIMITS.savedPassages
  );
  let journeyNodesOverflow = 0;
  bundle.journeys.forEach((journey, index) => {
    if (index >= WORKSPACE_EXPORT_LIMITS.journeys) {
      // The whole journey is skipped, so every node on it is lost.
      journeyNodesOverflow += journey.nodes.length;
    } else {
      journeyNodesOverflow += Math.max(
        0,
        journey.nodes.length - WORKSPACE_EXPORT_LIMITS.journeyNodes
      );
    }
  });

  for (const col of bundle.collections.slice(0, WORKSPACE_EXPORT_LIMITS.collections)) {
    const name = col.name.trim().slice(0, 60);
    if (!name) continue;
    const row = await prisma.collection.upsert({
      where: { userId_name: { userId, name } },
      create: { userId, name },
      update: {},
    });
    colIdByName.set(name, row.id);
  }

  let passagesImported = 0;
  for (const item of bundle.savedPassages.slice(0, WORKSPACE_EXPORT_LIMITS.savedPassages)) {
    const collectionId = item.collectionName ? (colIdByName.get(item.collectionName) ?? null) : null;
    const exists = await prisma.passage.findUnique({ where: { passageKey: item.passageKey }, select: { id: true } });
    if (!exists) continue;
    await prisma.savedPassage.upsert({
      where: { userId_passageKey: { userId, passageKey: item.passageKey } },
      create: { userId, passageKey: item.passageKey, collectionId },
      update: collectionId ? { collectionId } : {},
    });
    passagesImported += 1;
  }

  let journeysImported = 0;
  for (const j of bundle.journeys.slice(0, WORKSPACE_EXPORT_LIMITS.journeys)) {
    const name = j.name.trim().slice(0, 80);
    if (!name) continue;
    const journey = await prisma.journey.upsert({
      where: { userId_name: { userId, name } },
      create: { userId, name, description: j.description ?? null },
      update: { description: j.description ?? null },
    });
    for (const node of j.nodes.slice(0, WORKSPACE_EXPORT_LIMITS.journeyNodes)) {
      await prisma.journeyNode.upsert({
        where: { journeyId_passageKey: { journeyId: journey.id, passageKey: node.passageKey } },
        create: {
          journeyId: journey.id,
          passageKey: node.passageKey,
          position: node.position,
          note: node.note ?? null,
        },
        update: { position: node.position, note: node.note ?? null },
      });
    }
    journeysImported += 1;
  }

  return {
    collectionsImported: colIdByName.size,
    passagesImported,
    journeysImported,
    truncated: {
      collections: collectionsOverflow,
      savedPassages: passagesOverflow,
      journeyNodes: journeyNodesOverflow,
    },
  };
}
