/**
 * Durable monthly allowances for the long-context (Savant) reads.
 *
 * A Savant deep read loads a whole canon into the model's context and costs real
 * money per call, so it is the one feature that is metered. The counters live in
 * Postgres (`savant_usage`), not in process memory: an API restart must not hand
 * a reader a fresh allowance, and several API instances must share one count.
 *
 * The global `SAVANT_BUDGET_USD` cap in `services/savant.ts` stays the ultimate
 * circuit breaker. These per-subject limits sit above it and are the ones a
 * reader can see and upgrade.
 *
 * Degradation, per AGENTS.md: with no database (pack-only mode) there is nothing
 * to count against, so the quota reports `enforced: false` and the global cap is
 * the only limit. The feature keeps working rather than failing shut.
 */

import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { SavantQuota } from '@ilm/shared';
import { prisma } from '../lib/db';

export type SavantTier = SavantQuota['tier'];

/** One-off reads granted by the donation pressure valve. */
export const PRESSURE_VALVE_BONUS = 15;

/**
 * The published ladder.
 *
 * Anonymous is per device (or IP before a cookie exists), Scholar is the
 * consumer "Pro" bundle, Developer is the high-limit agent tier, and Researcher
 * is a one-time purchase whose pool never resets.
 */
export const SAVANT_ALLOWANCE: Record<SavantTier, { limit: number; lifetime: boolean }> = {
  // Monthly windows: the resetAtFor() contract is the first instant of the
  // next UTC month. Anonymous 3/month, Scholar 30/month, Developer 50/month.
  anonymous: { limit: 3, lifetime: false },
  scholar: { limit: 30, lifetime: false },
  developer: { limit: 50, lifetime: false },
  researcher: { limit: 600, lifetime: true },
};

/** A license tier as an entitlement. Institution gets the Developer limits. */
export function tierForLicense(tier: string): SavantTier {
  switch (tier) {
    case 'researcher':
      return 'researcher';
    case 'developer':
    case 'institution':
      return 'developer';
    case 'scholar':
      return 'scholar';
    default:
      return 'scholar';
  }
}

/**
 * The per-key Savant cap. Free developer keys get a small evaluation pool;
 * paid developer keys get 50; Scholar gets 30; Researchers keep their lifetime
 * 600; institutions get the larger institutional pool. The key's tier/free
 * flag, not a shared tier constant, decides the cap so a free key cannot
 * inherit a paid allowance.
 */
export function savantLimitForLicense(tier: string, isFree = false): number {
  switch (tier) {
    case 'researcher':
      return 600;
    case 'scholar':
      return 30;
    case 'developer':
      return isFree ? 3 : 50;
    case 'institution':
      return 150;
    default:
      return 3;
  }
}

/** UTC calendar month, the bucket every monthly allowance shares. */
export function monthKey(at: Date = new Date()): string {
  return at.toISOString().slice(0, 7);
}

export function periodFor(tier: SavantTier, at: Date = new Date()): string {
  return SAVANT_ALLOWANCE[tier].lifetime ? 'lifetime' : monthKey(at);
}

/** When a monthly allowance resets; null for a pool that never does. */
export function resetAtFor(period: string): string | null {
  if (period === 'lifetime') return null;
  const [year, month] = period.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  return new Date(Date.UTC(year, month, 1)).toISOString();
}

/** Pure decision, so the arithmetic is testable without a database. */
export function decideQuota(input: {
  tier: SavantTier;
  period: string;
  used: number;
  bonus: number;
  enforced: boolean;
  limit?: number;
}): SavantQuota {
  const limit = input.limit ?? SAVANT_ALLOWANCE[input.tier].limit;
  const remaining = Math.max(0, limit + input.bonus - Math.max(0, input.used));
  return {
    tier: input.tier,
    period: input.period,
    used: Math.max(0, input.used),
    bonus: Math.max(0, input.bonus),
    limit,
    remaining,
    resetAt: resetAtFor(input.period),
    exhausted: remaining === 0,
    enforced: input.enforced,
  };
}

const SECRET =
  process.env.SAVANT_QUOTA_SECRET?.trim() ||
  process.env.ADMIN_TOKEN?.trim() ||
  randomBytes(32).toString('base64url');

