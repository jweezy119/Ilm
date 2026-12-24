import { describe, expect, it } from 'vitest';
import { buildCostRows, featureStats } from '../src/routes/ops';

const emptyLaya = {
  enabled: 0,
  circuit: 'closed' as const,
  consecutiveFailures: 0,
  callsByOutcome: { success: 0, error: 0, cache_hit: 0 },
  costUsd: 0,
  latencyMsSum: 0,
};

describe('ops cost-by-feature aggregation', () => {
  it('includes an explicit zero-cost Laya row when Laya is disabled', () => {
    const rows = buildCostRows([], null, emptyLaya, null, '2026-12-23', null);
    const laya = rows.find((row) => row.feature === 'laya');
    expect(laya).toBeTruthy();
    expect(laya).toMatchObject({
      callsToday: 0,
      costTodayUsd: 0,
      cost7dUsd: 0,
      layaCalls: 0,
      layaCostUsd: 0,
    });
  });

  it('rolls Jev feature usage into per-feature cost and daily Laya cost', () => {
    const rows = buildCostRows(
      [
        {
          day: '2026-12-23',
          feature: 'search',
          outcome: 'success',
          calls: 4,
          inputTokens: 1000,
          outputTokens: 100,
          costCents: 12,
          latencyMsSum: 400,
        },
      ],
      null,
      emptyLaya,
      null,
      '2026-12-23',
      { day: '2026-12-23', mode: 'disabled', calls: 2, success: 1, error: 1, cacheHit: 0, costUsd: 0.02, latencyMs: 20 },
    );
    const search = rows.find((row) => row.feature === 'search');
    const laya = rows.find((row) => row.feature === 'laya');
    expect(search).toMatchObject({ callsToday: 4, costTodayUsd: 0.12, tokens: 1100 });
    expect(laya).toMatchObject({ callsToday: 2, costTodayUsd: 0.02, layaCalls: 2, layaCostUsd: 0.02 });
  });

  it('uses cached input tokens for the Savant prefix-cache hit rate', () => {
    const savantToday = {
      day: '2026-12-23',
      calls: 2,
      savantCalls: 2,
      derivedCalls: 0,
      cachedCalls: 1,
      inputTokens: 1000,
      cachedInputTokens: 900,
      outputTokens: 50,
      passagesRead: 20,
      findingsCount: 3,
      costUsd: 0.01,
      latencyMsSum: 300,
      prefixCacheHits: 1,
      prefixCacheReads: 1000,
    } as unknown as Parameters<typeof featureStats>[2];

    const rows = featureStats([], [], savantToday, [], emptyLaya, '2026-12-23', null);
    const savant = rows.find((row) => row.feature === 'savant');
    expect(savant).toMatchObject({
      savantReads: 2,
      cacheHitPct: 90,
      layaCalls: 0,
      layaCostUsd: 0,
    });
  });

  it('builds usage rows with top aggregates and Jev/derived split', () => {
    const rows = featureStats(
      [
        {
          day: '2026-12-23',
          feature: 'search',
          outcome: 'success',
          calls: 3,
          inputTokens: 100,
          outputTokens: 10,
          costCents: 5,
          latencyMsSum: 100,
        },
        {
          day: '2026-12-23',
          feature: 'search',
          outcome: 'derived_fallback',
          calls: 1,
          inputTokens: 0,
          outputTokens: 0,
          costCents: 0,
          latencyMsSum: 0,
        },
      ],
      [
        {
          day: '2026-12-23',
          surface: 'search',
          category: 'text',
          key: 'quran',
          count: 2,
        },
        {
          day: '2026-12-23',
          surface: 'search',
          category: 'tradition',
          key: 'Quran',
          count: 2,
        },
      ],
      null,
      [],
      emptyLaya,
      '2026-12-23',
      null,
    );
    const search = rows.find((row) => row.feature === 'search');
    expect(search).toMatchObject({
      callsToday: 8,
      topTexts: [{ textId: 'quran', count: 2 }],
      topTraditions: [{ tradition: 'Quran', count: 2 }],
      jevVsDerived: { jev: 3, derived: 1 },
    });
    expect(rows.some((row) => row.feature === 'laya')).toBe(true);
  });
});