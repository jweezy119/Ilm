import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startDbWatchdog } from '../src/lib/db-watchdog';

describe('startDbWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllTimers();
  });

  it('exits after enough consecutive database failures', async () => {
    let calls = 0;
    const onExhausted = vi.fn();
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };

    const timer = startDbWatchdog({
      check: async () => {
        calls += 1;
        throw new Error('database is down');
      },
      intervalMs: 1_000,
      failuresRequired: 3,
      timeoutMs: 100,
      logger,
      onExhausted,
    });

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(calls).toBe(3);
    expect(onExhausted).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      'db watchdog exhausted; exiting for restart',
      expect.objectContaining({ failures: 3, failuresRequired: 3 }),
    );
    clearInterval(timer);
  });

  it('resets the failure count after a successful probe', async () => {
    const results: Array<'ok' | 'fail'> = [
      'fail',
      'fail',
      'ok',
      'fail',
      'fail',
      'fail',
    ];
    const onExhausted = vi.fn();

    startDbWatchdog({
      check: async () => {
        const result = results.shift() ?? 'fail';
        if (result === 'fail') throw new Error('database is down');
        return 1;
      },
      intervalMs: 1_000,
      failuresRequired: 3,
      timeoutMs: 100,
      logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
      onExhausted,
    });

    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
    }

    expect(results).toHaveLength(0);
    expect(onExhausted).toHaveBeenCalledTimes(1);
  });

  it('counts a stalled probe as a failure', async () => {
    const onExhausted = vi.fn();

    startDbWatchdog({
      check: () => new Promise(() => {
        // Never settles; the watchdog's own timeout must handle it.
      }),
      intervalMs: 100,
      failuresRequired: 2,
      timeoutMs: 50,
      logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
      onExhausted,
    });

    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(100);

    expect(onExhausted).toHaveBeenCalledTimes(1);
  });
});