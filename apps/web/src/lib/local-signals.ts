/**
 * Local preference signals (Phase 3.2) — private, bounded, clearable.
 *
 * Records the reader's own click/save/compare taps on this device only.
 * Never sent to the server or ops, never alters source/verdict labels, and
 * applied only to on-device (derived) local-search results as a bounded
 * boost with an anti-echo-chamber diversity deferral.
 */

import { TEXT_TRADITION_ID } from '@ilm/shared/constants';
import { normalizeQueryKey } from './query-normalize';

export const LOCAL_SIGNALS_KEY = 'ilm-local-signals-v1';
export const MAX_LOCAL_SIGNAL_BOOST = 0.08;
const MAX_ENTRIES = 200;
const TTL_MS = 90 * 24 * 60 * 60 * 1000;

export type LocalSignalAction = 'click' | 'save' | 'compare';
const ACTION_WEIGHTS: Record<LocalSignalAction, number> = { click: 1, save: 2, compare: 1.5 };

interface SignalEntry {
  weight: number;
  lastAt: number;
}

type SignalStore = Record<string, SignalEntry>;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function prune(store: SignalStore): SignalStore {
  const now = Date.now();
  const live = Object.entries(store).filter(([, e]) => now - e.lastAt <= TTL_MS);
  live.sort((a, b) => b[1].lastAt - a[1].lastAt);
  return Object.fromEntries(live.slice(0, MAX_ENTRIES));
}

function readStore(): SignalStore {
  const s = storage();
  if (!s) return {};
  try {
    const raw = s.getItem(LOCAL_SIGNALS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SignalStore;
    return parsed && typeof parsed === 'object' ? prune(parsed) : {};
  } catch {
    return {};
  }
}

function writeStore(store: SignalStore): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(LOCAL_SIGNALS_KEY, JSON.stringify(prune(store)));
  } catch {
    // Quota/private mode: signals are an optimisation, never a requirement.
  }
}

export function signalKey(query: string, passageKey: string): string {
  return `${normalizeQueryKey(query)}|${passageKey.trim()}`;
}

/** Log-damped bounded boost for a weighted local signal count. */
export function boostForCount(weight: number): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  const factor = 1 - 1 / (1 + Math.log1p(weight) / 2);
  return Math.max(0, Math.min(MAX_LOCAL_SIGNAL_BOOST, MAX_LOCAL_SIGNAL_BOOST * factor));
}

export function recordLocalSignal(query: string, passageKey: string, action: LocalSignalAction): void {
  const q = query.trim();
  const key = passageKey.trim();
  if (q.length < 2 || !key) return;
  const store = readStore();
  const k = signalKey(q, key);
  const prev = store[k];
  store[k] = {
    weight: (prev?.weight ?? 0) + (ACTION_WEIGHTS[action] ?? 1),
    lastAt: Date.now(),
  };
  writeStore(store);
}

export function getLocalBoost(query: string, passageKey: string): number {
  const entry = readStore()[signalKey(query, passageKey)];
  return entry ? boostForCount(entry.weight) : 0;
}

export function clearLocalSignals(): void {
  const s = storage();
  try {
    s?.removeItem(LOCAL_SIGNALS_KEY);
  } catch {
    // Ignore.
  }
}

export interface LocallyBoostable {
  passageKey: string;
  textId: string;
  score: number;
}

/**
 * Apply bounded local boosts, re-sort, then defer (never drop) excess results
 * from one tradition — the anti-echo-chamber guard. Scores stay <= 0.99 and
 * the item count is unchanged.
 */
export function applyLocalPreferenceBoost<T extends LocallyBoostable>(
  items: readonly T[],
  query: string,
  boostOf: (passageKey: string) => number = (passageKey) => getLocalBoost(query, passageKey),
  maxPerTradition = 8
): T[] {
  const boosted = items.map((item) => {
    const boost = Math.max(0, Math.min(MAX_LOCAL_SIGNAL_BOOST, boostOf(item.passageKey) || 0));
    const score = Math.min(0.99, item.score + (1 - item.score) * boost);
    return score === item.score ? item : { ...item, score };
  });
  const sorted = boosted
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.score - a.item.score || a.index - b.index)
    .map(({ item }) => item);

  const counts = new Map<string, number>();
  const lead: T[] = [];
  const deferred: T[] = [];
  for (const item of sorted) {
    const tradition = TEXT_TRADITION_ID[item.textId as keyof typeof TEXT_TRADITION_ID] ?? item.textId;
    const seen = counts.get(tradition) ?? 0;
    if (seen < maxPerTradition) {
      counts.set(tradition, seen + 1);
      lead.push(item);
    } else {
      deferred.push(item);
    }
  }
  return [...lead, ...deferred];
}
