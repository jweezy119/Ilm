import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  events: [] as any[],
}));

const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $executeRaw: vi.fn(async () => 1),
  journeyEvent: {
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
  journey: { findUnique: vi.fn() },
  passage: { findUnique: vi.fn() },
  journeyShare: { create: vi.fn(), findUnique: vi.fn() },
}));

vi.mock('../src/services/passage', () => ({
  prisma: prismaMock,
  getPassagesByKeys: vi.fn(),
}));

vi.mock('../src/services/journey-graph', () => ({
  getJourneyGraph: vi.fn(),
  JourneyError: class JourneyError extends Error {
    constructor(message: string, readonly status = 404) {
      super(message);
      this.name = 'JourneyError';
    }
  },
}));

import {
  evaluateBadges,
  publicDiscoveryCheck,
  recordJourneyEvent,
  recordTakeaway,
  utcDayKey,
} from '../src/services/journey-gamification';

function eventRow(overrides: Record<string, any> = {}) {
  return {
    id: `event-${state.events.length + 1}`,
    userId: 'user-1',
    journeyId: 'journey-1',
    passageKey: 'quran:1:1:1',
    textId: 'quran',
    kind: 'stop',
    dedupeKey: 'stop:journey-1:quran:1:1:1',
    idempotencyKey: 'idem-1',
    day: utcDayKey(),
    xpAwarded: 10,
    correct: null,
    pairKey: null,
    metadata: {},
    createdAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  state.events.length = 0;
  prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
  prismaMock.journeyEvent.findUnique.mockImplementation(async ({ where }: any) => {
    if (where.userId_dedupeKey) {
      return state.events.find((e) => e.userId === where.userId_dedupeKey.userId && e.dedupeKey === where.userId_dedupeKey.dedupeKey) ?? null;
    }
    if (where.userId_idempotencyKey) {
      return state.events.find((e) => e.userId === where.userId_idempotencyKey.userId && e.idempotencyKey === where.userId_idempotencyKey.idempotencyKey) ?? null;
    }
    return null;
  });
  prismaMock.journeyEvent.count.mockImplementation(async ({ where }: any) =>
    state.events.filter((e) =>
      (!where.userId || e.userId === where.userId) &&
      (!where.day || e.day === where.day) &&
      (!where.kind || e.kind === where.kind) &&
      (!where.xpAwarded || e.xpAwarded > 0)
    ).length
  );
  prismaMock.journeyEvent.create.mockImplementation(async ({ data }: any) => {
    const row = eventRow(data);
    state.events.push(row);
    return row;
  });
});

