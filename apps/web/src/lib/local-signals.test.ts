import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyLocalPreferenceBoost,
  boostForCount,
  clearLocalSignals,
  getLocalBoost,
  MAX_LOCAL_SIGNAL_BOOST,
  recordLocalSignal,
} from './local-signals';

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  return store;
}

beforeEach(() => stubStorage());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('boostForCount', () => {
  it('is bounded by MAX_LOCAL_SIGNAL_BOOST and monotonic', () => {
    expect(boostForCount(0)).toBe(0);
    expect(boostForCount(-1)).toBe(0);
    expect(boostForCount(1)).toBeGreaterThan(0);
    expect(boostForCount(1)).toBeLessThan(boostForCount(100));
    expect(boostForCount(1e9)).toBeLessThanOrEqual(MAX_LOCAL_SIGNAL_BOOST);
  });
});

describe('record/get/clear', () => {
  it('round-trips a tap, case/whitespace-insensitively', () => {
    recordLocalSignal('Mercy', 'quran:1:1:1', 'click');
    expect(getLocalBoost('mercy', 'quran:1:1:1')).toBeGreaterThan(0);
    expect(getLocalBoost('  MERCY ', 'quran:1:1:1')).toBe(getLocalBoost('mercy', 'quran:1:1:1'));
    expect(getLocalBoost('mercy', 'quran:1:1:2')).toBe(0);
    expect(getLocalBoost('grace', 'quran:1:1:1')).toBe(0);
  });

  it('clear removes all local preferences', () => {
    recordLocalSignal('mercy', 'quran:1:1:1', 'save');
    clearLocalSignals();
    expect(getLocalBoost('mercy', 'quran:1:1:1')).toBe(0);
  });

  it('ignores malformed taps', () => {
    recordLocalSignal('x', 'quran:1:1:1', 'click');
    recordLocalSignal('mercy', '', 'click');
    expect(getLocalBoost('mercy', 'quran:1:1:1')).toBe(0);
  });
});

describe('applyLocalPreferenceBoost', () => {
  const item = (passageKey: string, textId: string, score: number) => ({ passageKey, textId, score });

  it('never exceeds 0.99, preserves length, and lifts signalled passages', () => {
    const items = [item('a', 'bukhari', 0.99), item('b', 'bukhari', 0.5)];
    const out = applyLocalPreferenceBoost(items, 'mercy', (k) => (k === 'b' ? MAX_LOCAL_SIGNAL_BOOST : 0));
    expect(out).toHaveLength(2);
    expect(Math.max(...out.map((i) => i.score))).toBeLessThanOrEqual(0.99);
    expect(out[0].passageKey).toBe('a');
  });

  it('defers excess same-tradition results without dropping them', () => {
    const items = Array.from({ length: 10 }, (_, i) => item(`b${i}`, 'bukhari', 0.9 - i * 0.01));
    items.push(item('n1', 'nt', 0.1));
    const out = applyLocalPreferenceBoost(items, 'mercy', () => 0, 8);
    expect(out).toHaveLength(11);
    expect(out.map((i) => i.passageKey).slice(0, 9)).toContain('n1');
  });
});
