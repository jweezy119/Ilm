import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

const prismaMock = vi.hoisted(() => {
  const create = vi.fn(async (args: { data: unknown }) => ({
    id: 'event',
    ...(args.data as object),
  }));
  const upsert = vi.fn(
    async (args: { where: unknown; create: Record<string, unknown>; update: Record<string, unknown> }) => ({
      ...(args.create as object),
    }),
  );
  const queryRaw = vi.fn();
  const transaction = vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops));
  return { create, upsert, queryRaw, transaction };
});

vi.mock('../src/services/passage', () => ({
  prisma: {
    $transaction: prismaMock.transaction,
    $queryRaw: prismaMock.queryRaw,
    savantUsageEvent: { create: prismaMock.create },
    savantDailyUsage: { upsert: prismaMock.upsert },
    savantDailyByScope: { upsert: prismaMock.upsert },
  },
}));

import {
  getSavantDailyByScope,
  getSavantDailyUsage,
  getSavantRecentEvents,
  recordSavantUsageEvent,
} from '../src/services/savant-ledger';

describe('savant-ledger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('records a Savant deep read and rolls it into the daily row', async () => {
    await recordSavantUsageEvent({
      scope: 'eastern-enoch',
      source: 'savant',
      cached: false,
      fallbackReason: null,
      estimatedCostUsd: 0.01234567,
      passagesRead: 2200,
      inputTokens: 85000,
      cachedInputTokens: 84000,
      outputTokens: 400,
      latencyMs: 1234,
      findingsCount: 2,
    });

    expect(prismaMock.create).toHaveBeenCalledTimes(1);
    const create = prismaMock.create.mock.calls[0]![0].data as {
      source: string;
      cached: boolean;
      fallbackReason: string | null;
      passagesRead: number;
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      latencyMs: number;
      findingsCount: number;
      estimatedCostUsd: Prisma.Decimal;
    };
    expect(create).toMatchObject({
      source: 'savant',
      cached: false,
      fallbackReason: null,
      passagesRead: 2200,
      inputTokens: 85000,
      cachedInputTokens: 84000,
      outputTokens: 400,
      latencyMs: 1234,
      findingsCount: 2,
    });
    expect(create.estimatedCostUsd.toFixed(8)).toBe('0.01234567');

    expect(prismaMock.upsert).toHaveBeenCalledTimes(2);
    const upsert = prismaMock.upsert.mock.calls[0]![0] as {
      where: { day: string };
      create: Record<string, any>;
      update: Record<string, any>;
    };
    expect(upsert.where).toHaveProperty('day');
    expect(upsert.create.calls).toBe(1);
    expect(upsert.create.savantCalls).toBe(1);
    expect(upsert.create.derivedCalls).toBe(0);
    expect(upsert.create.cachedCalls).toBe(0);
    expect((upsert.create.costUsd as Prisma.Decimal).toFixed(8)).toBe('0.01234567');
    expect(upsert.create.inputTokens).toBe(85000);
    expect(upsert.create.cachedInputTokens).toBe(84000);
    expect(upsert.create.passagesRead).toBe(2200);
    expect(upsert.create.latencyMsSum).toBe(1234n);
    expect(upsert.update).toEqual({
      calls: { increment: 1 },
      savantCalls: { increment: 1 },
      derivedCalls: { increment: 0 },
      cachedCalls: { increment: 0 },
      costUsd: { increment: expect.any(Prisma.Decimal) },
      passagesRead: { increment: 2200 },
      inputTokens: { increment: 85000 },
      cachedInputTokens: { increment: 84000 },
      outputTokens: { increment: 400 },
      latencyMsSum: { increment: 1234n },
      findingsCount: { increment: 2 },
    });

    const byScope = prismaMock.upsert.mock.calls[1]![0] as {
      where: { day_scope: { day: string; scope: string } };
      create: Record<string, any>;
      update: Record<string, any>;
    };
    expect(byScope.where.day_scope).toEqual({ day: expect.any(String), scope: 'eastern-enoch' });
    expect(byScope.create).toMatchObject({
      savantCalls: 1,
      derivedCalls: 0,
      cachedCalls: 0,
      inputTokens: 85000,
      cachedInputTokens: 84000,
      outputTokens: 400,
      passagesRead: 2200,
      findingsCount: 2,
    });
    expect(byScope.update).toEqual({
      savantCalls: { increment: 1 },
      derivedCalls: { increment: 0 },
      cachedCalls: { increment: 0 },
      inputTokens: { increment: 85000 },
      cachedInputTokens: { increment: 84000 },
      outputTokens: { increment: 400 },
      passagesRead: { increment: 2200 },
      findingsCount: { increment: 2 },
      costUsd: { increment: expect.any(Prisma.Decimal) },
      latencyMsSum: { increment: 1234n },
    });
  });

  it('records derived and cached outcomes without charging Savant cost', async () => {
    await recordSavantUsageEvent({
      scope: 'eastern-enoch',
      source: 'derived',
      cached: true,
      fallbackReason: 'budget',
      estimatedCostUsd: 0,
      passagesRead: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      latencyMs: 10,
      findingsCount: 0,
    });

    const data = prismaMock.create.mock.calls[0]![0].data as {
      estimatedCostUsd: Prisma.Decimal;
    };
    expect(data).toMatchObject({
      source: 'derived',
      cached: true,
      fallbackReason: 'budget',
      passagesRead: 0,
    });
    expect(data.estimatedCostUsd.toFixed(8)).toBe('0.00000000');
    expect(prismaMock.upsert.mock.calls[0]![0].create).toMatchObject({
      savantCalls: 0,
      derivedCalls: 1,
      cachedCalls: 1,
      costUsd: new Prisma.Decimal(0),
    });
  });

  it('returns today’s roll-up with string-safe numeric fields', async () => {
    prismaMock.queryRaw.mockResolvedValue([
      {
        day: '2026-12-23',
        calls: '3',
        savant_calls: '2',
        derived_calls: '1',
        cached_calls: '1',
        cost_usd: '0.01234567',
        passages_read: '2200',
        input_tokens: '85000',
        cached_input_tokens: '84000',
        output_tokens: '400',
        latency_ms_sum: '1234',
        findings_count: '2',
      },
    ]);

    const row = await getSavantDailyUsage('2026-12-23');
    expect(row).toMatchObject({
      day: '2026-12-23',
      calls: 3,
      savantCalls: 2,
      derivedCalls: 1,
      cachedCalls: 1,
      costUsd: 0.01234567,
      passagesRead: 2200,
      inputTokens: 85000,
      cachedInputTokens: 84000,
      outputTokens: 400,
      latencyMsSum: 1234,
      findingsCount: 2,
      prefixCacheHits: 1,
      prefixCacheReads: 3,
    });
    expect(prismaMock.queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns Savant roll-up by scope with string-safe numeric fields', async () => {
    prismaMock.queryRaw.mockResolvedValue([
      {
        scope: 'eastern-enoch',
        savant_calls: '2',
        derived_calls: '1',
        cached_calls: '1',
        input_tokens: '1000',
        cached_input_tokens: '900',
        output_tokens: '50',
        passages_read: '10',
        findings_count: '3',
        cost_usd: '0.0123',
        latency_ms_sum: '1200',
      },
      {
        scope: 'gospels',
        savant_calls: '0',
        derived_calls: '1',
        cached_calls: '0',
        input_tokens: '0',
        cached_input_tokens: '0',
        output_tokens: '0',
        passages_read: '0',
        findings_count: '0',
        cost_usd: '0',
        latency_ms_sum: '10',
      },
    ]);

    const rows = await getSavantDailyByScope('2026-12-23');
    expect(rows).toEqual([
      {
        scope: 'eastern-enoch',
        savantCalls: 2,
        derivedCalls: 1,
        cachedCalls: 1,
        inputTokens: 1000,
        cachedInputTokens: 900,
        outputTokens: 50,
        passagesRead: 10,
        findingsCount: 3,
        costUsd: 0.0123,
        latencyMsSum: 1200,
      },
      {
        scope: 'gospels',
        savantCalls: 0,
        derivedCalls: 1,
        cachedCalls: 0,
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        passagesRead: 0,
        findingsCount: 0,
        costUsd: 0,
        latencyMsSum: 10,
      },
    ]);
    expect(prismaMock.queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns persisted Savant events newest first without query or PII columns', async () => {
    prismaMock.queryRaw.mockResolvedValue([
      {
        scope: 'eastern-enoch',
        source: 'savant',
        cached: false,
        fallback_reason: 'quota_write_failed',
        estimated_cost_usd: '0.01234567',
        created_at: new Date('2026-12-23T12:00:00.000Z'),
      },
      {
        scope: 'gospels',
        source: 'derived',
        cached: false,
        fallback_reason: 'provider down',
        estimated_cost_usd: '0',
        created_at: new Date('2026-12-23T11:00:00.000Z'),
      },
    ]);

    const events = await getSavantRecentEvents(20);
    expect(events).toEqual([
      {
        at: '2026-12-23T12:00:00.000Z',
        scope: 'eastern-enoch',
        outcome: 'budget',
        detail: 'Savant quota write failed',
      },
      {
        at: '2026-12-23T11:00:00.000Z',
        scope: 'gospels',
        outcome: 'derived',
        detail: 'Savant provider down',
      },
    ]);
  });
});
