import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  evaluateClaim,
  expiryForSubscription,
  entitlementForPlanVariation,
  squareSignature,
  subscriptionFromEvent,
  verifySquareSignature,
} from '../src/services/square';

const URL = 'https://ilm-api.fly.dev/api/webhooks/square';
const KEY = 'test-signature-key';
const BODY = JSON.stringify({
  type: 'subscription.updated',
  data: {
    object: {
      subscription: {
        id: 'sub_1',
        status: 'ACTIVE',
        charged_through_date: '2027-01-05',
        customer_id: 'cust_1',
      },
    },
  },
});

const signed = (body: string) =>
  createHmac('sha256', KEY).update(URL).update(body).digest('base64');

describe('Square webhook signature', () => {
  it('signs the notification URL followed by the raw body', () => {
    expect(squareSignature(BODY, URL, KEY)).toBe(signed(BODY));
  });

  it('accepts the signature Square would send', () => {
    expect(
      verifySquareSignature({ rawBody: BODY, header: signed(BODY), notificationUrl: URL, signatureKey: KEY })
    ).toBe(true);
  });

  it('rejects a changed body, a missing header, or a missing key', () => {
    expect(
      verifySquareSignature({ rawBody: `${BODY} `, header: signed(BODY), notificationUrl: URL, signatureKey: KEY })
    ).toBe(false);
    expect(
      verifySquareSignature({ rawBody: BODY, header: undefined, notificationUrl: URL, signatureKey: KEY })
    ).toBe(false);
    expect(
      verifySquareSignature({ rawBody: BODY, header: signed(BODY), notificationUrl: URL, signatureKey: undefined })
    ).toBe(false);
  });
});

describe('Square subscription events', () => {
  it('reads the subscription state out of an event', () => {
    expect(subscriptionFromEvent(JSON.parse(BODY))).toEqual({
      subscriptionId: 'sub_1',
      status: 'ACTIVE',
      chargedThroughDate: '2027-01-05',
      customerId: 'cust_1',
    });
  });

  it('ignores events that are not about a subscription', () => {
    expect(subscriptionFromEvent({ type: 'payment.created', data: { object: {} } })).toBeNull();
    expect(subscriptionFromEvent(null)).toBeNull();
  });

  it('extends an active subscription to the end of the paid period', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    const expires = expiryForSubscription(
      { subscriptionId: 'sub_1', status: 'ACTIVE', chargedThroughDate: '2027-01-05', customerId: null },
      now
    );
    expect(expires.toISOString()).toBe('2027-01-05T23:59:59.999Z');
  });

  it('claims an active subscription whose email matches, once', () => {
    const subscription = {
      id: 'sub_1',
      status: 'ACTIVE',
      customerId: 'cust_1',
      chargedThroughDate: '2027-01-05',
      planVariationId: 'pv_test',
    };
    const customer = { id: 'cust_1', email: 'Buyer@Example.com' };
    const base = { subscription, customer, requestedEmail: 'buyer@example.com', existingLicenseId: null };

    expect(evaluateClaim(base)).toBe('ok');
    expect(evaluateClaim({ ...base, existingLicenseId: 'lic_1' })).toBe('already_claimed');
    expect(evaluateClaim({ ...base, subscription: { ...subscription, status: 'CANCELED' } })).toBe('not_active');
    expect(evaluateClaim({ ...base, customer: { id: 'cust_1', email: 'other@example.com' } })).toBe('email_mismatch');
    expect(evaluateClaim({ ...base, customer: null })).toBe('email_mismatch');
    expect(evaluateClaim({ ...base, subscription: null })).toBe('unknown_subscription');
  });

  it('keeps the paid period when cancelled but cuts access when paused', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    const base = { subscriptionId: 'sub_1', chargedThroughDate: '2027-01-05', customerId: null };

    expect(expiryForSubscription({ ...base, status: 'CANCELED' }, now).toISOString()).toBe(
      '2027-01-05T23:59:59.999Z'
    );
    expect(expiryForSubscription({ ...base, status: 'PAUSED' }, now)).toEqual(now);
  });
});

describe('Square plan entitlements', () => {
  it('mints developer quotas only for the Developer plan variation', () => {
    expect(entitlementForPlanVariation('EWXLJTQS626MGWMZE4BIVBEF')).toEqual({
      tier: 'developer',
      rateLimitPerMin: 1200,
      dailyQuota: 10_000,
      monthlyQuota: 100_000,
    });
  });

  it('mints scholar quotas for every Scholar/Class Pass plan variation', () => {
    for (const id of [
      '7WOGCT6DUSRWJHH6PSBEXPAF',
      'AUEIAFB3W44XR4WOQ7LEOHLE',
      'SCDM5NVGX2UOD3F2OLEVKIOO',
      'TKHA6O3GYWSDNRRGP2QIJQWJ',
    ]) {
      expect(entitlementForPlanVariation(id)).toEqual({
        tier: 'scholar',
        rateLimitPerMin: 600,
        dailyQuota: 100,
        monthlyQuota: 1_000,
      });
    }
  });

  it('refuses unknown or missing plan variations instead of falling back to developer', () => {
    expect(entitlementForPlanVariation('unknown')).toBeNull();
    expect(entitlementForPlanVariation(null)).toBeNull();
  });
});
