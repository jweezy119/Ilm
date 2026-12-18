/**
 * Square subscription events → license expiry.
 *
 * Square signs every webhook with HMAC-SHA256 over the notification URL
 * followed by the raw request body, base64-encoded, in
 * `x-square-hmacsha256-signature`. The raw body matters: re-serialising the
 * parsed JSON changes the bytes and the signature no longer matches.
 *
 * Only the expiry is touched here. A manually revoked key stays revoked, and a
 * cancelled subscription keeps access until the period the customer paid for
 * ends, which is what `charged_through_date` records.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { LicenseInfo, LicenseTier } from '@ilm/shared';
import { prisma } from './passage';
import { mintLicense } from './licenses';

export interface SquareSubscriptionState {
  subscriptionId: string;
  status: string;
  /** YYYY-MM-DD, the last day already paid for. */
  chargedThroughDate: string | null;
  customerId: string | null;
}

/** The signature Square should have sent for this body and URL. */
export function squareSignature(
  rawBody: string | Buffer,
  notificationUrl: string,
  signatureKey: string
): string {
  return createHmac('sha256', signatureKey).update(notificationUrl).update(rawBody).digest('base64');
}

export function verifySquareSignature(input: {
  rawBody: string | Buffer;
  header: string | undefined;
  notificationUrl: string;
  signatureKey: string | undefined;
}): boolean {
  const { rawBody, header, notificationUrl, signatureKey } = input;
  if (!header || !signatureKey || !notificationUrl) return false;

  const expected = Buffer.from(squareSignature(rawBody, notificationUrl, signatureKey));
  const given = Buffer.from(header.trim());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Defensive read of a subscription event; Square nests it differently across types. */
export function subscriptionFromEvent(event: unknown): SquareSubscriptionState | null {
  const parsed = event as { type?: unknown; data?: { object?: unknown } };
  if (typeof parsed?.type !== 'string' || !parsed.type.startsWith('subscription.')) return null;

  const object = (parsed.data?.object ?? {}) as Record<string, unknown>;
  const raw = (object.subscription ?? object) as Record<string, unknown>;

  const subscriptionId = typeof raw.id === 'string' ? raw.id : null;
  if (!subscriptionId) return null;

  return {
    subscriptionId,
    status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
    chargedThroughDate:
      typeof raw.charged_through_date === 'string' ? raw.charged_through_date : null,
    customerId: typeof raw.customer_id === 'string' ? raw.customer_id : null,
  };
}

/**
 * The expiry a subscription state implies.
 *
 * ACTIVE extends to the end of the paid period (or a month if Square has not
 * reported one yet). CANCELED keeps the paid period. PAUSED loses access now,
 * because a pause stops payment.
 */
export function expiryForSubscription(state: SquareSubscriptionState, now: Date = new Date()): Date {
  const through = state.chargedThroughDate
    ? new Date(`${state.chargedThroughDate}T23:59:59.999Z`)
    : null;

  if (state.status === 'ACTIVE') {
    if (through && through > now) return through;
    return new Date(now.getTime() + 31 * 86_400_000);
  }
  if (state.status === 'CANCELED' || state.status === 'DEACTIVATED') {
    return through ?? now;
  }
  // PAUSED, or a status we do not recognise: do not extend access.
  return now;
}

// ============================================================================
// Claiming a key after subscribing
// ============================================================================

export interface SquareConfig {
  accessToken: string;
  baseUrl: string;
}

export function squareConfig(): SquareConfig | null {
  const accessToken = process.env.SQUARE_ACCESS_TOKEN?.trim();
  if (!accessToken) return null;

  const sandbox = (process.env.SQUARE_ENVIRONMENT ?? 'production').toLowerCase() === 'sandbox';
  const baseUrl = (
    process.env.SQUARE_API_BASE_URL?.trim() ||
    (sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com')
  ).replace(/\/+$/, '');

  return { accessToken, baseUrl };
}

export interface SquareSubscription {
  id: string;
  status: string;
  customerId: string | null;
  /** YYYY-MM-DD, the last day already paid for. */
  chargedThroughDate: string | null;
  planVariationId: string | null;
}

export interface SquareCustomer {
  id: string;
  email: string | null;
}

export interface PlanEntitlement {
  tier: LicenseTier;
  rateLimitPerMin: number;
  dailyQuota: number;
  /** 0 means unlimited, per the existing quota convention. */
  monthlyQuota: number;
}

/**
 * The Square plan variation is the source of truth for what a paid subscription
 * may do. Without this, every subscription would mint a developer key with the
 * 100k/month Developer API quota, which is a privilege escalation for Scholar
 * and Class Pass buyers.
 */
const PLAN_ENTITLEMENTS: Record<string, PlanEntitlement> = {
  // Developer API, $29/month: 100,000 read-only + 50 Savant/month.
  EWXLJTQS626MGWMZE4BIVBEF: {
    tier: 'developer',
    rateLimitPerMin: 1200,
    dailyQuota: 10_000,
    monthlyQuota: 100_000,
  },
  // Scholar monthly, $9/month (relative-pricing plan variation).
  '7WOGCT6DUSRWJHH6PSBEXPAF': {
    tier: 'scholar',
    rateLimitPerMin: 600,
    dailyQuota: 100,
    monthlyQuota: 1_000,
  },
  // Scholar annual, $60/year.
  AUEIAFB3W44XR4WOQ7LEOHLE: {
    tier: 'scholar',
    rateLimitPerMin: 600,
    dailyQuota: 100,
    monthlyQuota: 1_000,
  },
  // Class Pass, $149/quarter: one reader key per seat/reader.
  SCDM5NVGX2UOD3F2OLEVKIOO: {
    tier: 'scholar',
    rateLimitPerMin: 600,
    dailyQuota: 100,
    monthlyQuota: 1_000,
  },
  // Scholar monthly plan, $9/month (static-price plan variation).
  TKHA6O3GYWSDNRRGP2QIJQWJ: {
    tier: 'scholar',
    rateLimitPerMin: 600,
    dailyQuota: 100,
    monthlyQuota: 1_000,
  },
};

export function entitlementForPlanVariation(
  planVariationId: string | null
): PlanEntitlement | null {
  return planVariationId ? PLAN_ENTITLEMENTS[planVariationId] ?? null : null;
}

async function squareGet<T>(path: string): Promise<T | null> {
  const config = squareConfig();
  if (!config) return null;

  try {
    const res = await fetch(`${config.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Square-Version': process.env.SQUARE_VERSION?.trim() || '2026-09-16',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getSquareSubscription(id: string): Promise<SquareSubscription | null> {
  const data = await squareGet<{ subscription?: Record<string, unknown> }>(
    `/v2/subscriptions/${encodeURIComponent(id)}`
  );
  const raw = data?.subscription;
  if (!raw || typeof raw.id !== 'string') return null;

  return {
    id: raw.id,
    status: typeof raw.status === 'string' ? raw.status : 'UNKNOWN',
    customerId: typeof raw.customer_id === 'string' ? raw.customer_id : null,
    chargedThroughDate: typeof raw.charged_through_date === 'string' ? raw.charged_through_date : null,
    planVariationId: typeof raw.plan_variation_id === 'string' ? raw.plan_variation_id : null,
  };
}

export async function getSquareCustomer(id: string): Promise<SquareCustomer | null> {
  const data = await squareGet<{ customer?: Record<string, unknown> }>(
    `/v2/customers/${encodeURIComponent(id)}`
  );
  const raw = data?.customer;
  if (!raw || typeof raw.id !== 'string') return null;

  return {
    id: raw.id,
    email: typeof raw.email_address === 'string' ? raw.email_address : null,
  };
}

export type ClaimReason =
  | 'ok'
  | 'not_configured'
  | 'unknown_subscription'
  | 'not_active'
  | 'email_mismatch'
  | 'already_claimed'
  | 'plan_not_entitled';

/**
 * Whether a subscription may be turned into a key.
 *
 * Pure so the rules are testable without Square or a database. The email must
 * match the one Square holds for the customer: the subscription id alone is a
 * bearer secret, and pairing it with the email keeps a leaked id from being
 * enough to claim someone else's key.
 */
export function evaluateClaim(input: {
  subscription: SquareSubscription | null;
  customer: SquareCustomer | null;
  requestedEmail: string;
  existingLicenseId: string | null;
}): ClaimReason {
  if (!input.subscription) return 'unknown_subscription';
  if (input.subscription.status !== 'ACTIVE') return 'not_active';
  if (input.existingLicenseId) return 'already_claimed';
  if (!input.customer?.email) return 'email_mismatch';
  if (input.customer.email.trim().toLowerCase() !== input.requestedEmail.trim().toLowerCase()) {
    return 'email_mismatch';
  }
  return 'ok';
}

/**
 * Verify a Square subscription and mint its key exactly once.
 *
 * The unique `square_subscription_id` column is the real guard: two claims
 * racing past `evaluateClaim` still leave one license.
 */
export async function claimSquareLicense(input: {
  subscriptionId: string;
  email: string;
}): Promise<{ ok: true; rawKey: string; license: LicenseInfo } | { ok: false; reason: ClaimReason }> {
  if (!squareConfig()) return { ok: false, reason: 'not_configured' };

  const subscription = await getSquareSubscription(input.subscriptionId);
  const customer = subscription?.customerId ? await getSquareCustomer(subscription.customerId) : null;
  const existing = await prisma.license.findUnique({
    where: { squareSubscriptionId: input.subscriptionId },
    select: { id: true },
  });

  const reason = evaluateClaim({
    subscription,
    customer,
    requestedEmail: input.email,
    existingLicenseId: existing?.id ?? null,
  });
  if (reason !== 'ok') return { ok: false, reason };

  const entitlement = entitlementForPlanVariation(subscription!.planVariationId);
  if (!entitlement) return { ok: false, reason: 'plan_not_entitled' };

  const chargedThrough = subscription!.chargedThroughDate;
  const expiresAt = chargedThrough
    ? new Date(`${chargedThrough}T23:59:59.999Z`)
    : new Date(Date.now() + 31 * 86_400_000);

  try {
    const minted = await mintLicense({
      tier: entitlement.tier,
      email: customer!.email,
      squareSubscriptionId: input.subscriptionId,
      rateLimitPerMin: entitlement.rateLimitPerMin,
      dailyQuota: entitlement.dailyQuota,
      monthlyQuota: entitlement.monthlyQuota,
      isFree: false,
      expiresAt,
    });
    await prisma.license.update({
      where: { id: minted.license.id },
      data: { squareCustomerId: customer!.id },
    });
    return { ok: true, ...minted };
  } catch {
    // A unique-constraint loss means another request claimed it first.
    return { ok: false, reason: 'already_claimed' };
  }
}

/** Apply an event to the license linked to its subscription. */
export async function applySquareSubscriptionEvent(
  state: SquareSubscriptionState,
  now: Date = new Date()
): Promise<{ matched: boolean; licenseId?: string; expiresAt?: string }> {
  const license = await prisma.license.findUnique({
    where: { squareSubscriptionId: state.subscriptionId },
    select: { id: true },
  });
  if (!license) return { matched: false };

  const expiresAt = expiryForSubscription(state, now);
  await prisma.license.update({
    where: { id: license.id },
    data: {
      expiresAt,
      ...(state.customerId ? { squareCustomerId: state.customerId } : {}),
    },
  });

  return { matched: true, licenseId: license.id, expiresAt: expiresAt.toISOString() };
}
