import { createHash } from 'node:crypto';
import {
  JOURNEY_GAMIFICATION_LIMITS,
  TEXT_IDS,
  JourneyEventKindSchema,
  type JourneyEventKind,
  type DiscoveryCheck,
  type PublicDiscoveryCheck,
  type JourneyProgress,
  type TextId,
} from '@ilm/shared';
import { prisma, getPassagesByKeys } from './passage';
import { getJourneyGraph, JourneyError } from './journey-graph';

const XP = JOURNEY_GAMIFICATION_LIMITS.xp;
const CAP = JOURNEY_GAMIFICATION_LIMITS.dailyCapXp;

function xpFor(kind: JourneyEventKind): number {
  return kind === 'check' ? XP.discoveryCheck : kind === 'takeaway' ? XP.takeawayNote : kind === 'journey_complete' ? XP.completeJourney : XP.stop;
}

function capFor(kind: JourneyEventKind): number {
  return kind === 'check' ? CAP.discoveryCheck : kind === 'takeaway' ? CAP.takeawayNote : kind === 'journey_complete' ? CAP.completeJourney : CAP.stop;
}

const KINDS = new Set<string>(JourneyEventKindSchema.options);

export class GamificationError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
    this.name = 'GamificationError';
  }
}

export function utcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function dedupeKeyFor(kind: JourneyEventKind, journeyId: string, passageKey?: string): string {
  switch (kind) {
    case 'stop':
    case 'check':
    case 'takeaway':
      return `${kind}:${journeyId}:${passageKey ?? ''}`;
    case 'journey_complete':
      return `journey_complete:${journeyId}`;
  }
}

function assertKind(kind: string): asserts kind is JourneyEventKind {
  if (!KINDS.has(kind)) throw new GamificationError('Unknown journey event kind.', 400);
}

/**
 * Record one act.
 *
 * The transaction serializes per user/day/kind so the daily cap cannot be raced
 * by two parallel requests. The natural-key check happens before the cap check:
 * a repeated act must return the original award, not a fresh capped one.
 */
