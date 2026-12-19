import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  MAX_COMPARISON_PASSAGES,
  DEFAULT_WEIGHTS as SHARED_DEFAULT_WEIGHTS,
  TEXT_IDS,
} from '@ilm/shared/constants';
import type {
  JourneySummary,
  Passage,
  RecommendationWeights,
  SearchResponse,
  TextId,
} from '@ilm/shared';
import { api } from '@/lib/api';

const LEGACY_SIX_TEXTS: readonly TextId[] = ['quran', 'torah', 'talmud', 'ot', 'nt', 'enoch'];
const LEGACY_NINE_TEXTS: readonly TextId[] = [
  'quran',
  'torah',
  'talmud',
  'ot',
  'nt',
  'enoch',
  'gita',
  'dhammapada',
  'tao',
];
const LEGACY_ELEVEN_TEXTS: readonly TextId[] = TEXT_IDS;
const ALL_TEXTS = TEXT_IDS;

const LEGACY_ALL_TEXTS = [LEGACY_SIX_TEXTS, LEGACY_NINE_TEXTS, LEGACY_ELEVEN_TEXTS] as const;

const isLegacyAll = (texts: readonly TextId[]): boolean =>
  LEGACY_ALL_TEXTS.some(
    (legacy) => texts.length === legacy.length && legacy.every((id) => texts.includes(id)),
  );

// The cap is the API's, not a second one declared here. The two disagreed once
// already, and the symptom was a 400 the UI could not explain.
export const MAX_COMPARISON = MAX_COMPARISON_PASSAGES;

/*
 * The weights are the shared package's, for the same reason the comparison cap is
 * and the same reason it is written here: this file once declared a second copy of
 * them, the copy drifted, and the drift was silent. The settings sliders render the
 * store's values and Save posts them back to the API, so a drifted copy was not
 * cosmetic — a reader who opened settings and pressed save would have written
 * `historical: 0.15` over the API, putting back a dimension that had been
 * deliberately weighted to zero, and the sliders would have shown numbers the
 * engine was not using.
 */
const DEFAULT_WEIGHTS = SHARED_DEFAULT_WEIGHTS;

/** The comparison tray, persisted so a shared link survives a reload. */
interface ComparisonState {
  passageKeys: string[];
  add: (passage: Passage) => void;
  /**
   * Add by key alone. A recommendation row carries a reference and a preview, not a
   * whole passage, so this is how the reader puts a relation into the tray without
   * the caller inventing a Passage object it does not have.
   */
  addKey: (key: string) => void;
  remove: (key: string) => void;
  toggle: (passage: Passage) => void;
  clear: () => void;
  reorder: (from: number, to: number) => void;
  has: (key: string) => boolean;
}

export const useComparisonStore = create<ComparisonState>()(
  persist(
    (set, get) => ({
      passageKeys: [],

      add: (passage) =>
        set((state) => {
          if (state.passageKeys.includes(passage.passageKey)) return state;
          if (state.passageKeys.length >= MAX_COMPARISON) return state;
          return { passageKeys: [...state.passageKeys, passage.passageKey] };
        }),

      addKey: (key) =>
        set((state) => {
          if (state.passageKeys.includes(key)) return state;
          if (state.passageKeys.length >= MAX_COMPARISON) return state;
          return { passageKeys: [...state.passageKeys, key] };
        }),

      remove: (key) => set((state) => ({ passageKeys: state.passageKeys.filter((k) => k !== key) })),

      toggle: (passage) => {
        const { passageKeys, add, remove } = get();
        if (passageKeys.includes(passage.passageKey)) remove(passage.passageKey);
        else add(passage);
      },

      clear: () => set({ passageKeys: [] }),

      reorder: (from, to) =>
        set((state) => {
          const next = [...state.passageKeys];
          const [moved] = next.splice(from, 1);
          next.splice(to, 0, moved);
          return { passageKeys: next };
        }),

      has: (key) => get().passageKeys.includes(key),
    }),
    { name: 'ilm-comparison' }
  )
);

