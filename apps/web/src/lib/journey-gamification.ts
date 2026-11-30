import type {
  JourneyEdgeKind,
  JourneyGraph,
  TextId,
  ThemeJourneyStep,
} from '@ilm/shared';
import { TEXT_IDS } from '@/lib/utils';

/* ============================================================================
   Explorer Tiers & XP
   ============================================================================ */

export interface ExplorerTier {
  level: number;
  id: 'seeker' | 'reader' | 'cross_reader' | 'comparative_student' | 'corpus_explorer';
  minXp: number;
  nextXp: number | null;
}

export const EXPLORER_TIERS: readonly ExplorerTier[] = [
  { level: 1, id: 'seeker', minXp: 0, nextXp: 100 },
  { level: 2, id: 'reader', minXp: 100, nextXp: 250 },
  { level: 3, id: 'cross_reader', minXp: 250, nextXp: 500 },
  { level: 4, id: 'comparative_student', minXp: 500, nextXp: 900 },
  { level: 5, id: 'corpus_explorer', minXp: 900, nextXp: null },
] as const;

export const XP_REWARDS = {
  visitStop: 10,
  discoveryCheck: 15,
  takeawayNote: 20,
  completeJourney: 50,
} as const;

export function getExplorerTier(xp: number): {
  tier: ExplorerTier;
  progressRatio: number;
  xpIntoLevel: number;
  xpForNextLevel: number | null;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  let tier = EXPLORER_TIERS[0];
  for (const candidate of EXPLORER_TIERS) {
    if (safeXp >= candidate.minXp) tier = candidate;
  }
  if (tier.nextXp === null) {
    return { tier, progressRatio: 1, xpIntoLevel: safeXp - tier.minXp, xpForNextLevel: null };
  }
  const span = tier.nextXp - tier.minXp;
  const into = safeXp - tier.minXp;
  return {
    tier,
    progressRatio: Math.max(0, Math.min(1, into / span)),
    xpIntoLevel: into,
    xpForNextLevel: span,
  };
}

/* ============================================================================
   Milestone Badges
   ============================================================================ */

export type BadgeId =
  | 'first_stop'
  | 'cross_tradition'
  | 'all_traditions'
  | 'fact_verifier'
  | 'own_understanding'
  | 'journey_complete'
  | 'three_day_streak';

export const BADGE_IDS: readonly BadgeId[] = [
  'first_stop',
  'cross_tradition',
  'all_traditions',
  'fact_verifier',
  'own_understanding',
  'journey_complete',
  'three_day_streak',
] as const;

export interface BadgeEvaluationInput {
  totalStopsVisited: number;
  corporaCount: number;
  checksCompleted: number;
  notesWritten: number;
  journeysCompleted: number;
  streakDays: number;
}

export function evaluateUnlockedBadges(input: BadgeEvaluationInput, alreadyUnlocked: readonly string[]): BadgeId[] {
  const current = new Set(alreadyUnlocked);
  const newlyUnlocked: BadgeId[] = [];

  const check = (id: BadgeId, condition: boolean) => {
    if (condition && !current.has(id)) {
      current.add(id);
      newlyUnlocked.push(id);
    }
  };

  check('first_stop', input.totalStopsVisited >= 1);
  check('cross_tradition', input.corporaCount >= 3);
  check('all_traditions', input.corporaCount >= 5);
  check('fact_verifier', input.checksCompleted >= 5);
  check('own_understanding', input.notesWritten >= 3);
  check('journey_complete', input.journeysCompleted >= 1);
  check('three_day_streak', input.streakDays >= 3);

  return newlyUnlocked;
}

/* ============================================================================
   Local Calendar Streak Helper
   ============================================================================ */

export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeNextStreak(
  lastActiveDate: string | null,
  currentStreak: number,
  todayKey: string = localDateKey()
): { streakDays: number; lastActiveDate: string } {
  if (!lastActiveDate) {
    return { streakDays: 1, lastActiveDate: todayKey };
  }
  if (lastActiveDate === todayKey) {
    return { streakDays: Math.max(1, currentStreak), lastActiveDate: todayKey };
  }
  const [ly, lm, ld] = lastActiveDate.split('-').map(Number);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const lastUtc = Date.UTC(ly, lm - 1, ld);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const diffDays = Math.round((todayUtc - lastUtc) / 86_400_000);
  if (diffDays === 1) {
    return { streakDays: Math.max(1, currentStreak) + 1, lastActiveDate: todayKey };
  }
  return { streakDays: 1, lastActiveDate: todayKey };
}

