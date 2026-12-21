import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Gate = typeof import('../src/services/jev-gate');

/**
 * The gate reads its capacity and wait limits once at module load, so each test
 * loads a fresh copy with the limits it needs.
 */
async function loadGate(overrides: Record<string, string> = {}): Promise<Gate> {
  vi.resetModules();
  process.env.JEV_MAX_CONCURRENCY = overrides.concurrency ?? '2';
  process.env.JEV_MAX_WAIT_MS = overrides.wait ?? '100';
  process.env.JEV_MAX_QUEUE = overrides.queue ?? '100';
  return import('../src/services/jev-gate');
}

describe('Jev semaphore', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    process.env.JEV_MAX_CONCURRENCY = '2';
    process.env.JEV_MAX_WAIT_MS = '100';
    process.env.JEV_MAX_QUEUE = '100';
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it('admits up to capacity and rejects a saturated caller with JevBusyError', async () => {
    const gate = await loadGate();
    const first = await gate.acquireJev({ timeoutMs: 1000 });
    const second = await gate.acquireJev({ timeoutMs: 1000 });
    expect(gate.getJevGateStatus()).toMatchObject({ capacity: 2, active: 2, waiting: 0 });

    const third = gate.acquireJev({ timeoutMs: 20 });
    await expect(third).rejects.toMatchObject({ statusCode: 429, code: 'JEV_BUSY' });

    gate.releaseJev(second);
    const released = await gate.acquireJev({ timeoutMs: 1000 });
    expect(typeof released).toBe('function');
    gate.releaseJev(first);
    gate.releaseJev(released);
  });

  it('does not hold a slot when acquisition is rejected', async () => {
    const gate = await loadGate();
    const first = await gate.acquireJev({ timeoutMs: 1000 });
    const second = await gate.acquireJev({ timeoutMs: 1000 });
    await expect(gate.acquireJev({ timeoutMs: 1 })).rejects.toBeInstanceOf(gate.JevBusyError);
    expect(gate.getJevGateStatus().active).toBe(2);
    gate.releaseJev(first);
    gate.releaseJev(second);
    expect(gate.getJevGateStatus().active).toBe(0);
  });

  it('prioritizes key requests ahead of queued anonymous requests', async () => {
    const gate = await loadGate({ concurrency: '1', wait: '500' });
    const anon = await gate.acquireJev({ priority: 'anon', timeoutMs: 1000 });
    const keyPromise = gate.acquireJev({ priority: 'key', timeoutMs: 1000 });
    const lateAnon = gate.acquireJev({ priority: 'anon', timeoutMs: 1000 });

    // Let the key and late anonymous callers queue behind the holder.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gate.getJevGateStatus().waiting).toBe(2);

    gate.releaseJev(anon);
    const keyRelease = await keyPromise;
    // The key must have been dispatched before the later anonymous caller.
    expect(gate.getJevGateStatus().active).toBe(1);
    expect(gate.getJevGateStatus().waiting).toBe(1);

    gate.releaseJev(keyRelease);
    const anonRelease = await lateAnon;
    gate.releaseJev(anonRelease);
  });
});