describe('journey gamification ledger', () => {
  it('uses UTC days, not local days', () => {
    expect(utcDayKey(new Date('2026-12-22T23:30:00-05:00'))).toBe('2026-12-23');
  });

  it('awards an act once per natural key even with a new idempotency key', async () => {
    const first = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-a-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    });
    const second = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-b-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    });
    expect(first.duplicate).toBe(false);
    expect(first.event.xpAwarded).toBe(10);
    expect(second.duplicate).toBe(true);
    expect(second.event.xpAwarded).toBe(10);
    expect(state.events).toHaveLength(1);
  });

  it('passes the advisory-lock key as one bind parameter', async () => {
    // Regression: the lock key used to be interpolated as `${userId}:${day}:${kind}`,
    // which Prisma rendered as `$1:$2:$3`. Postgres rejects that colon and the
    // stop endpoint returned a 500. Keep the key a single string so the lock
    // query has exactly one bind parameter.
    prismaMock.$executeRaw.mockClear();
    await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-lock-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran',
    });
    expect(prismaMock.$executeRaw).toHaveBeenCalledTimes(1);
    const call = prismaMock.$executeRaw.mock.calls[0] as unknown[];
    const strings = call[0] as TemplateStringsArray;
    const values = call.slice(1) as unknown[];
    expect(strings.join('')).toContain('hashtext(');
    expect(values).toHaveLength(1);
    expect(values[0]).toBe(`user-1:${utcDayKey()}:stop`);
  });

  it('awards journey completion once per journey even with a new idempotency key', async () => {
    const first = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'journey_complete',
      dedupeKey: 'journey_complete:journey-1',
      idempotencyKey: 'idem-complete-a-123456',
      metadata: { lastStop: 'quran:1:1:1' },
    });
    const second = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'journey_complete',
      dedupeKey: 'journey_complete:journey-1',
      idempotencyKey: 'idem-complete-b-123456',
      metadata: { lastStop: 'quran:1:1:1' },
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.event.xpAwarded).toBe(first.event.xpAwarded);
    expect(state.events.filter((event) => event.kind === 'journey_complete')).toHaveLength(1);
  });

  it('stops awarding XP at the daily cap but still records the act', async () => {
    for (let i = 0; i < 16; i += 1) {
      await recordJourneyEvent({
        userId: 'user-1',
        journeyId: 'journey-1',
        kind: 'stop',
        dedupeKey: `stop:journey-1:quran:${i}:1`,
        idempotencyKey: `idem-stop-${i}-123456`,
        passageKey: `quran:${i}:1:1`,
        textId: 'quran',
      });
    }
    const last = state.events[state.events.length - 1];
    expect(last.xpAwarded).toBe(0);
    expect(state.events.filter((e) => e.xpAwarded > 0)).toHaveLength(15);
  });

  it('reuses the same idempotency key on retry without a second row', async () => {
    const first = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-same-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    });
    const retry = await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-same-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    });
    expect(first.duplicate).toBe(false);
    expect(retry.duplicate).toBe(true);
    expect(state.events).toHaveLength(1);
  });

  it('reuses a duplicate idempotency key for the same act without a second row', async () => {
    const input = {
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'check' as const,
      dedupeKey: 'check:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-check-123',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
      correct: true,
      pairKey: 'quran:1:1:1:torah:Exodus:34:6',
    };
    await recordJourneyEvent(input);
    const again = await recordJourneyEvent(input);
    expect(again.duplicate).toBe(true);
    expect(again.event.xpAwarded).toBe(15);
    expect(state.events).toHaveLength(1);
  });

  it('reuses a takeaway natural key with a new idempotency key without a second award', async () => {
    const first = await recordTakeaway('user-1', 'journey-1', 'quran:1:1:1', 'idem-note-a-123456');
    const second = await recordTakeaway('user-1', 'journey-1', 'quran:1:1:1', 'idem-note-b-123456');
    expect(first.xpGained).toBeGreaterThan(0);
    expect(second.duplicate).toBe(true);
    expect(second.xpGained).toBe(0);
    expect(state.events.filter((e) => e.kind === 'takeaway')).toHaveLength(1);
  });

  it('rejects a dedupe key reused for a different act', async () => {
    await recordJourneyEvent({
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop',
      dedupeKey: 'same-key',
      idempotencyKey: 'idem-a-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    });
    await expect(
      recordJourneyEvent({
        userId: 'user-1',
        journeyId: 'journey-1',
        kind: 'takeaway',
        dedupeKey: 'same-key',
        idempotencyKey: 'idem-b-123456',
        passageKey: 'quran:2:1:1',
      })
    ).rejects.toThrow(/different act/);
  });

  it('rewards acts, not time: no XP for a repeated stop or a reload', async () => {
    const input = {
      userId: 'user-1',
      journeyId: 'journey-1',
      kind: 'stop' as const,
      dedupeKey: 'stop:journey-1:quran:1:1:1',
      idempotencyKey: 'idem-a-123456',
      passageKey: 'quran:1:1:1',
      textId: 'quran' as const,
    };
    const first = await recordJourneyEvent(input);
    const second = await recordJourneyEvent({ ...input, idempotencyKey: 'idem-b-123456' });
    expect(first.event.xpAwarded).toBe(10);
    expect(second.event.xpAwarded).toBe(10);
    expect(state.events).toHaveLength(1);
  });

  it('evaluates act-based badges without a streak-loss state', () => {
    const badges = evaluateBadges({
      stops: 1,
      checks: 5,
      takeaways: 3,
      completedJourneys: 1,
      crossPairs: 3,
      texts: 5,
      daysVisitedThisWeek: 3,
    });
    expect(badges).toEqual(
      expect.arrayContaining([
        'first_stop',
        'cross_tradition',
        'all_traditions',
        'fact_verifier',
        'own_understanding',
        'journey_complete',
        'three_day_streak',
      ])
    );
    expect(evaluateBadges({
      stops: 0,
      checks: 0,
      takeaways: 0,
      completedJourneys: 0,
      crossPairs: 0,
      texts: 0,
      daysVisitedThisWeek: 0,
    })).toEqual([]);
  });
});

