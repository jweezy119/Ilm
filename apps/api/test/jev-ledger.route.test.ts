import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

async function loadLedger(env: Record<string, string>) {
  vi.resetModules();
  Object.assign(process.env, env);
  return import('../src/services/jev-ledger');
}

const savedEnv = { ...process.env };

beforeEach(() => {
  process.env.JEV_LEDGER_BACKEND = 'memory';
  process.env.JEV_DAILY_LIMIT_USD = '100000';
  process.env.JEV_ROUTE_CAP_USD = '0.01';
});

describe('per-route Jev cap', () => {
  it('refuses a route after its sub-cap without refusing another route', async () => {
    const ledger = await loadLedger({ JEV_ROUTE_CAP_USD: '0.01' });
    const first = await ledger.reserveJevCall(1000, 'recommendations');
    expect(first).not.toBeNull();
    const second = await ledger.reserveJevCall(1000, 'recommendations');
    expect(second).toBeNull();
    const weigh = await ledger.reserveJevCall(1000, 'weigh');
    expect(weigh).not.toBeNull();
    const ask = await ledger.reserveJevCall(1000, 'ask');
    expect(ask).not.toBeNull();
  });

  it('applies the default $0.50 per-route cap without spending the global cap', async () => {
    const ledger = await loadLedger({ JEV_ROUTE_CAP_USD: '0.5' });
    // 10M estimated input tokens = 42 cents, just under the default 50-cent
    // ($0.50) route cap. The first call consumes the route; the second must
    // refuse even though the global ledger is effectively unlimited.
    const first = await ledger.reserveJevCall(10_000_000, 'recommendations');
    expect(first).not.toBeNull();
    expect(first?.estimatedCents).toBe(42);
    expect(await ledger.reserveJevCall(10_000_000, 'recommendations')).toBeNull();
    // Other routes still have their own $0.50 sub-cap.
    expect(await ledger.reserveJevCall(10_000_000, 'weigh')).not.toBeNull();
  });

  it('allows the default route cap to be disabled with zero', async () => {
    const ledger = await loadLedger({ JEV_ROUTE_CAP_USD: '0' });
    expect(await ledger.reserveJevCall(1000, 'recommendations')).not.toBeNull();
    expect(await ledger.reserveJevCall(1000, 'recommendations')).not.toBeNull();
    expect(await ledger.reserveJevCall(1000, 'weigh')).not.toBeNull();
  });
});

afterAll(() => {
  process.env = { ...savedEnv };
});