/** Last search, so the results page can be restored on navigation. */
interface SearchState {
  query: string;
  response: SearchResponse | null;
  activeTexts: TextId[];
  recent: string[];
  setQuery: (query: string) => void;
  setResponse: (response: SearchResponse | null) => void;
  /** Restore the corpus filter from a shared link, without ever emptying it. */
  setActiveTexts: (texts: TextId[]) => void;
  toggleText: (textId: TextId) => void;
  /**
   * Return to every text in one action.
   *
   * Narrowing is a mode the reader enters and has to be able to leave, and the way
   * out used to be clicking each pill back. This is what "search all eleven texts"
   * calls, so it is one call.
   */
  allTexts: () => void;
  clear: () => void;
  remember: (query: string) => void;
  clearRecent: () => void;
}

export function partializeSearchState(state: SearchState) {
  return {
    activeTexts: state.activeTexts,
    recent: state.recent,
  };
}

export function migrateSearchState(persisted: unknown) {
  const old = (persisted ?? {}) as Partial<SearchState>;
  const prev = Array.isArray(old.activeTexts) ? old.activeTexts : [];
  const wasLegacyAll = isLegacyAll(prev);
  return {
    activeTexts: prev.length > 0 && !wasLegacyAll ? prev : ALL_TEXTS,
    recent: Array.isArray(old.recent) ? old.recent : [],
  };
}

export const useSearchStore = create<SearchState>()(
  persist(
    (set) => ({
      query: '',
      response: null,
      activeTexts: ALL_TEXTS,
      recent: [],

      setQuery: (query) => set({ query }),
      setResponse: (response) => set({ response }),
      setActiveTexts: (texts) => set({ activeTexts: texts.length ? texts : ALL_TEXTS }),

      allTexts: () => set({ activeTexts: ALL_TEXTS }),
      toggleText: (textId) =>
        set((state) => {
          const next = state.activeTexts.includes(textId)
            ? state.activeTexts.filter((t) => t !== textId)
            : [...state.activeTexts, textId];
          // Never let the filter empty out, or the UI looks broken.
          return { activeTexts: next.length > 0 ? next : state.activeTexts };
        }),

      clear: () => set({ response: null, query: '' }),

      remember: (query) =>
        set((state) => ({
          recent: [query, ...state.recent.filter((q) => q !== query)].slice(0, 12),
        })),

      clearRecent: () => set({ recent: [] }),
    }),
    {
      name: 'ilm-search',
      version: 3,
      // Only persist user preferences and recent search history — never the
      // active query/response, so opening `/` always starts on the landing page
      // instead of trapping the reader on a stale previous search.
      partialize: partializeSearchState,
      migrate: migrateSearchState,
    }
  )
);

/** Recommendation weights, kept in sync with the API per user. */
interface SettingsState {
  weights: RecommendationWeights;
  setWeights: (weights: Partial<RecommendationWeights>) => void;
  resetWeights: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      weights: DEFAULT_WEIGHTS,
      setWeights: (weights) => set((state) => ({ weights: { ...state.weights, ...weights } })),
      resetWeights: () => set({ weights: DEFAULT_WEIGHTS }),
    }),
    { name: 'ilm-settings' }
  )
);

/** Light/dark, applied to <html> by the theme provider. */
type ThemeMode = 'light' | 'dark' | 'system';

interface UiState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  comparisonOpen: boolean;
  setComparisonOpen: (open: boolean) => void;
  railCollapsed: boolean;
  toggleRail: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: 'system',
      setTheme: (theme) => set({ theme }),
      comparisonOpen: false,
      setComparisonOpen: (comparisonOpen) => set({ comparisonOpen }),
      // Persisted because the rail is the one piece of layout a reader sets once
      // and expects to stay set, including across reloads.
      railCollapsed: false,
      toggleRail: () => set((state) => ({ railCollapsed: !state.railCollapsed })),
    }),
    { name: 'ilm-ui' }
  )
);

