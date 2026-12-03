import { describe, expect, it } from 'vitest';
import {
  MAX_SIGNAL_BOOST,
  applyBrainBoost,
  canonicalizePair,
  computeSignalBoost,
  normalizeBrainQuery,
} from '../src/services/brain';

describe('Central Brain (zero-prose learning invariants)', () => {
  it('normalizes queries consistently across punctuation and whitespace', () => {
    expect(normalizeBrainQuery('  Forgiveness   of Enemies?! ')).toBe('forgiveness of enemies');
    expect(normalizeBrainQuery('What about charity...')).toBe('what about charity');
    expect(normalizeBrainQuery('   ')).toBe('');
  });

  it('canonicalizes undirected passage pairs and rejects self-pairs', () => {
    expect(canonicalizePair('quran:2:1:255', 'nt:john:3:16')).toEqual(['nt:john:3:16', 'quran:2:1:255']);
    expect(canonicalizePair('nt:john:3:16', 'quran:2:1:255')).toEqual(['nt:john:3:16', 'quran:2:1:255']);
    expect(canonicalizePair('quran:2:1:255', 'quran:2:1:255')).toBeNull();
    expect(canonicalizePair('', 'quran:2:1:255')).toBeNull();
  });

  it('keeps signal boost monotonic and strictly bounded <= MAX_SIGNAL_BOOST', () => {
    expect(computeSignalBoost({ clickCount: 0, saveCount: 0, compareCount: 0 })).toBe(0);

    const b1 = computeSignalBoost({ clickCount: 1, saveCount: 0, compareCount: 0 });
    const b2 = computeSignalBoost({ clickCount: 5, saveCount: 2, compareCount: 1 });
    const bHuge = computeSignalBoost({ clickCount: 1_000_000, saveCount: 1_000_000, compareCount: 1_000_000 });

    expect(b1).toBeGreaterThan(0);
    expect(b2).toBeGreaterThan(b1);
    expect(bHuge).toBeLessThanOrEqual(MAX_SIGNAL_BOOST);
  });

  it('never overrides an unaddressed corpus verdict', () => {
    const base = 0.25;
    expect(applyBrainBoost(base, MAX_SIGNAL_BOOST, 'unaddressed')).toBe(base);
  });

  it('blends boosts without saturating scores to 1.00 and preserves ordering', () => {
    const a = applyBrainBoost(0.95, MAX_SIGNAL_BOOST, 'addressed');
    const b = applyBrainBoost(0.90, MAX_SIGNAL_BOOST, 'addressed');
    expect(a).toBeLessThan(1.0);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(0.90);

    expect(applyBrainBoost(0, MAX_SIGNAL_BOOST, 'addressed')).toBe(0);
    expect(applyBrainBoost(0.5, 0, 'addressed')).toBe(0.5);
  });
});
