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
import { prisma } from './passage';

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