/* ============================================================================
   Fact-Based Discovery Checks (Zero Generated Prose)
   ============================================================================ */

export type DiscoveryCheckKind = 'tradition_link' | 'relation_kind' | 'corpus_source';

export interface DiscoveryCheckOption {
  id: string;
  /** Either a TextId (for tradition_link / corpus_source) or a JourneyEdgeKind (for relation_kind). */
  value: string;
  isCorrect: boolean;
}

export interface DiscoveryCheck {
  kind: DiscoveryCheckKind;
  passageKey: string;
  /** The other passage involved in the fact, when checking an edge or suggestion. */
  targetPassageKey?: string;
  targetTextId?: TextId;
  edgeKind?: JourneyEdgeKind;
  provenance?: 'jev' | 'derived' | 'manual';
  theme?: string;
  sharedText?: string;
  options: DiscoveryCheckOption[];
}

const EDGE_KINDS_ORDER: readonly JourneyEdgeKind[] = ['quotation', 'allusion', 'alignment', 'shared-theme'];

/** Deterministic small hash so option ordering is stable per passage without randomness. */
function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function deterministicSort<T>(items: T[], seed: string, keyFn: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const ha = stableHash(`${seed}:${keyFn(a)}`);
    const hb = stableHash(`${seed}:${keyFn(b)}`);
    return ha - hb;
  });
}

/**
 * Build a verifiable, database-backed observation check for one stop of a journey.
 *
 * Strictly zero generated commentary: every prompt and answer comes directly from
 * `graph.edges`, `graph.suggested`, and `graph.nodes`.
 */
export function buildDiscoveryCheck(graph: JourneyGraph, passageKey: string): DiscoveryCheck | null {
  const node = graph.nodes.find((n) => n.passageKey === passageKey);
  if (!node || node.missing) return null;

  const byKey = new Map(graph.nodes.map((n) => [n.passageKey, n] as const));

  // 1. Prefer an edge in this journey that connects to another tradition (strongest first).
  const touchingEdges = graph.edges
    .filter((e) => e.from === passageKey || e.to === passageKey)
    .sort((a, b) => b.strength - a.strength);

  const crossCorpusEdge = touchingEdges.find((e) => {
    const otherKey = e.from === passageKey ? e.to : e.from;
    const other = byKey.get(otherKey);
    return other && !other.missing && other.textId !== node.textId;
  });

  // Alternate between relation_kind and tradition_link when we have cross-corpus edges,
  // using node.position so a multi-stop journey feels varied while staying 100% deterministic.
  if (crossCorpusEdge && node.position % 2 === 1) {
    const otherKey = crossCorpusEdge.from === passageKey ? crossCorpusEdge.to : crossCorpusEdge.from;
    const other = byKey.get(otherKey)!;
    const options = deterministicSort(
      EDGE_KINDS_ORDER.map((k) => ({
        id: k,
        value: k,
        isCorrect: k === crossCorpusEdge.kind,
      })),
      `${passageKey}:rel`,
      (o) => o.id
    );
    return {
      kind: 'relation_kind',
      passageKey,
      targetPassageKey: otherKey,
      targetTextId: other.textId,
      edgeKind: crossCorpusEdge.kind,
      provenance: crossCorpusEdge.provenance,
      theme: crossCorpusEdge.theme,
      options,
    };
  }

  if (crossCorpusEdge) {
    const otherKey = crossCorpusEdge.from === passageKey ? crossCorpusEdge.to : crossCorpusEdge.from;
    const other = byKey.get(otherKey)!;
    const distractors = deterministicSort(
      TEXT_IDS.filter((t) => t !== node.textId && t !== other.textId),
      `${passageKey}:trad`,
      (t) => t
    ).slice(0, 3);
    const options = deterministicSort(
      [other.textId, ...distractors].map((t) => ({
        id: t,
        value: t,
        isCorrect: t === other.textId,
      })),
      `${passageKey}:trad-opt`,
      (o) => o.id
    );
    return {
      kind: 'tradition_link',
      passageKey,
      targetPassageKey: otherKey,
      targetTextId: other.textId,
      edgeKind: crossCorpusEdge.kind,
      provenance: crossCorpusEdge.provenance,
      theme: crossCorpusEdge.theme,
      options,
    };
  }

  // 2. If there is a same-corpus edge inside the journey, ask about its relation kind.
  if (touchingEdges.length > 0) {
    const edge = touchingEdges[0];
    const otherKey = edge.from === passageKey ? edge.to : edge.from;
    const other = byKey.get(otherKey);
    const options = deterministicSort(
      EDGE_KINDS_ORDER.map((k) => ({
        id: k,
        value: k,
        isCorrect: k === edge.kind,
      })),
      `${passageKey}:rel-same`,
      (o) => o.id
    );
    return {
      kind: 'relation_kind',
      passageKey,
      targetPassageKey: otherKey,
      targetTextId: other?.textId,
      edgeKind: edge.kind,
      provenance: edge.provenance,
      theme: edge.theme,
      options,
    };
  }

  // 3. Check suggested cross-corpus connections for this passage.
  const crossSuggestion = graph.suggested.find(
    (s) => s.from === passageKey && s.targetTextId && s.targetTextId !== node.textId
  );
  if (crossSuggestion && crossSuggestion.targetTextId) {
    const targetCorpus = crossSuggestion.targetTextId;
    const distractors = deterministicSort(
      TEXT_IDS.filter((t) => t !== node.textId && t !== targetCorpus),
      `${passageKey}:sug`,
      (t) => t
    ).slice(0, 3);
    const options = deterministicSort(
      [targetCorpus, ...distractors].map((t) => ({
        id: t,
        value: t,
        isCorrect: t === targetCorpus,
      })),
      `${passageKey}:sug-opt`,
      (o) => o.id
    );
    return {
      kind: 'tradition_link',
      passageKey,
      targetPassageKey: crossSuggestion.to,
      targetTextId: targetCorpus,
      edgeKind: crossSuggestion.kind,
      provenance: crossSuggestion.provenance,
      theme: crossSuggestion.theme,
      sharedText: crossSuggestion.sharedText,
      options,
    };
  }

  // 4. Fallback when a stop has no edges or suggestions yet: verify its primary corpus.
  const distractors = deterministicSort(
    TEXT_IDS.filter((t) => t !== node.textId),
    `${passageKey}:src`,
    (t) => t
  ).slice(0, 3);
  const options = deterministicSort(
    [node.textId, ...distractors].map((t) => ({
      id: t,
      value: t,
      isCorrect: t === node.textId,
    })),
    `${passageKey}:src-opt`,
    (o) => o.id
  );
  return {
    kind: 'corpus_source',
    passageKey,
    targetTextId: node.textId,
    options,
  };
}

