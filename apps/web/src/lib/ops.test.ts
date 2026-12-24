import { describe, expect, it } from 'vitest';
import {
  corpusLabel,
  healthStatus,
  layaStatusLabel,
  manifestInfo,
  manifestLabel,
  memoryLimitLabel,
  textTotals,
} from './ops';

describe('ops display helpers', () => {
  it('keeps text and tradition counts separate', () => {
    const texts = Array.from({ length: 11 }, (_, index) => ({
      textId: `t${index}`,
      traditionId: index % 2 === 0 ? 'T1' : 'T2',
      passageCount: 10,
      bookCount: 1,
      themeCount: 1,
    }));

    const totals = textTotals(texts, 6);
    expect(totals).toMatchObject({
      textCount: 11,
      traditionCount: 6,
      passageCount: 110,
      bookCount: 11,
      themeCount: 11,
    });
    expect(corpusLabel(totals)).toContain('11 texts · 6 traditions');
    // Without the aggregate, traditions are the distinct traditionIds, not
    // the row count.
    expect(textTotals(texts)).toMatchObject({ traditionCount: 2 });
  });

  it('maps manifest version and generatedAt without collapsing missing fields', () => {
    const manifest = manifestInfo({
      version: 'v9',
      generatedAt: '2026-12-23T12:00:00.000Z',
    });
    expect(manifestLabel(manifest)).toContain('v9');
    expect(manifestLabel(manifest)).not.toContain('unknown · unknown');

    expect(manifestLabel(manifestInfo({ version: 'v10' }))).toContain('v10');
    expect(manifestLabel(manifestInfo({ version: 'v10' }))).toContain('unknown');
    expect(manifestLabel(manifestInfo({}))).toBe('not available');
    expect(manifestLabel(null)).toBe('not available');

    // /api/texts serializes the manifest version and generatedAt as numbers.
    const numeric = manifestInfo({
      version: 7,
      generatedAt: Date.parse('2026-12-23T12:00:00.000Z'),
    });
    expect(manifestLabel(numeric)).toContain('v7');
    expect(manifestLabel(numeric)).not.toContain('unknown');

    // The stable content fingerprint is the useful /ops/cache-busting label;
    // version remains a per-process counter.
    expect(
      manifestLabel(
        manifestInfo({
          version: 0,
          generatedAt: '2026-12-23T12:00:00.000Z',
          fingerprint: 'abcdef1234567890',
        }),
      ),
    ).toContain('manifest abcdef12');
    expect(manifestLabel(manifestInfo({ version: 0, generatedAt: '2026-12-23T12:00:00.000Z' }))).toContain('v0');
  });

  it('uses optional (Fly) instead of a bare dash for an unset memory limit', () => {
    expect(memoryLimitLabel(3072)).toBe('3,072 MB');
    expect(memoryLimitLabel(null)).toBe('optional (Fly)');
    expect(memoryLimitLabel(undefined)).toBe('optional (Fly)');
    expect(memoryLimitLabel(Number.NaN)).toBe('optional (Fly)');
  });

  it('renders Laya as disabled or enabled rather than missing', () => {
    const base = {
      enabled: false,
      allowed: false,
      configured: false,
      mode: 'disabled' as const,
      circuit: 'closed' as const,
      consecutiveFailures: 0,
      inFlight: 0,
      cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
      reason: 'ALLOW_LAYA is not set',
      disabledReason: 'Disabled in production by ALLOW_LAYA guard',
      guardFlags: { ALLOW_LAYA: null, LOCAL_JUDGE_ENABLED: null },
      sidecarConfigured: false,
      costPerCallConfigured: false,
      calls: 0,
      success: 0,
      errors: 0,
      cacheHits: 0,
      latencyMsSum: 0,
      daily: null,
      callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
      costUsd: 0,
      available: true,
      error: null,
    };

    expect(layaStatusLabel(base)).toContain('Disabled');
    expect(layaStatusLabel(base)).toContain('ALLOW_LAYA');
    expect(
      layaStatusLabel({
        ...base,
        enabled: true,
        mode: 'in-process',
        callsByOutcome: { success: 2, error: 0, cache_hit: 1 },
      }),
    ).toBe('Enabled — 3 calls since process start');
    expect(layaStatusLabel(null)).toBe('Laya status unavailable');
  });

  it('reports Savant cap exhaustion before Jev provider errors', () => {
    const ledger = {
      day: '2026-12-23',
      spentCents: 0,
      limitCents: 100,
      spentUsd: 0,
      limitUsd: 1,
      percent: 0,
      exhausted: false,
      available: true,
    };
    const savant = {
      budget: {
        capUsd: 1,
        spentUsd: 1,
        processSpentUsd: 1,
        processLimitUsd: 1,
        exhausted: true,
        refused: 0,
      },
    } as unknown as Parameters<typeof healthStatus>[0]['savant'];

    expect(healthStatus({ ledger, jev: null, budget: null, savant })).toBe('Savant cap reached — deep reads fall back');
  });
});
