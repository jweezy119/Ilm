import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage } from '@ilm/shared';

const recordJevFeatureUsage = vi.hoisted(() => vi.fn(async (_input: unknown) => undefined));

vi.mock('../src/services/usage-ledger', () => ({
  recordJevFeatureUsage,
}));

import { setJevJudge, resetJevJudge, type JevJudge } from '../src/services/typesafe-client';

function stubJudge(): JevJudge {
  return {
    id: 'jev',
    label: 'stub',
    available: true,
    reason: 'stub',
    async ask(_state, questions) {
      return {
        answers: Object.fromEntries(
          questions.map((question) => [
            question.id,
            { value: 0.8, probabilities: {}, confidence: 0.9 },
          ]),
        ),
        source: 'jev',
        usage: { inputTokens: 11, outputTokens: 3, costCents: 7, latencyMs: 9 },
      };
    },
    async verify() {
      return { model: 'stub' };
    },
  };
}

function passage(textId: Passage['textId'], index: number): Passage {
  return {
    id: `p${index}`,
    passageKey: `${textId}:1:${index}`,
    textId,
    book: 'test',
    chapter: 1,
    verse: index,
    translation: `Test passage ${index}`,
    themes: ['test'],
    originalText: null,
  } as unknown as Passage;
}

describe('recommendation Jev fan-out feature tagging', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RECOMMEND_JEV_CHUNK = '4';
    setJevJudge(stubJudge());
  });

  afterEach(() => {
    resetJevJudge();
    delete process.env.RECOMMEND_JEV_CHUNK;
  });

  it('tags all three chunked recommendation calls with recommendations and usage', async () => {
    vi.resetModules();
    const client = await import('../src/services/typesafe-client');
    const { scoreCandidates } = await import('../src/services/typesafe');
    client.setJevJudge(stubJudge());
    const source = passage('nt', 0);
    const candidates = Array.from({ length: 12 }, (_, index) => passage('quran', index + 1));

    const results = await scoreCandidates(source, candidates, {} as never);

    expect(results).toHaveLength(12);
    expect(recordJevFeatureUsage).toHaveBeenCalledTimes(3);
    for (const call of recordJevFeatureUsage.mock.calls) {
      const input = call[0] as {
        feature: string;
        outcome: string;
        inputTokens: number;
        outputTokens: number;
        costCents: number;
        latencyMs: number;
      };
      expect(input.feature).toBe('recommendations');
      expect(input.outcome).toBe('success');
      expect(input.inputTokens).toBe(11);
      expect(input.outputTokens).toBe(3);
      expect(input.costCents).toBe(7);
      expect(input.latencyMs).toBe(9);
    }
  });
});