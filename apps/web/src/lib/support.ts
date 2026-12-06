/**
 * Configured Square / Stripe checkout URLs, accepting HTTPS only.
 *
 * Tier links deliberately do NOT fall back to the donation link: a donation
 * delivers no license and no study pack, so sending a buyer there would take
 * their money for something they never receive. An unset tier link hides or
 * redirects its CTA to contact instead.
 */
function httpsOrEmpty(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  return value.startsWith('https://') ? value : '';
}

export function supportUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_SUPPORT_URL);
}

export function scholarUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_SCHOLAR_URL);
}

export function apiTierUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_API_TIER_URL);
}

export function studyPackUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_STUDY_PACK_URL);
}
