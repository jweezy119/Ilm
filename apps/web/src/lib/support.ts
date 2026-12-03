/**
 * Configured Square / Stripe checkout URLs, accepting HTTPS only.
 * Tier-specific links fall back to `NEXT_PUBLIC_SUPPORT_URL` when unset so
 * every checkout CTA works immediately out of the box.
 */
function httpsOrEmpty(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  return value.startsWith('https://') ? value : '';
}

export function supportUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_SUPPORT_URL);
}

export function scholarUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_SCHOLAR_URL) || supportUrl();
}

export function apiTierUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_API_TIER_URL) || supportUrl();
}

export function studyPackUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_STUDY_PACK_URL) || supportUrl();
}