export async function recordJourneyEvent(input: {
  userId: string;
  journeyId: string;
  kind: JourneyEventKind;
  dedupeKey: string;
  idempotencyKey: string;
  passageKey?: string;
  textId?: TextId;
  correct?: boolean;
  pairKey?: string;
  metadata?: Record<string, unknown>;
}): Promise<{ event: any; duplicate: boolean }> {
  assertKind(input.kind);
  const idempotencyKey = input.idempotencyKey.trim();
  if (idempotencyKey.length < 8 || idempotencyKey.length > JOURNEY_GAMIFICATION_LIMITS.maxIdempotencyKeyLength) {
    throw new GamificationError('A valid idempotency key is required.');
  }
  const day = utcDayKey();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.journeyEvent.findUnique({
      where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey } },
      select: { id: true, kind: true, journeyId: true, passageKey: true, xpAwarded: true, correct: true, pairKey: true },
    });
    if (existing) {
      if (
        existing.kind !== input.kind ||
        existing.journeyId !== input.journeyId ||
        (input.passageKey !== undefined && existing.passageKey !== input.passageKey)
      ) {
        throw new GamificationError('This idempotency key was already used for a different act.', 409);
      }
      return { event: existing, duplicate: true };
    }

    // Serialize only this user's daily counter for this kind. Other users are
    // unaffected, and the lock is released when the transaction ends. Build the
    // key as one string: Prisma's tagged template turns each interpolation into
    // a bind parameter, so `${userId}:${day}` would emit `$1:$2` and Postgres
    // rejects the colon as a syntax error.
    const lockKey = `${input.userId}:${day}:${input.kind}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const awarded = await tx.journeyEvent.count({
      where: { userId: input.userId, day, kind: input.kind, xpAwarded: { gt: 0 } },
    });
    const xpAwarded = awarded * xpFor(input.kind) >= capFor(input.kind) ? 0 : xpFor(input.kind);

    const event = await tx.journeyEvent.create({
      data: {
        userId: input.userId,
        journeyId: input.journeyId,
        passageKey: input.passageKey ?? null,
        textId: input.textId ?? null,
        kind: input.kind,
        dedupeKey: input.dedupeKey,
        idempotencyKey,
        day,
        xpAwarded,
        correct: input.correct ?? null,
        pairKey: input.pairKey ?? null,
        metadata: (input.metadata ?? {}) as object,
      },
      select: {
        id: true,
        kind: true,
        journeyId: true,
        passageKey: true,
        textId: true,
        day: true,
        xpAwarded: true,
        correct: true,
        pairKey: true,
        dedupeKey: true,
        idempotencyKey: true,
        createdAt: true,
      },
    });
    return { event, duplicate: false };
  });
}

function isWithinLastDays(day: string, today: string, days: number): boolean {
  const [ty, tm, td] = today.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const [dy, dm, dd] = day.split('-').map(Number);
  const dayUtc = Date.UTC(dy, dm - 1, dd);
  const diff = Math.round((todayUtc - dayUtc) / 86_400_000);
  return diff >= 0 && diff < days;
}

export interface ProgressSummary {
  journeyId?: string;
  totalStops: number;
  stops: number;
  checks: number;
  takeaways: number;
  completedJourneys: number;
  xp: number;
  daysVisited: number;
  daysVisitedThisWeek: number;
  activeDays: string[];
  checkedPassages: string[];
  completedPassages: string[];
  badges: string[];
  caps: JourneyProgress['caps'];
}

function summarize(
  events: Array<{
    kind: string;
    journeyId: string | null;
    passageKey: string | null;
    textId: string | null;
    day: string;
    xpAwarded: number;
    correct: boolean | null;
    pairKey: string | null;
  }>,
  journeyNodeCount: number,
  today: string
): ProgressSummary {
  const stops = new Set(events.filter((e) => e.kind === 'stop' && e.passageKey).map((e) => e.passageKey as string));
  const checked = new Set(events.filter((e) => e.kind === 'check' && e.passageKey).map((e) => e.passageKey as string));
  const takeaways = new Set(events.filter((e) => e.kind === 'takeaway' && e.passageKey).map((e) => e.passageKey as string));
  const completedJourneyIds = new Set(
    events.filter((e) => e.kind === 'journey_complete').map((e) => e.journeyId ?? '')
  );
  const crossPairs = new Set(
    events.filter((e) => e.kind === 'check' && e.pairKey).map((e) => e.pairKey as string)
  );
  const texts = new Set(
    events.filter((e) => e.textId).map((e) => e.textId as string)
  );
  const activeDays = [...new Set(events.map((e) => e.day))].sort();
  const xp = events.reduce((sum, e) => sum + e.xpAwarded, 0);

  const badges = evaluateBadges({
    stops: stops.size,
    checks: checked.size,
    takeaways: takeaways.size,
    completedJourneys: completedJourneyIds.size,
    crossPairs: crossPairs.size,
    texts: texts.size,
    daysVisitedThisWeek: activeDays.filter((d) => isWithinLastDays(d, today, 7)).length,
  });

  const cap = (kind: JourneyEventKind) => {
    const awarded = events
      .filter((e) => e.kind === kind && e.day === today && e.xpAwarded > 0)
      .reduce((sum, e) => sum + e.xpAwarded, 0);
    return { cap: capFor(kind), awarded };
  };

  return {
    totalStops: journeyNodeCount,
    stops: stops.size,
    checks: checked.size,
    takeaways: takeaways.size,
    completedJourneys: completedJourneyIds.size,
    xp,
    daysVisited: activeDays.length,
    daysVisitedThisWeek: activeDays.filter((d) => isWithinLastDays(d, today, 7)).length,
    activeDays,
    checkedPassages: [...checked],
    completedPassages: [...stops],
    badges,
    caps: {
      stop: cap('stop'),
      discoveryCheck: cap('check'),
      takeawayNote: cap('takeaway'),
      completeJourney: cap('journey_complete'),
    },
  };
}

export function evaluateBadges(input: {
  stops: number;
  checks: number;
  takeaways: number;
  completedJourneys: number;
  crossPairs: number;
  texts: number;
  daysVisitedThisWeek: number;
}): string[] {
  const badges = new Set<string>();
  if (input.stops >= 1) badges.add('first_stop');
  if (input.crossPairs >= 3) badges.add('cross_tradition');
  if (input.texts >= 5) badges.add('all_traditions');
  if (input.checks >= 5) badges.add('fact_verifier');
  if (input.takeaways >= 3) badges.add('own_understanding');
  if (input.completedJourneys >= 1) badges.add('journey_complete');
  if (input.daysVisitedThisWeek >= 3) badges.add('three_day_streak');
  return [...badges];
}

export async function getJourneyProgress(userId: string, journeyId: string): Promise<JourneyProgress> {
  const journey = await prisma.journey.findUnique({
    where: { id: journeyId },
    select: { userId: true, nodes: { select: { passageKey: true } } },
  });
  if (!journey || journey.userId !== userId) throw new JourneyError('Journey not found.', 404);

  const events = await prisma.journeyEvent.findMany({ where: { userId, journeyId } });
  const summary = summarize(events, journey.nodes.length, utcDayKey());
  return {
    journeyId,
    totalStops: summary.totalStops,
    stops: summary.stops,
    checks: summary.checks,
    takeaways: summary.takeaways,
    completedJourneys: summary.completedJourneys,
    xp: summary.xp,
    daysVisited: summary.daysVisited,
    daysVisitedThisWeek: summary.daysVisitedThisWeek,
    activeDays: summary.activeDays.slice(-3650),
    checkedPassages: summary.checkedPassages.slice(-1000),
    completedPassages: summary.completedPassages.slice(-1000),
    badges: summary.badges,
    caps: summary.caps,
  };
}

export async function getGamificationSummary(userId: string): Promise<JourneyProgress> {
  const events = await prisma.journeyEvent.findMany({ where: { userId } });
  const summary = summarize(events, 0, utcDayKey());
  // The "me" summary is not tied to one journey; totalStops is intentionally 0
  // there and the UI uses stops/checks/takeaways instead.
  return {
    journeyId: '',
    totalStops: 0,
    stops: summary.stops,
    checks: summary.checks,
    takeaways: summary.takeaways,
    completedJourneys: summary.completedJourneys,
    xp: summary.xp,
    daysVisited: summary.daysVisited,
    daysVisitedThisWeek: summary.daysVisitedThisWeek,
    activeDays: summary.activeDays.slice(-3650),
    checkedPassages: summary.checkedPassages.slice(-1000),
    completedPassages: summary.completedPassages.slice(-1000),
    badges: summary.badges,
    caps: summary.caps,
  };
}

async function ownedJourney(userId: string, journeyId: string): Promise<{ id: string; nodes: Array<{ passageKey: string }> }> {
  const journey = await prisma.journey.findUnique({
    where: { id: journeyId },
    select: { id: true, userId: true, nodes: { select: { passageKey: true } } },
  });
  if (!journey || journey.userId !== userId) throw new JourneyError('Journey not found.', 404);
  return journey;
}

export async function recordJourneyStop(
  userId: string,
  journeyId: string,
  passageKey: string,
  idempotencyKey: string
): Promise<{ xpGained: number; journeyCompleted: boolean; progress: JourneyProgress; duplicate: boolean }> {
  const journey = await ownedJourney(userId, journeyId);
  const passage = await prisma.passage.findUnique({ where: { passageKey }, select: { id: true, textId: true } });
  if (!passage) throw new GamificationError('That passage is not in the corpus.', 404);

  const dedupeKey = dedupeKeyFor('stop', journeyId, passageKey);
  const existing = await prisma.journeyEvent.findUnique({
    where: { userId_dedupeKey: { userId, dedupeKey } },
    select: { id: true, kind: true, journeyId: true, passageKey: true, xpAwarded: true },
  });
  if (existing) {
    return {
      xpGained: 0,
      journeyCompleted: false,
      progress: await getJourneyProgress(userId, journeyId),
      duplicate: true,
    };
  }

  const recorded = await recordJourneyEvent({
    userId,
    journeyId,
    kind: 'stop',
    dedupeKey,
    idempotencyKey,
    passageKey,
    textId: passage.textId as TextId,
  });
  const progress = await getJourneyProgress(userId, journeyId);
  const completion = await prisma.journeyEvent.findFirst({
    where: { userId, journeyId, kind: 'journey_complete' },
    select: { id: true },
  });
  const journeyCompleted =
    !recorded.duplicate && progress.stops >= journey.nodes.length && !completion;

  let xpGained = recorded.event.xpAwarded;
  if (journeyCompleted) {
    const complete = await recordJourneyEvent({
      userId,
      journeyId,
      kind: 'journey_complete',
      dedupeKey: dedupeKeyFor('journey_complete', journeyId),
      idempotencyKey: `${idempotencyKey}:complete`,
      metadata: { lastStop: passageKey },
    });
    xpGained += complete.event.xpAwarded;
  }

  return {
    xpGained,
    journeyCompleted,
    progress: await getJourneyProgress(userId, journeyId),
    duplicate: recorded.duplicate,
  };
}

export function buildDiscoveryCheck(
  graph: Awaited<ReturnType<typeof getJourneyGraph>>,
  passageKey: string
): {
  check: DiscoveryCheck;
  node: (typeof graph.nodes)[number];
} | null {
  const node = graph.nodes.find((n) => n.passageKey === passageKey);
  if (!node || node.missing) return null;

  const byKey = new Map(graph.nodes.map((n) => [n.passageKey, n] as const));
  const touchingEdges = graph.edges
    .filter((e) => e.from === passageKey || e.to === passageKey)
    .sort((a, b) => b.strength - a.strength);

  const crossCorpusEdge = touchingEdges.find((e) => {
    const otherKey = e.from === passageKey ? e.to : e.from;
    const other = byKey.get(otherKey);
    return other && !other.missing && other.textId !== node.textId;
  });

  const deterministicSort = <T,>(items: T[], seed: string, keyFn: (item: T) => string): T[] =>
    [...items].sort((a, b) => {
      const ha = stableHash(`${seed}:${keyFn(a)}`);
      const hb = stableHash(`${seed}:${keyFn(b)}`);
      return ha - hb;
    });

  if (crossCorpusEdge && node.position % 2 === 1) {
    const otherKey = crossCorpusEdge.from === passageKey ? crossCorpusEdge.to : crossCorpusEdge.from;
    const other = byKey.get(otherKey)!;
    const options = ['quotation', 'allusion', 'alignment', 'shared-theme']
      .map((value) => ({ id: value, value }))
      .sort((a, b) => stableHash(`${passageKey}:rel:${a.id}`)-stableHash(`${passageKey}:rel:${b.id}`));
    return {
      check: {
        kind: 'relation_kind',
        passageKey,
        targetPassageKey: otherKey,
        targetTextId: other.textId,
        edgeKind: crossCorpusEdge.kind,
        provenance: crossCorpusEdge.provenance,
        theme: crossCorpusEdge.theme,
        options,
      },
      node,
    };
  }

  if (crossCorpusEdge) {
    const otherKey = crossCorpusEdge.from === passageKey ? crossCorpusEdge.to : crossCorpusEdge.from;
    const other = byKey.get(otherKey)!;
    const distractorTextIds = TEXT_IDS.filter((t) => t !== node.textId && t !== other.textId).slice(0, 3);
    const options = deterministicSort(
      [other.textId, ...distractorTextIds].map((value) => ({ id: value, value })),
      `${passageKey}:trad-opt`,
      (o) => o.id
    );
    return {
      check: {
        kind: 'tradition_link',
        passageKey,
        targetPassageKey: otherKey,
        targetTextId: other.textId,
        provenance: crossCorpusEdge.provenance,
        theme: crossCorpusEdge.theme,
        options,
      },
      node,
    };
  }

  const suggestion = graph.suggested.find((s) => s.from === passageKey && s.targetTextId && s.targetTextId !== node.textId);
  if (suggestion?.targetTextId) {
    const distractorTextIds = TEXT_IDS.filter((t) => t !== node.textId && t !== suggestion.targetTextId).slice(0, 3);
    const options = deterministicSort(
      [suggestion.targetTextId, ...distractorTextIds].map((value) => ({ id: value, value })),
      `${passageKey}:sugg-opt`,
      (o) => o.id
    );
    return {
      check: {
        kind: 'tradition_link',
        passageKey,
        targetTextId: suggestion.targetTextId,
        provenance: suggestion.provenance,
        options,
      },
      node,
    };
  }

  const distractorTextIds = TEXT_IDS.filter((t) => t !== node.textId).slice(0, 3);
  const options = deterministicSort(
    [node.textId, ...distractorTextIds].map((value) => ({ id: value, value })),
    `${passageKey}:corpus`,
    (o) => o.id
  );
  return {
    check: {
      kind: 'corpus_source',
      passageKey,
      targetTextId: node.textId,
      options,
    },
    node,
  };
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicSort<T>(items: T[], seed: string, keyFn: (item: T) => string): T[] {
  return [...items].sort((a, b) => stableHash(`${seed}:${keyFn(a)}`) - stableHash(`${seed}:${keyFn(b)}`));
}

export function publicDiscoveryCheck(check: DiscoveryCheck): PublicDiscoveryCheck {
  // The client must not see the answer key. targetTextId/edgeKind are exactly
  // what submitDiscoveryCheck compares against; dropping them here keeps the
  // GET endpoint a prompt, while the submit path still uses the full check.
  const { targetTextId: _targetTextId, edgeKind: _edgeKind, ...rest } = check;
  return rest;
}

export async function getDiscoveryCheck(userId: string, journeyId: string, passageKey: string): Promise<PublicDiscoveryCheck> {
  await ownedJourney(userId, journeyId);
  const graph = await getJourneyGraph(userId, journeyId);
  const found = buildDiscoveryCheck(graph, passageKey);
  if (!found) throw new GamificationError('No discovery check is available for that passage.', 404);
  return publicDiscoveryCheck(found.check);
}

export async function submitDiscoveryCheck(input: {
  userId: string;
  journeyId: string;
  passageKey: string;
  answer: string;
  idempotencyKey: string;
}): Promise<{
  correct: boolean;
  reveal: {
    passageKey: string;
    targetPassageKey?: string;
    targetTextId?: string;
    edgeKind?: string;
    provenance?: 'jev' | 'derived' | 'manual';
    theme?: string;
  };
  xpGained: number;
  progress: JourneyProgress;
  duplicate: boolean;
}> {
  const answer = input.answer.trim();
  if (!answer || answer.length > JOURNEY_GAMIFICATION_LIMITS.maxAnswerLength) {
    throw new GamificationError('A valid answer is required.');
  }
  await ownedJourney(input.userId, input.journeyId);
  const graph = await getJourneyGraph(input.userId, input.journeyId);
  const found = buildDiscoveryCheck(graph, input.passageKey);
  if (!found) throw new GamificationError('No discovery check is available for that passage.', 404);
  const check = found.check;
  const correct =
    check.kind === 'relation_kind' ? check.edgeKind === answer : check.targetTextId === answer;

  const dedupeKey = dedupeKeyFor('check', input.journeyId, input.passageKey);
  const existing = await prisma.journeyEvent.findUnique({
    where: { userId_dedupeKey: { userId: input.userId, dedupeKey } },
    select: { id: true, kind: true, journeyId: true, passageKey: true, xpAwarded: true, correct: true, pairKey: true },
  });
  if (existing) {
    return {
      correct: existing.correct ?? false,
      reveal: revealFor(check),
      xpGained: 0,
      progress: await getJourneyProgress(input.userId, input.journeyId),
      duplicate: true,
    };
  }

  const pairKey =
    check.kind === 'relation_kind' && check.targetPassageKey
      ? [input.passageKey, check.targetPassageKey].sort().join(':')
      : check.targetTextId
        ? `${input.passageKey}:text:${check.targetTextId}`
        : undefined;

  const recorded = await recordJourneyEvent({
    userId: input.userId,
    journeyId: input.journeyId,
    kind: 'check',
    dedupeKey,
    idempotencyKey: input.idempotencyKey,
    passageKey: input.passageKey,
    textId: check.targetTextId,
    correct,
    pairKey,
    metadata: { answer, correct },
  });

  return {
    correct,
    reveal: revealFor(check),
    xpGained: recorded.event.xpAwarded,
    progress: await getJourneyProgress(input.userId, input.journeyId),
    duplicate: recorded.duplicate,
  };
}

async function nodeTextId(userId: string, journeyId: string, passageKey: string): Promise<string | undefined> {
  const graph = await getJourneyGraph(userId, journeyId);
  return graph.nodes.find((n) => n.passageKey === passageKey)?.textId;
}

function revealFor(check: DiscoveryCheck) {
  return {
    passageKey: check.passageKey,
    ...(check.targetPassageKey ? { targetPassageKey: check.targetPassageKey } : {}),
    ...(check.targetTextId ? { targetTextId: check.targetTextId } : {}),
    ...(check.edgeKind ? { edgeKind: check.edgeKind } : {}),
    ...(check.provenance ? { provenance: check.provenance } : {}),
    ...(check.theme ? { theme: check.theme } : {}),
  };
}

export async function recordTakeaway(
  userId: string,
  journeyId: string,
  passageKey: string,
  idempotencyKey: string
): Promise<{ xpGained: number; duplicate: boolean }> {
  const dedupeKey = dedupeKeyFor('takeaway', journeyId, passageKey);
  const existing = await prisma.journeyEvent.findUnique({
    where: { userId_dedupeKey: { userId, dedupeKey } },
    select: { id: true, kind: true, journeyId: true, passageKey: true, xpAwarded: true },
  });
  if (existing) return { xpGained: 0, duplicate: true };

  const recorded = await recordJourneyEvent({
    userId,
    journeyId,
    kind: 'takeaway',
    dedupeKey,
    idempotencyKey,
    passageKey,
  });
  return { xpGained: recorded.event.xpAwarded, duplicate: recorded.duplicate };
}

export async function createJourneyShare(userId: string, journeyId: string): Promise<{ token: string }> {
  await ownedJourney(userId, journeyId);
  // Use a CSPRNG token, not a hash of predictable inputs.
  const { randomBytes } = await import('node:crypto');
  const raw = randomBytes(32).toString('base64url');
  await prisma.journeyShare.create({
    data: { journeyId, tokenHash: hashToken(raw) },
  });
  return { token: raw };
}

export async function getSharedJourneyGraph(token: string) {
  const share = await prisma.journeyShare.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { journeyId: true, revokedAt: true, journey: { select: { id: true, name: true, description: true, createdAt: true, updatedAt: true, userId: true } } },
  });
  if (!share || share.revokedAt) throw new JourneyError('Share link not found.', 404);

  const nodes = await prisma.journeyNode.findMany({
    where: { journeyId: share.journeyId },
    orderBy: { position: 'asc' },
    select: { passageKey: true, position: true },
  });
  const keys = nodes.map((n) => n.passageKey);
  const passages = await getPassagesByKeys(keys);
  const byKey = new Map(passages.map((p) => [p.passageKey, p] as const));
  const graphNodes = nodes.map((n) => {
    const passage = byKey.get(n.passageKey);
    return {
      passageKey: n.passageKey,
      textId: passage?.textId ?? ('quran' as TextId),
      book: passage?.book ?? n.passageKey.split(':')[1] ?? '',
      chapter: passage?.chapter ?? 0,
      verse: passage?.verse ?? 0,
      position: n.position,
      note: null,
      preview: passage?.translation ?? '',
      originalText: passage?.originalText ?? '',
      language: passage?.metadata.language ?? '',
      missing: !passage,
    };
  });

  // Reuse the same edge derivation as a private journey, but with an owner that
  // can read the rows. deriveEdges is private; this route only needs the public
  // graph shape, so call the existing graph builder with the share owner's id.
  const ownerId = share.journey.userId;
  const full = await getJourneyGraph(ownerId, share.journeyId);
  return {
    journey: {
      id: share.journey.id,
      name: share.journey.name,
      description: share.journey.description,
      nodeCount: nodes.length,
      corpora: [...new Set(graphNodes.filter((n) => !n.missing).map((n) => n.textId))],
      nodeKeys: keys,
      createdAt: share.journey.createdAt.toISOString(),
      updatedAt: share.journey.updatedAt.toISOString(),
    },
    nodes: graphNodes,
    edges: full.edges,
    suggested: full.suggested,
  };
}