export { ALL_TEXTS, DEFAULT_WEIGHTS };

/**
 * The library: passages this reader kept.
 *
 * **Not** persisted to localStorage, unlike everything else in this file, and the
 * difference is the point. The other stores are device-local because they are
 * preferences and scratch state — clearing them costs a click. The library is a
 * record of what someone found, and the server is the only copy. A local mirror
 * would drift from it and then contradict it, which is worse than having no mirror
 * at all.
 *
 * So this store holds keys and a loading flag and re-fetches on mount. The
 * identity is an anonymous cookie the API mints on first contact, so a reader who
 * has never saved anything still gets a library, and one that is empty.
 */
interface LibraryState {
  keys: string[];
  loaded: boolean;
  saving: string | null;
  load: () => Promise<void>;
  toggle: (passageKey: string) => Promise<boolean>;
  has: (passageKey: string) => boolean;
}

/**
 * One library load per page.
 *
 * Every SaveButton mounts at once and sees `loaded === false`, so without this
 * they each fired their own `/api/library/keys` request: a search page with
 * forty result cards made forty identical calls. The promise is module-level
 * rather than store state because it is an implementation detail of loading,
 * not something the UI reads.
 */
let libraryLoad: Promise<void> | null = null;

export const useLibraryStore = create<LibraryState>()((set, get) => ({
  keys: [],
  loaded: false,
  saving: null,

  load: async () => {
    if (get().loaded) return;
    if (libraryLoad) return libraryLoad;
    // A failed load is not an error state: the reader can still use the app, and
    // a save button that shows "unavailable" is worse than one that quietly
    // re-tries. `loaded` stays true so the UI does not spin forever.
    libraryLoad = (async () => {
      try {
        const { keys } = await api.libraryKeys();
        set({ keys, loaded: true });
      } catch {
        set({ loaded: true });
      } finally {
        libraryLoad = null;
      }
    })();
    return libraryLoad;
  },

  toggle: async (passageKey) => {
    const saved = get().keys.includes(passageKey);
    // Optimistic: the button flips immediately and rolls back if the request
    // fails. A save is cheap and usually succeeds, and a button that takes a
    // round trip to acknowledge feels broken.
    set((state) => ({
      saving: passageKey,
      keys: saved ? state.keys.filter((k) => k !== passageKey) : [passageKey, ...state.keys],
    }));

    try {
      if (saved) {
        await api.unsavePassage(passageKey);
        return false;
      }
      await api.savePassage(passageKey);
      return true;
    } catch {
      set((state) => ({ keys: saved ? [passageKey, ...state.keys] : state.keys.filter((k) => k !== passageKey) }));
      return saved;
    } finally {
      set({ saving: null });
    }
  },

  has: (passageKey) => get().keys.includes(passageKey),
}));

const ACTIVE_JOURNEY_KEY = 'ilm-active-journey';

function readStoredActiveJourney(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_JOURNEY_KEY);
  } catch {
    return null;
  }
}

function writeStoredActiveJourney(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(ACTIVE_JOURNEY_KEY, id);
    else window.localStorage.removeItem(ACTIVE_JOURNEY_KEY);
  } catch {
    // Storage unavailable (private mode, quota); harmless.
  }
}

interface JourneysState {
  journeys: JourneySummary[];
  loaded: boolean;
  loading: boolean;
  activeJourneyId: string | null;
  load: (force?: boolean) => Promise<void>;
  setActiveJourney: (id: string | null) => void;
  create: (
    name: string,
    description?: string,
    initialKeys?: string[],
    notes?: Record<string, string | null>
  ) => Promise<JourneySummary>;
  togglePassage: (journeyId: string, passageKey: string) => Promise<boolean>;
  addBatch: (
    journeyId: string,
    passageKeys: string[],
    notes?: Record<string, string | null>
  ) => Promise<{ added: string[]; skipped: number }>;
  removeJourney: (journeyId: string) => Promise<void>;
  hasPassage: (passageKey: string) => boolean;
}

