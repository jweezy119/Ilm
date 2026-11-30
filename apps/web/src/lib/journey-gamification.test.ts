import { beforeEach, describe, expect, it } from 'vitest';
import type { JourneyGraph } from '@ilm/shared';
import {
  XP_REWARDS,
  buildDiscoveryCheck,
  computeNextStreak,
  evaluateUnlockedBadges,
  getExplorerTier,
  pickBalancedStarterKeys,
} from './journey-gamification';
import { useGamificationStore } from '@/store';

function sampleGraph(): JourneyGraph {
  return {
    journey: {
      id: 'j-1',
      name: 'Mercy across books',
      description: null,
      nodeCount: 3,
      corpora: ['quran', 'torah', 'nt'],
      nodeKeys: ['quran:1:1:1', 'torah:exodus:34:6', 'nt:luke:6:36'],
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
        passageKey: 'torah:exodus:34:6',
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
        passageKey: 'nt:luke:6:36',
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
        to: 'torah:exodus:34:6',
        kind: 'shared-theme',
        strength: 0.78,
        provenance: 'jev',
        theme: 'mercy',
      },
    ],
    suggested: [
      {
        from: 'nt:luke:6:36',
        to: 'ot:psalms:103:8',
        kind: 'allusion',
        strength: 0.65,
        provenance: 'derived',
        targetTextId: 'ot',
        preview: 'The LORD is merciful and gracious.',
      },
    ],
  };
}

describe('journey gamification engine', () => {
  it('computes explorer tiers and caps at max level', () => {
    expect(getExplorerTier(0).tier.id).toBe('seeker');
    expect(getExplorerTier(120).tier.id).toBe('reader');
    expect(getExplorerTier(260).tier.id).toBe('cross_reader');
    expect(getExplorerTier(510).tier.id).toBe('comparative_student');
    const max = getExplorerTier(2500);
    expect(max.tier.id).toBe('corpus_explorer');
    expect(max.progressRatio).toBe(1);
    expect(max.xpForNextLevel).toBeNull();
  });

  it('tracks daily streaks accurately across same-day, consecutive, and broken days', () => {
    expect(computeNextStreak(null, 0, '2026-11-30')).toEqual({
      streakDays: 1,
      lastActiveDate: '2026-11-30',
    });
    expect(computeNextStreak('2026-11-30', 3, '2026-11-30')).toEqual({
      streakDays: 3,
      lastActiveDate: '2026-11-30',
    });
    expect(computeNextStreak('2026-11-29', 3, '2026-11-30')).toEqual({
      streakDays: 4,
      lastActiveDate: '2026-11-30',
    });
    expect(computeNextStreak('2026-11-25', 5, '2026-11-30')).toEqual({
      streakDays: 1,
      lastActiveDate: '2026-11-30',
    });
  });

  it('builds deterministic fact-based discovery checks with exact provenance', () => {
    const graph = sampleGraph();

    // Stop 0 (even position) with cross-corpus edge -> tradition_link
    const check0 = buildDiscoveryCheck(graph, 'quran:1:1:1');
    expect(check0?.kind).toBe('tradition_link');
    expect(check0?.provenance).toBe('jev');
    expect(check0?.targetPassageKey).toBe('torah:exodus:34:6');
    expect(check0?.options.filter((o) => o.isCorrect)).toHaveLength(1);
    expect(new Set(check0?.options.map((o) => o.id)).size).toBe(check0?.options.length);

    // Stop 1 (odd position) with cross-corpus edge -> relation_kind
    const check1 = buildDiscoveryCheck(graph, 'torah:exodus:34:6');
    expect(check1?.kind).toBe('relation_kind');
    expect(check1?.edgeKind).toBe('shared-theme');
    expect(check1?.options.find((o) => o.isCorrect)?.value).toBe('shared-theme');

    // Stop 2 (no edge, has cross-corpus suggestion) -> tradition_link from suggestion
    const check2 = buildDiscoveryCheck(graph, 'nt:luke:6:36');
    expect(check2?.kind).toBe('tradition_link');
    expect(check2?.targetTextId).toBe('ot');
    expect(check2?.provenance).toBe('derived');

    // Node with neither edges nor suggestions -> corpus_source fallback
    const isolatedGraph: JourneyGraph = { ...graph, edges: [], suggested: [] };
    const checkFallback = buildDiscoveryCheck(isolatedGraph, 'nt:luke:6:36');
    expect(checkFallback?.kind).toBe('corpus_source');
    expect(checkFallback?.options.find((o) => o.isCorrect)?.value).toBe('nt');
  });

  it('balances concept starter journeys round-robin across corpora', () => {
    const steps = [
      { passageKey: 'quran:1:1:1', textId: 'quran' as const, score: 0.95 },
      { passageKey: 'quran:2:1:255', textId: 'quran' as const, score: 0.92 },
      { passageKey: 'quran:55:1:1', textId: 'quran' as const, score: 0.91 },
      { passageKey: 'torah:exodus:34:6', textId: 'torah' as const, score: 0.88 },
      { passageKey: 'nt:luke:6:36', textId: 'nt' as const, score: 0.85 },
      { passageKey: 'ot:psalms:103:8', textId: 'ot' as const, score: 0.82 },
    ];
    const picked = pickBalancedStarterKeys(steps, 4);
    expect(picked).toEqual([
      'quran:1:1:1',
      'torah:exodus:34:6',
      'nt:luke:6:36',
      'ot:psalms:103:8',
    ]);
  });

  it('evaluates milestone badges without duplicating already-unlocked ones', () => {
    const first = evaluateUnlockedBadges(
      {
        totalStopsVisited: 1,
        corporaCount: 3,
        checksCompleted: 5,
        notesWritten: 3,
        journeysCompleted: 1,
        streakDays: 3,
      },
      []
    );
    expect(first).toContain('first_stop');
    expect(first).toContain('cross_tradition');
    expect(first).toContain('fact_verifier');
    expect(first).toContain('own_understanding');
    expect(first).toContain('journey_complete');
    expect(first).toContain('three_day_streak');

    const second = evaluateUnlockedBadges(
      {
        totalStopsVisited: 1,
        corporaCount: 5,
        checksCompleted: 5,
        notesWritten: 3,
        journeysCompleted: 1,
        streakDays: 3,
      },
      first
    );
    expect(second).toEqual(['all_traditions']);
  });
});