/* ============================================================================
   Balanced Concept Starter Journey Picker
   ============================================================================ */

/**
 * Pick a balanced set of passages across distinct corpora from a theme's scored steps.
 *
 * Round-robins through corpora ordered by their highest-scoring passage so a starter
 * journey always lets the reader compare multiple traditions instead of reading six
 * verses from whichever corpus happened to have the highest raw count.
 */
export function pickBalancedStarterKeys(
  steps: ReadonlyArray<Pick<ThemeJourneyStep, 'textId' | 'score'> & { passageKey: string }>,
  targetCount = 6
): string[] {
  if (steps.length === 0 || targetCount <= 0) return [];

  const byCorpus = new Map<TextId, Array<Pick<ThemeJourneyStep, 'textId' | 'score'> & { passageKey: string }>>();
  for (const step of steps) {
    const list = byCorpus.get(step.textId) ?? [];
    if (!list.some((s) => s.passageKey === step.passageKey)) {
      list.push(step);
    }
    byCorpus.set(step.textId, list);
  }

  // Sort each corpus bucket by score descending.
  for (const list of byCorpus.values()) {
    list.sort((a, b) => b.score - a.score);
  }

  // Order corpora by their top passage's score descending.
  const corpusOrder = [...byCorpus.keys()].sort((a, b) => {
    const topA = byCorpus.get(a)?.[0]?.score ?? 0;
    const topB = byCorpus.get(b)?.[0]?.score ?? 0;
    return topB - topA;
  });

  const picked: string[] = [];
  let round = 0;
  while (picked.length < targetCount) {
    let addedInRound = false;
    for (const corpus of corpusOrder) {
      if (picked.length >= targetCount) break;
      const candidate = byCorpus.get(corpus)?.[round];
      if (candidate) {
        picked.push(candidate.passageKey);
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return picked;
}
