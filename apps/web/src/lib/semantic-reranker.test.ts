import { describe, expect, it } from 'vitest';
import { blendSemanticScores, pickSemanticDevice, rerankHitsSemantic } from '@/workers/semantic-reranker';

describe('rerankHitsSemantic embedding cache', () => {
  it('embeds each passage once per worker session; repeat passes only the query', async () => {
    const calls: number[] = [];
    const fakeEmbed = async (texts: string[]) => {
      calls.push(texts.length);
      return texts.map(() => [1, 0, 0]);
    };
    const hits = [
      { passageKey: 'a:1', textId: 'quran', translation: 'alpha', score: 0.9 },
      { passageKey: 'b:1', textId: 'quran', translation: 'beta', score: 0.8 },
      { passageKey: 'c:1', textId: 'quran', translation: 'gamma', score: 0.7 },
    ];
    await rerankHitsSemantic('mercy', hits, fakeEmbed);
    await rerankHitsSemantic('grace', hits, fakeEmbed);
    expect(calls).toEqual([4, 1]);
  });
});
import { hasSemanticCapability } from './local-sqlite';

describe('blendSemanticScores (pure)', () => {
  const hit = (passageKey: string, score: number) => ({ passageKey, translation: passageKey, score, textId: 'quran' });

  it('reorders by blended score, stays <=0.99, preserves length', () => {
    const hits = [hit('a', 0.9), hit('b', 0.8)];
    const out = blendSemanticScores(hits, [0, 1]);
    expect(out).toHaveLength(2);
    expect(out[0].passageKey).toBe('b');
    expect(Math.max(...out.map((h) => h.score))).toBeLessThanOrEqual(0.99);
  });

  it('zero similarity discounts but never zeroes a hit', () => {
    const [out] = blendSemanticScores([hit('a', 0.5)], [0]);
    expect(out.score).toBeGreaterThan(0);
    expect(out.score).toBeLessThan(0.5);
  });

  it('missing sims default to the discounted score, stable order', () => {
    const out = blendSemanticScores([hit('a', 0.5), hit('b', 0.5)], []);
    expect(out.map((h) => h.passageKey)).toEqual(['a', 'b']);
  });
});

describe('pickSemanticDevice', () => {
  it('uses webgpu only with a probed adapter, wasm otherwise', () => {
    expect(pickSemanticDevice(true)).toBe('webgpu');
    expect(pickSemanticDevice(false)).toBe('wasm');
  });
});

describe('hasSemanticCapability', () => {
  it('accepts WebGPU-capable navigators', () => {
    expect(hasSemanticCapability({ gpu: {} })).toBe(true);
  });

  it('does not throw without a navigator', () => {
    expect(() => hasSemanticCapability(undefined)).not.toThrow();
  });
});
