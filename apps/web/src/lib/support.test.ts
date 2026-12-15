import { afterEach, describe, expect, it, vi } from 'vitest';
import { donationCrypto, donationFiat, x402DonationsEnabled } from './support';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('donationFiat', () => {
  it('reads a currency map and sorts it', () => {
    vi.stubEnv(
      'NEXT_PUBLIC_DONATION_FIAT',
      JSON.stringify({ usd: 'https://square.link/u/a', EUR: 'https://square.link/u/b' })
    );
    expect(donationFiat()).toEqual([
      { currency: 'EUR', url: 'https://square.link/u/b' },
      { currency: 'USD', url: 'https://square.link/u/a' },
    ]);
  });

  it('drops an insecure URL or a code that is not three letters', () => {
    vi.stubEnv(
      'NEXT_PUBLIC_DONATION_FIAT',
      JSON.stringify({ USD: 'http://insecure', EUR: 'https://ok', ABC: 'https://ok2', 'US D': 'https://ok3' })
    );
    expect(donationFiat().map((option) => option.currency)).toEqual(['ABC', 'EUR']);
  });

  it('returns nothing for malformed JSON rather than guessing', () => {
    vi.stubEnv('NEXT_PUBLIC_DONATION_FIAT', '{not json');
    expect(donationFiat()).toEqual([]);
  });
});

describe('donationCrypto', () => {
  it('reads network entries and sorts them', () => {
    vi.stubEnv(
      'NEXT_PUBLIC_DONATION_CRYPTO',
      JSON.stringify({
        solana: { symbol: 'SOL', address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' },
        ethereum: { symbol: 'ETH', address: '0xabc' },
      })
    );
    expect(donationCrypto()).toEqual([
      { network: 'ethereum', symbol: 'ETH', address: '0xabc' },
      { network: 'solana', symbol: 'SOL', address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' },
    ]);
  });

  it('drops entries with no symbol, no address, or whitespace in the address', () => {
    vi.stubEnv(
      'NEXT_PUBLIC_DONATION_CRYPTO',
      JSON.stringify({
        good: { symbol: 'GOOD', address: 'addr' },
        noSymbol: { address: 'addr' },
        noAddress: { symbol: 'X' },
        spaced: { symbol: 'X', address: 'not an address' },
      })
    );
    expect(donationCrypto().map((option) => option.network)).toEqual(['good']);
  });

  it('returns nothing for a value that is not an object', () => {
    vi.stubEnv('NEXT_PUBLIC_DONATION_CRYPTO', '["nope"]');
    expect(donationCrypto()).toEqual([]);
  });
});

describe('x402DonationsEnabled', () => {
  it('is off unless explicitly enabled', () => {
    expect(x402DonationsEnabled()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_X402_ENABLED', '1');
    expect(x402DonationsEnabled()).toBe(true);
  });
});