export const useJourneysStore = create<JourneysState>()((set, get) => ({
  journeys: [],
  loaded: false,
  loading: false,
  activeJourneyId: readStoredActiveJourney(),

  load: async (force = false) => {
    const state = get();
    if (!force && (state.loaded || state.loading)) return;
    set({ loading: true });
    try {
      const { journeys } = await api.journeys();
      const storedActive = get().activeJourneyId ?? readStoredActiveJourney();
      const validActive =
        storedActive && journeys.some((j) => j.id === storedActive)
          ? storedActive
          : journeys[0]?.id ?? null;
      writeStoredActiveJourney(validActive);
      set({ journeys, loaded: true, loading: false, activeJourneyId: validActive });
    } catch {
      set({ loaded: true, loading: false });
    }
  },

  setActiveJourney: (id) => {
    writeStoredActiveJourney(id);
    set({ activeJourneyId: id });
  },

  create: async (name, description, initialKeys, notes) => {
    const { journey } = await api.createJourney(name, description);
    let finalJourney: JourneySummary = { ...journey, nodeKeys: journey.nodeKeys ?? [] };
    if (initialKeys && initialKeys.length > 0) {
      const batch = await api.addJourneyNodesBatch(journey.id, initialKeys, notes);
      finalJourney = {
        ...finalJourney,
        nodeKeys: batch.added,
        nodeCount: batch.added.length,
      };
    }
    writeStoredActiveJourney(finalJourney.id);
    set((state) => ({
      journeys: [finalJourney, ...state.journeys.filter((j) => j.id !== finalJourney.id)],
      loaded: true,
      activeJourneyId: finalJourney.id,
    }));
    return finalJourney;
  },

  togglePassage: async (journeyId, passageKey) => {
    const target = get().journeys.find((j) => j.id === journeyId);
    const alreadyIn = Boolean(target?.nodeKeys?.includes(passageKey));
    writeStoredActiveJourney(journeyId);

    // Optimistic update
    set((state) => ({
      activeJourneyId: journeyId,
      journeys: state.journeys.map((j) => {
        if (j.id !== journeyId) return j;
        const nextKeys = alreadyIn
          ? (j.nodeKeys ?? []).filter((k) => k !== passageKey)
          : [...(j.nodeKeys ?? []), passageKey];
        return { ...j, nodeKeys: nextKeys, nodeCount: nextKeys.length };
      }),
    }));

    try {
      if (alreadyIn) {
        await api.removeJourneyNode(journeyId, passageKey);
        return false;
      }
      await api.addJourneyNode(journeyId, passageKey);
      return true;
    } catch (error) {
      // Rollback on failure
      set((state) => ({
        journeys: state.journeys.map((j) => {
          if (j.id !== journeyId) return j;
          const reverted = alreadyIn
            ? [...(j.nodeKeys ?? []), passageKey]
            : (j.nodeKeys ?? []).filter((k) => k !== passageKey);
          return { ...j, nodeKeys: reverted, nodeCount: reverted.length };
        }),
      }));
      throw error;
    }
  },

  addBatch: async (journeyId, passageKeys, notes) => {
    const res = await api.addJourneyNodesBatch(journeyId, passageKeys, notes);
    writeStoredActiveJourney(journeyId);
    set((state) => ({
      activeJourneyId: journeyId,
      journeys: state.journeys.map((j) => {
        if (j.id !== journeyId) return j;
        const merged = [...new Set([...(j.nodeKeys ?? []), ...res.added])];
        return { ...j, nodeKeys: merged, nodeCount: merged.length };
      }),
    }));
    return res;
  },

  removeJourney: async (journeyId) => {
    await api.deleteJourney(journeyId);
    set((state) => {
      const remaining = state.journeys.filter((j) => j.id !== journeyId);
      const nextActive =
        state.activeJourneyId === journeyId ? remaining[0]?.id ?? null : state.activeJourneyId;
      writeStoredActiveJourney(nextActive);
      return { journeys: remaining, activeJourneyId: nextActive };
    });
  },

  hasPassage: (passageKey) =>
    get().journeys.some((j) => (j.nodeKeys ?? []).includes(passageKey)),
}));