import { buildDiscoveryCheck } from '../src/services/journey-gamification';
import type { JourneyGraph } from '@ilm/shared';

function sampleGraph(): JourneyGraph {
  return {
    journey: {
      id: 'journey-1',
      name: 'Mercy',
      description: null,
      nodeCount: 3,
      corpora: ['quran', 'torah', 'nt'],
      nodeKeys: ['quran:1:1:1', 'torah:Exodus:34:6', 'nt:Luke:6:36'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    nodes: [
      {
        passageKey: 'quran:1:1:1',
        textId: 'quran',
        book: 'Al-Fatihah',
        chapter: 1,
        verse: 1,
        position: 0,
        note: null,
        preview: 'In the name of Allah, the Entirely Merciful, the Especially Merciful.',
        originalText: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
        language: 'arabic',
        missing: false,
      },
      {
        passageKey: 'torah:Exodus:34:6',
        textId: 'torah',
        book: 'Exodus',
        chapter: 34,
        verse: 6,
        position: 1,
        note: null,
        preview: 'The LORD, the LORD God, merciful and gracious.',
        originalText: 'יְהוָה יְהוָה אֵל רַחוּם וְחַנּוּן',
        language: 'hebrew',
        missing: false,
      },
      {
        passageKey: 'nt:Luke:6:36',
        textId: 'nt',
        book: 'Luke',
        chapter: 6,
        verse: 36,
        position: 2,
        note: null,
        preview: 'Be merciful, even as your Father is merciful.',
        originalText: 'Γίνεσθε οἰκτίρμονες',
        language: 'greek',
        missing: false,
      },
    ],
    edges: [
      {
        from: 'quran:1:1:1',
        to: 'torah:Exodus:34:6',
        kind: 'shared-theme',
        strength: 0.78,
        provenance: 'jev',
        theme: 'mercy',
      },
    ],
    suggested: [],
  };
}

describe('discovery checks', () => {
  it('never exposes the answer key in the client-facing check', () => {
    const check = buildDiscoveryCheck(sampleGraph(), 'quran:1:1:1');
    expect(check).not.toBeNull();
    expect(check!.check.options.every((o) => !('isCorrect' in o))).toBe(true);
    expect(check!.check.kind).toBe('tradition_link');
    expect(check!.check.targetTextId).toBe('torah');
    expect(check!.check.options.map((o) => o.value)).toContain('torah');
  });

  it('does not expose the answer key on the public check', () => {
    const found = buildDiscoveryCheck(sampleGraph(), 'quran:1:1:1');
    expect(found).not.toBeNull();
    const publicCheck = publicDiscoveryCheck(found!.check);
    expect(publicCheck).not.toHaveProperty('targetTextId');
    expect(publicCheck).not.toHaveProperty('edgeKind');
    expect(publicCheck.options.length).toBeGreaterThan(1);
  });

  it('is deterministic for the same graph and passage', () => {
    const a = buildDiscoveryCheck(sampleGraph(), 'torah:Exodus:34:6');
    const b = buildDiscoveryCheck(sampleGraph(), 'torah:Exodus:34:6');
    expect(a).toEqual(b);
    expect(a!.check.kind).toBe('relation_kind');
    expect(a!.check.edgeKind).toBe('shared-theme');
    expect(a!.check.options.every((o) => !('isCorrect' in o))).toBe(true);
  });
});
