import { describe, expect, it } from 'vitest';
import { layaDisabledReason } from '../src/routes/ops';
import type { LayaStatus } from '../src/services/typesafe-client';

function status(overrides: Partial<LayaStatus> = {}): LayaStatus {
  return {
    enabled: false,
    allowed: false,
    configured: false,
    mode: 'disabled',
    circuit: 'closed',
    consecutiveFailures: 0,
    inFlight: 0,
    cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
    reason: 'Disabled in production by ALLOW_LAYA guard',
    disabledReason: 'Disabled in production by ALLOW_LAYA guard',
    guardFlags: { ALLOW_LAYA: '0', LOCAL_JUDGE_ENABLED: '0' },
    sidecarConfigured: false,
    costPerCallConfigured: false,
    calls: 0,
    success: 0,
    errors: 0,
    cacheHits: 0,
    latencyMsSum: 0,
    costUsd: 0,
    ...overrides,
  };
}

describe('Laya /ops disabled reason', () => {
  it('returns null when Laya is enabled and disabledReason is null', () => {
    expect(layaDisabledReason(status({ enabled: true, disabledReason: null }))).toBeNull();
  });

  it('returns null when Laya is enabled even if a stale disabledReason is attached', () => {
    expect(
      layaDisabledReason(
        status({ enabled: true, disabledReason: 'Laya is disabled in production by ALLOW_LAYA guard' }),
      ),
    ).toBeNull();
  });

  it('preserves a specific disabled reason', () => {
    expect(
      layaDisabledReason(
        status({ enabled: false, disabledReason: 'Laya is not in the active judge chain' }),
      ),
    ).toBe('Laya is not in the active judge chain');
  });

  it('falls back to the production guard message only when disabled with no reason', () => {
    expect(layaDisabledReason(status({ enabled: false, disabledReason: null }))).toBe(
      'Laya is disabled in production by ALLOW_LAYA guard',
    );
  });
});