/* ============================================================================
   Gamified Journey Progress (device-local for instant <1ms feedback)
   ============================================================================ */

import {
  XP_REWARDS,
  computeNextStreak,
  evaluateUnlockedBadges,
  type BadgeId,
} from '@/lib/journey-gamification';

export interface JourneyWalkProgress {
  completedKeys: string[];
  checkedKeys: string[];
  completedAt?: string;
}

export interface GamificationEventResult {
  xpGained: number;
  newBadges: BadgeId[];
  journeyJustCompleted: boolean;
}

interface GamificationState {
  gamifiedMode: boolean;
  xp: number;
  streakDays: number;
  lastActiveDate: string | null;
  corporaExplored: TextId[];
  visitedPassageKeys: string[];
  notedPassageKeys: string[];
  checksCompleted: number;
  journeysCompleted: string[];
  journeyProgress: Record<string, JourneyWalkProgress>;
  unlockedBadges: BadgeId[];

  setGamifiedMode: (enabled: boolean) => void;
  recordStopVisited: (
    journeyId: string,
    passageKey: string,
    textId: TextId,
    totalStops: number
  ) => GamificationEventResult;
  recordDiscoveryCheck: (
    journeyId: string,
    passageKey: string,
    correct: boolean
  ) => GamificationEventResult;
  recordTakeawayNote: (passageKey: string) => GamificationEventResult;
  resetProgress: () => void;
}

const INITIAL_GAMIFICATION_PROGRESS = {
  xp: 0,
  streakDays: 0,
  lastActiveDate: null as string | null,
  corporaExplored: [] as TextId[],
  visitedPassageKeys: [] as string[],
  notedPassageKeys: [] as string[],
  checksCompleted: 0,
  journeysCompleted: [] as string[],
  journeyProgress: {} as Record<string, JourneyWalkProgress>,
  unlockedBadges: [] as BadgeId[],
};