if (!process.env.SAVANT_QUOTA_SECRET?.trim() && !process.env.ADMIN_TOKEN?.trim()) {
  // Never fall back to a published constant: a shared secret is forgeable by
  // anyone who reads the repo or a leaked bundle. The random per-process secret
  // keeps subjects unforgeable, at the cost of quotas resetting on restart and
  // not being shared between instances. Set SAVANT_QUOTA_SECRET in production.
  console.warn(
    '[savant] SAVANT_QUOTA_SECRET and ADMIN_TOKEN are unset; using an ephemeral quota secret. ' +
      'Anonymous Savant allowances may reset on restart and will not match across API instances.'
  );
}

/**
 * The subject a counter belongs to.
 *
 * A HMAC rather than the cookie itself, so the stored key cannot be replayed as
 * a session, and an IP hash rather than an address. Neither is an identity: they
 * are buckets that make a limit possible without an account.
 */
export function deviceSubject(deviceId: string): string {
  return `device:${createHmac('sha256', SECRET).update(deviceId.trim()).digest('base64url').slice(0, 32)}`;
}

export function ipSubject(ip: string): string {
  return `ip:${createHash('sha256').update(`${ip.trim()}|${SECRET}`).digest('hex').slice(0, 32)}`;
}

export interface SavantSubject {
  subjectKey: string;
  tier: SavantTier;
  licenseId?: string;
  /** Per-key override, so a free developer key cannot use the paid limit. */
  savantLimit?: number;
}

export class SavantQuotaError extends Error {
  constructor(readonly quota: SavantQuota) {
    super('Savant deep-read allowance exhausted');
    this.name = 'SavantQuotaError';
  }
}

/** Current allowance for a subject, read from the durable counter. */
export async function getSavantQuota(subject: SavantSubject, at: Date = new Date()): Promise<SavantQuota> {
  const period = periodFor(subject.tier, at);
  try {
    const row = await prisma.savantUsage.findUnique({
      where: { subjectKey_period: { subjectKey: subject.subjectKey, period } },
    });
    return decideQuota({
      tier: subject.tier,
      period,
      used: row?.used ?? 0,
      bonus: row?.bonus ?? 0,
      enforced: true,
      limit: subject.savantLimit ?? SAVANT_ALLOWANCE[subject.tier].limit,
    });
  } catch {
    // No database (pack-only) or a transient outage: the global budget still
    // applies, so report the nominal allowance rather than blocking the reader.
    return decideQuota({
      tier: subject.tier,
      period,
      used: 0,
      bonus: 0,
      enforced: false,
      limit: subject.savantLimit ?? SAVANT_ALLOWANCE[subject.tier].limit,
    });
  }
}

/**
 * Record one read.
 *
 * The conditional `updateMany` is the check and the increment in one statement,
 * so two concurrent reads cannot both take the last slot. Callers that can
 * know the model call is happening (the API research tool) consume before the
 * call; callers that must not spend allowance on a fallback consume after the
 * model call succeeds. Either way, a deterministic fallback spends nothing.
 */
export async function consumeSavantQuota(
  subject: SavantSubject,
  at: Date = new Date(),
  cost = 1
): Promise<boolean> {
  if (cost <= 0) return true;
  const safeCost = Math.floor(cost);
  if (!Number.isFinite(safeCost) || safeCost <= 0) return false;

  const period = periodFor(subject.tier, at);
  const limit = subject.savantLimit ?? SAVANT_ALLOWANCE[subject.tier].limit;
  try {
    const row = await prisma.savantUsage.upsert({
      where: { subjectKey_period: { subjectKey: subject.subjectKey, period } },
      create: { subjectKey: subject.subjectKey, period, used: 0, bonus: 0 },
      update: {},
    });
    const updated = await prisma.savantUsage.updateMany({
      where: { id: row.id, used: { lte: limit + row.bonus - safeCost } },
      data: { used: { increment: safeCost } },
    });
    return updated.count > 0;
  } catch {
    return false;
  }
}

/** Grant the pressure-valve bonus (or any operator credit) for this month. */
export async function grantSavantBonus(subjectKey: string, amount = PRESSURE_VALVE_BONUS, at: Date = new Date()): Promise<void> {
  const period = monthKey(at);
  await prisma.savantUsage.upsert({
    where: { subjectKey_period: { subjectKey, period } },
    create: { subjectKey, period, used: 0, bonus: Math.max(0, amount) },
    update: { bonus: { increment: Math.max(0, amount) } },
  });
}
