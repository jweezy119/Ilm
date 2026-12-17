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

export function scholarAnnualUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_SCHOLAR_ANNUAL_URL);
}

export function apiTierUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_API_TIER_URL);
}

export function studyPackUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_STUDY_PACK_URL);
}

export function classPassUrl(): string {
  return httpsOrEmpty(process.env.NEXT_PUBLIC_CLASS_PASS_URL);
}

export interface FiatOption {
  /** ISO 4217 code, e.g. USD. */
  currency: string;
  url: string;
}

export interface CryptoOption {
  network: string;
  symbol: string;
  address: string;
}

/**
 * Parse a JSON object from an environment variable.
 *
 * Returns {} on anything malformed. A donation config that cannot be read must
 * hide the rail, never guess at it: a wrong URL or address sends money
 * somewhere it cannot come back from.
 */
function jsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Fiat checkout links, one per currency.
 *
 * Configured as `NEXT_PUBLIC_DONATION_FIAT`, a JSON map of ISO 4217 code to an
 * https checkout URL (a Square payment link, or whatever the provider made).
 * Entries that are not a three-letter code with an https URL are dropped, so a
 * typo removes one option rather than sending a reader to the wrong place.
 */
export function donationFiat(): FiatOption[] {
  const map = jsonObject(process.env.NEXT_PUBLIC_DONATION_FIAT);
  return Object.entries(map)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].startsWith('https://'))
    .map(([currency, url]) => ({ currency: currency.trim().toUpperCase(), url }))
    .filter((option) => /^[A-Z]{3}$/.test(option.currency))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/**
 * Crypto addresses, one per network.
 *
 * Configured as `NEXT_PUBLIC_DONATION_CRYPTO`:
 * `{ "ethereum": { "symbol": "ETH", "address": "0x…" }, … }`.
 *
 * Checked only for the things that are wrong on every chain: empty, absurdly
 * long, or containing whitespace. A chain-specific validator that is itself
 * wrong would reject a valid address and hide a working rail, so the shape is
 * left to the operator.
 */
export function donationCrypto(): CryptoOption[] {
  const map = jsonObject(process.env.NEXT_PUBLIC_DONATION_CRYPTO);
  const options: CryptoOption[] = [];

  for (const [network, value] of Object.entries(map)) {
    if (!value || typeof value !== 'object') continue;
    const entry = value as { symbol?: unknown; address?: unknown };
    const symbol = typeof entry.symbol === 'string' ? entry.symbol.trim() : '';
    const address = typeof entry.address === 'string' ? entry.address.trim() : '';
    if (!symbol || !address || address.length > 128 || /\s/.test(address)) continue;
    options.push({ network, symbol, address });
  }

  return options.sort((a, b) => a.network.localeCompare(b.network));
}

/** Whether agent payments over x402 should be advertised on the support page. */
export function x402DonationsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_X402_ENABLED === '1';
}