export const useGamificationStore = create<GamificationState>()(
  persist(
    (set, get) => ({
      gamifiedMode: true,
      ...INITIAL_GAMIFICATION_PROGRESS,

      setGamifiedMode: (gamifiedMode) => set({ gamifiedMode }),

      recordStopVisited: (journeyId, passageKey, textId, totalStops) => {
        const state = get();
        const existing = state.journeyProgress[journeyId] ?? { completedKeys: [], checkedKeys: [] };
        const alreadyInJourney = existing.completedKeys.includes(passageKey);
        const nextCompletedKeys = alreadyInJourney
          ? existing.completedKeys
          : [...existing.completedKeys, passageKey];

        const nextVisited = state.visitedPassageKeys.includes(passageKey)
          ? state.visitedPassageKeys
          : [...state.visitedPassageKeys, passageKey];
        const nextCorpora = state.corporaExplored.includes(textId)
          ? state.corporaExplored
          : [...state.corporaExplored, textId];

        const journeyJustCompleted =
          totalStops > 0 &&
          nextCompletedKeys.length >= totalStops &&
          !state.journeysCompleted.includes(journeyId);

        const nextJourneysCompleted = journeyJustCompleted
          ? [...state.journeysCompleted, journeyId]
          : state.journeysCompleted;

        let xpGained = 0;
        if (!alreadyInJourney) xpGained += XP_REWARDS.visitStop;
        if (journeyJustCompleted) xpGained += XP_REWARDS.completeJourney;

        const { streakDays, lastActiveDate } = computeNextStreak(state.lastActiveDate, state.streakDays);

        const newBadges = evaluateUnlockedBadges(
          {
            totalStopsVisited: nextVisited.length,
            corporaCount: nextCorpora.length,
            checksCompleted: state.checksCompleted,
            notesWritten: state.notedPassageKeys.length,
            journeysCompleted: nextJourneysCompleted.length,
            streakDays,
          },
          state.unlockedBadges
        );

        set({
          xp: state.xp + xpGained,
          streakDays,
          lastActiveDate,
          corporaExplored: nextCorpora,
          visitedPassageKeys: nextVisited,
          journeysCompleted: nextJourneysCompleted,
          unlockedBadges: [...state.unlockedBadges, ...newBadges],
          journeyProgress: {
            ...state.journeyProgress,
            [journeyId]: {
              ...existing,
              completedKeys: nextCompletedKeys,
              completedAt: journeyJustCompleted ? new Date().toISOString() : existing.completedAt,
            },
          },
        });

        return { xpGained, newBadges, journeyJustCompleted };
      },

      recordDiscoveryCheck: (journeyId, passageKey, correct) => {
        const state = get();
        const existing = state.journeyProgress[journeyId] ?? { completedKeys: [], checkedKeys: [] };
        if (existing.checkedKeys.includes(passageKey) || !correct) {
          return { xpGained: 0, newBadges: [], journeyJustCompleted: false };
        }

        const nextCheckedKeys = [...existing.checkedKeys, passageKey];
        const nextChecks = state.checksCompleted + 1;
        const { streakDays, lastActiveDate } = computeNextStreak(state.lastActiveDate, state.streakDays);

        const newBadges = evaluateUnlockedBadges(
          {
            totalStopsVisited: state.visitedPassageKeys.length,
            corporaCount: state.corporaExplored.length,
            checksCompleted: nextChecks,
            notesWritten: state.notedPassageKeys.length,
            journeysCompleted: state.journeysCompleted.length,
            streakDays,
          },
          state.unlockedBadges
        );

        set({
          xp: state.xp + XP_REWARDS.discoveryCheck,
          streakDays,
          lastActiveDate,
          checksCompleted: nextChecks,
          unlockedBadges: [...state.unlockedBadges, ...newBadges],
          journeyProgress: {
            ...state.journeyProgress,
            [journeyId]: {
              ...existing,
              checkedKeys: nextCheckedKeys,
            },
          },
        });

        return { xpGained: XP_REWARDS.discoveryCheck, newBadges, journeyJustCompleted: false };
      },

      recordTakeawayNote: (passageKey) => {
        const state = get();
        if (state.notedPassageKeys.includes(passageKey)) {
          return { xpGained: 0, newBadges: [], journeyJustCompleted: false };
        }

        const nextNoted = [...state.notedPassageKeys, passageKey];
        const { streakDays, lastActiveDate } = computeNextStreak(state.lastActiveDate, state.streakDays);

        const newBadges = evaluateUnlockedBadges(
          {
            totalStopsVisited: state.visitedPassageKeys.length,
            corporaCount: state.corporaExplored.length,
            checksCompleted: state.checksCompleted,
            notesWritten: nextNoted.length,
            journeysCompleted: state.journeysCompleted.length,
            streakDays,
          },
          state.unlockedBadges
        );

        set({
          xp: state.xp + XP_REWARDS.takeawayNote,
          streakDays,
          lastActiveDate,
          notedPassageKeys: nextNoted,
          unlockedBadges: [...state.unlockedBadges, ...newBadges],
        });

        return { xpGained: XP_REWARDS.takeawayNote, newBadges, journeyJustCompleted: false };
      },

      resetProgress: () => set((state) => ({ gamifiedMode: state.gamifiedMode, ...INITIAL_GAMIFICATION_PROGRESS })),
    }),
    { name: 'ilm-gamification', version: 1 }
  )
);
