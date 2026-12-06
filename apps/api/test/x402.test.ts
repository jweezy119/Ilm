import { afterEach, describe, expect, it } from 'vitest';
import { resetX402Wrappers, x402Config } from '../src/services/x402';

const saved = {
  payTo: process.env.X402_PAY_TO,
  network: process.env.X402_NETWORK,
  facilitator: process.env.X402_FACILITATOR_URL,
  price: process.env.X402_PRICE,
};

afterEach(() => {
  for (const [key, value] of Object.entries({
    X402_PAY_TO: saved.payTo,
    X402_NETWORK: saved.network,
    X402_FACILITATOR_URL: saved.facilitator,
    X402_PRICE: saved.price,
  })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetX402Wrappers();
});

describe('x402Config', () => {
  it('stays disabled without a receiving address', () => {
    delete process.env.X402_PAY_TO;
    expect(x402Config()).toBeNull();
  });

  it('defaults to Base Sepolia and the free testnet facilitator', () => {
    process.env.X402_PAY_TO = '0x0000000000000000000000000000000000000001';
    delete process.env.X402_NETWORK;
    delete process.env.X402_FACILITATOR_URL;
    delete process.env.X402_PRICE;

    expect(x402Config()).toMatchObject({
      network: 'eip155:84532',
      facilitatorUrl: 'https://x402.org/facilitator',
      price: '$0.01',
    });
  });

  it('accepts Solana as well as EVM', () => {
    process.env.X402_PAY_TO = 'YourSolanaAddress';
    process.env.X402_NETWORK = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
    expect(x402Config()?.network).toBe('solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1');
  });

  it('refuses a chain family it cannot price', () => {
    process.env.X402_PAY_TO = 'addr';
    process.env.X402_NETWORK = 'cosmos:theta-testnet';
    expect(x402Config()).toBeNull();
  });
});
