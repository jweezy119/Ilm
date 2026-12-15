import { afterEach, describe, expect, it } from 'vitest';
import { resetX402Wrappers, x402Config } from '../src/services/x402';

const KEYS = ['X402_PAY_TO', 'X402_NETWORK', 'X402_FACILITATOR_URL', 'X402_PRICE', 'X402_ACCEPTS'] as const;
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetX402Wrappers();
});

describe('x402Config', () => {
  it('stays disabled without a receiving address', () => {
    delete process.env.X402_PAY_TO;
    delete process.env.X402_ACCEPTS;
    expect(x402Config()).toBeNull();
  });

  it('defaults to Base Sepolia and the free testnet facilitator', () => {
    process.env.X402_PAY_TO = '0x0000000000000000000000000000000000000001';
    delete process.env.X402_NETWORK;
    delete process.env.X402_ACCEPTS;
    delete process.env.X402_FACILITATOR_URL;
    delete process.env.X402_PRICE;

    expect(x402Config()).toMatchObject({
      accepts: [{ payTo: '0x0000000000000000000000000000000000000001', network: 'eip155:84532' }],
      facilitatorUrl: 'https://x402.org/facilitator',
      price: '$0.01',
    });
  });

  it('accepts Solana as the primary rail', () => {
    process.env.X402_PAY_TO = 'YourSolanaAddress';
    process.env.X402_NETWORK = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
    delete process.env.X402_ACCEPTS;
    expect(x402Config()?.accepts[0].network).toBe('solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1');
  });

  it('adds extra rails from X402_ACCEPTS and keeps the EVM one', () => {
    process.env.X402_PAY_TO = '0xabc';
    process.env.X402_NETWORK = 'eip155:8453';
    process.env.X402_ACCEPTS = JSON.stringify([
      { payTo: 'SolAddr', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' },
    ]);
    expect(x402Config()?.accepts).toEqual([
      { payTo: '0xabc', network: 'eip155:8453' },
      { payTo: 'SolAddr', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' },
    ]);
  });

  it('drops duplicates, empty addresses and unpriceable networks', () => {
    process.env.X402_PAY_TO = '0xabc';
    process.env.X402_NETWORK = 'eip155:8453';
    process.env.X402_ACCEPTS = JSON.stringify([
      { payTo: '0xabc', network: 'eip155:8453' },
      { payTo: 'cosmos', network: 'cosmos:theta-testnet' },
      { payTo: '', network: 'eip155:1' },
    ]);
    expect(x402Config()?.accepts).toEqual([{ payTo: '0xabc', network: 'eip155:8453' }]);
  });

  it('ignores malformed X402_ACCEPTS JSON rather than guessing', () => {
    process.env.X402_PAY_TO = '0xabc';
    process.env.X402_ACCEPTS = '{nope';
    expect(x402Config()?.accepts).toHaveLength(1);
  });

  it('refuses a chain family it cannot price when it is the only rail', () => {
    process.env.X402_PAY_TO = 'addr';
    process.env.X402_NETWORK = 'cosmos:theta-testnet';
    delete process.env.X402_ACCEPTS;
    expect(x402Config()).toBeNull();
  });
});