describe('useGamificationStore', () => {
  beforeEach(() => {
    useGamificationStore.getState().resetProgress();
    useGamificationStore.getState().setGamifiedMode(true);
  });

  it('awards XP idempotently for stops, checks, notes, and journey completion', () => {
    const store = useGamificationStore.getState();

    const r1 = store.recordStopVisited('j-1', 'quran:1:1:1', 'quran', 2);
    expect(r1.xpGained).toBe(XP_REWARDS.visitStop);
    expect(r1.newBadges).toContain('first_stop');
    expect(r1.journeyJustCompleted).toBe(false);

    // Revisiting the same stop does not double-award XP
    const r1Repeat = useGamificationStore.getState().recordStopVisited('j-1', 'quran:1:1:1', 'quran', 2);
    expect(r1Repeat.xpGained).toBe(0);

    // Completing the final stop awards stop XP + journey completion bonus
    const r2 = useGamificationStore.getState().recordStopVisited('j-1', 'torah:exodus:34:6', 'torah', 2);
    expect(r2.xpGained).toBe(XP_REWARDS.visitStop + XP_REWARDS.completeJourney);
    expect(r2.journeyJustCompleted).toBe(true);
    expect(r2.newBadges).toContain('journey_complete');

    // Discovery check awards XP once on correct answer
    const wrong = useGamificationStore.getState().recordDiscoveryCheck('j-1', 'quran:1:1:1', false);
    expect(wrong.xpGained).toBe(0);
    const right = useGamificationStore.getState().recordDiscoveryCheck('j-1', 'quran:1:1:1', true);
    expect(right.xpGained).toBe(XP_REWARDS.discoveryCheck);
    const rightRepeat = useGamificationStore.getState().recordDiscoveryCheck('j-1', 'quran:1:1:1', true);
    expect(rightRepeat.xpGained).toBe(0);

    // Takeaway note awards XP once per passage
    const note = useGamificationStore.getState().recordTakeawayNote('quran:1:1:1');
    expect(note.xpGained).toBe(XP_REWARDS.takeawayNote);
    const noteRepeat = useGamificationStore.getState().recordTakeawayNote('quran:1:1:1');
    expect(noteRepeat.xpGained).toBe(0);

    // Reset clears stats while keeping gamifiedMode preference
    useGamificationStore.getState().setGamifiedMode(false);
    useGamificationStore.getState().resetProgress();
    expect(useGamificationStore.getState().xp).toBe(0);
    expect(useGamificationStore.getState().gamifiedMode).toBe(false);
  });
});
