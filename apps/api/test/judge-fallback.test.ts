import { afterEach, describe, expect, it } from 'vitest';
import type { EntryType, JevAnswer, JevQuestion, JevVerdict, JevJudge } from '../src/services/typesafe-client';
import {
  JevFirstJudge,
  LayaFirstNoEscalateJudge,
  JevProviderError,
  JevBudgetExhaustedError,
  ChainedJudge,
  setJevJudge,
  pruneLayaQuestions,
} from '../src/services/typesafe-client';
import { JevBusyError } from '../src/services/jev-gate';
import { LayaJudge } from '../src/services/laya-judge';
import { askJev } from '../src/services/typesafe';
import { highRigorRequested } from '../src/services/weigh';

const state = { input: 'mercy', passages: [] } as unknown as EntryType;

function makeQuestions(count = 21): JevQuestion[] {
  const questions: JevQuestion[] = [];
  for (const text of ['a', 'b', 'c']) {
    questions.push({ kind: 'noul', id: `gate_${text}`, instructions: { question: `gate ${text}`, input: 'mercy', passages: [] } as never });
    for (let i = 0; i < 6; i += 1) {
      questions.push({ kind: 'score', id: `s_${text}_${i}`, instructions: { question: `stance ${i}`, input: 'mercy', passages: [] } as never, criteria: ['supports', 'contradicts'] });
    }
  }
  return questions.slice(0, count);
}

function makeGateHeavyQuestions(): JevQuestion[] {
  const questions: JevQuestion[] = [];
  for (let text = 0; text < 11; text += 1) {
    questions.push({ kind: 'noul', id: `gate_t${text}`, instructions: {} as never });
    for (let i = 0; i < 6; i += 1) {
      questions.push({
        kind: 'choice',
        id: `s_t${text}_${i}`,
        instructions: {} as never,
        criteria: ['supports', 'contradicts'] as never,
      });
    }
  }
  return questions;
}

function answers(questions: JevQuestion[]): Record<string, JevVerdict['answers'][string]> {
  return Object.fromEntries(questions.map((question) => [question.id, { value: 0.5, probabilities: {}, confidence: 0.9 }]));
}

function fakeJudge(
  id: JevJudge['id'],
  behavior: (questions: JevQuestion[], options?: { fallbackTimeoutMs?: number }) => Promise<JevVerdict | Record<string, JevAnswer>> | JevVerdict | Record<string, JevAnswer>,
  label = id
): JevJudge & { calls: Array<{ questions: JevQuestion[]; options?: { fallbackTimeoutMs?: number } }> } {
  const calls: Array<{ questions: JevQuestion[]; options?: { fallbackTimeoutMs?: number } }> = [];
  return {
    id,
    label,
    available: true,
    reason: 'fake',
    async ask(_state, questions, options) {
      calls.push({ questions, options });
      const result = await behavior(questions, options);
      return ('answers' in result ? result : { answers: result, source: id }) as JevVerdict;
    },
    async verify() {
      return { model: 'fake' };
    },
    calls,
  };
}

afterEach(() => {
  setJevJudge(null);
});

describe('Jev-first interactive fallback', () => {
  it('returns 429-shaped busy without spending Laya', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevBusyError();
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    await expect(askJev(state, makeQuestions(), 'weigh', { publicSource: true })).rejects.toMatchObject({
      statusCode: 429,
      code: 'JEV_BUSY',
      retryAfterSeconds: 1,
    });
    expect(laya.calls).toHaveLength(0);
  });

  it('clears a prior budget fallback after a successful Jev call', async () => {
    let fail = true;
    const jev = fakeJudge('jev', (questions) => {
      if (fail) throw new JevBudgetExhaustedError();
      return answers(questions);
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    const chain = new ChainedJudge([new JevFirstJudge(jev, laya)]);

    await chain.ask(state, makeQuestions(1), {});
    const telemetry = chain.telemetry[0]?.telemetry as { lastFallbackReason?: string } | undefined;
    expect(telemetry?.lastFallbackReason).toBe('budget');

    fail = false;
    const result = await chain.ask(state, makeQuestions(1), {});
    expect(result?.source).toBe('jev');
    const telemetryAfter = chain.telemetry[0]?.telemetry as { lastFallbackReason?: string } | undefined;
    expect(telemetryAfter?.lastFallbackReason).toBeUndefined();
  });

  it('does not fall through to Laya when weigh disables budget fallback', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevBudgetExhaustedError('Jev budget reached');
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    const result = await askJev(state, makeQuestions(), 'weigh', {
      publicSource: true,
      budgetFallback: false,
      fallbackTimeoutMs: 1500,
    });

    expect(result).toBeNull();
    expect(laya.calls).toHaveLength(0);
  });

  it('uses a 1.5s bounded Laya timeout on a provider error while budget remains', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevProviderError('Jev provider request failed', new Error('500'));
    });
    const laya = fakeJudge('laya', (questions, options) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    const result = await askJev(state, makeQuestions(), 'weigh', {
      publicSource: true,
      budgetFallback: false,
      fallbackTimeoutMs: 1500,
    });

    expect(result?.source).toBe('laya');
    expect(laya.calls).toHaveLength(1);
    expect(laya.calls[0]!.options?.fallbackTimeoutMs).toBe(1500);
  });

  it('keeps Jev busy 429 when weigh disables budget fallback', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevBusyError();
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    await expect(
      askJev(state, makeQuestions(), 'weigh', {
        publicSource: true,
        budgetFallback: false,
        fallbackTimeoutMs: 1500,
      })
    ).rejects.toMatchObject({ statusCode: 429, code: 'JEV_BUSY' });
    expect(laya.calls).toHaveLength(0);
  });

  it('bounds a real Laya timeout to the interactive 150ms budget', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevProviderError('Jev provider request failed', new Error('500'));
    });
    const laya = new LayaJudge({
      enabled: true,
      timeoutMs: 150,
      cacheEnabled: false,
      runner: () => new Promise(() => undefined),
    });
    setJevJudge(new JevFirstJudge(jev, laya));

    const started = Date.now();
    const result = await askJev(state, makeQuestions(2), 'weigh', {
      publicSource: true,
      budgetFallback: false,
      fallbackTimeoutMs: 150,
    });
    const elapsed = Date.now() - started;

    expect(result).toBeNull();
    expect(elapsed).toBeGreaterThanOrEqual(140);
    expect(elapsed).toBeLessThan(1000);
  });

  it('falls back to Laya on a provider error with a pruned 8-question batch and short budget', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevProviderError('Jev provider request failed', new Error('500'));
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    const result = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('laya');
    expect(laya.calls).toHaveLength(1);
    expect(laya.calls[0]!.questions.length).toBeLessThanOrEqual(8);
    expect(laya.calls[0]!.questions.some((question) => question.id.startsWith('gate_'))).toBe(true);
    expect(laya.calls[0]!.options?.fallbackTimeoutMs).toBe(5000);
  });

  it('returns derived when the pruned Laya fallback times out', async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevProviderError('Jev provider request failed', new Error('500'));
    });
    const laya = fakeJudge('laya', async (questions, options) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      if ((options?.fallbackTimeoutMs ?? 5000) <= 10) throw new Error('Laya timeout');
      return answers(questions);
    });
    const local = fakeJudge('local', (questions) => answers(questions), 'local');
    setJevJudge(
      new ChainedJudge([new JevFirstJudge(jev, laya, { fallbackTimeoutMs: 10 }), local])
    );

    const result = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('derived');
    expect(laya.calls).toHaveLength(1);
    expect(laya.calls[0]!.questions.length).toBeLessThanOrEqual(8);
  });

  it('falls back to Jev on a Laya error with a pruned batch', async () => {
    const laya = fakeJudge('laya', () => {
      throw new Error('Laya sidecar timeout');
    });
    const jev = fakeJudge('jev', (questions) => answers(questions));
    setJevJudge(new LayaFirstNoEscalateJudge(laya, jev));

    const result = await askJev(state, makeGateHeavyQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('jev');
    expect(laya.calls).toHaveLength(1);
    expect(jev.calls).toHaveLength(1);
    expect(jev.calls[0]!.questions).toHaveLength(8);
    expect(jev.calls[0]!.questions.every((question) => question.id.startsWith('gate_'))).toBe(true);
  });

  it('preserves Jev busy 429 when Laya failed before escalation', async () => {
    const laya = fakeJudge('laya', () => {
      throw new Error('Laya sidecar timeout');
    });
    const jev = fakeJudge('jev', () => {
      throw new JevBusyError();
    });
    setJevJudge(new LayaFirstNoEscalateJudge(laya, jev));

    await expect(askJev(state, makeGateHeavyQuestions(), 'weigh', { publicSource: true })).rejects.toMatchObject({
      statusCode: 429,
      code: 'JEV_BUSY',
      retryAfterSeconds: 1,
    });
    expect(jev.calls).toHaveLength(1);
    expect(jev.calls[0]!.questions.length).toBeLessThanOrEqual(8);
  });

  it('falls back to derived when Laya failed and Jev budget is exhausted', async () => {
    const laya = fakeJudge('laya', () => {
      throw new Error('Laya sidecar timeout');
    });
    const jev = fakeJudge('jev', () => {
      throw new JevBudgetExhaustedError('Jev budget reached');
    });
    setJevJudge(new LayaFirstNoEscalateJudge(laya, jev));

    const result = await askJev(state, makeGateHeavyQuestions(), 'weigh', { publicSource: true });

    expect(result).toBeNull();
    expect(jev.calls).toHaveLength(1);
    expect(jev.calls[0]!.questions).toHaveLength(8);
  });

  it('does not call Jev when Laya succeeds with high-confidence answers', async () => {
    const laya = fakeJudge('laya', (questions) => answers(questions));
    const jev = fakeJudge('jev', (questions) => answers(questions));
    setJevJudge(new LayaFirstNoEscalateJudge(laya, jev));

    const result = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('laya');
    expect(laya.calls).toHaveLength(1);
    expect(jev.calls).toHaveLength(0);
  });

  it('labels Jev success as jev and does not call Laya', async () => {
    const jev = fakeJudge('jev', (questions) => answers(questions));
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    const result = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('jev');
    expect(jev.calls[0]!.questions.length).toBe(21);
    expect(laya.calls).toHaveLength(0);
  });

  it("falls back to Laya when Jev's daily budget is exhausted", async () => {
    const jev = fakeJudge('jev', () => {
      throw new JevBudgetExhaustedError('Jev budget reached');
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    const judge = new JevFirstJudge(jev, laya);
    setJevJudge(judge);

    const result = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });

    expect(result?.source).toBe('laya');
    expect(laya.calls).toHaveLength(1);
    expect(laya.calls[0]!.questions.length).toBeLessThanOrEqual(8);
    expect(judge.telemetry.fallbackBudget).toBe(1);
    expect(judge.telemetry.lastFallbackReason).toBe('budget');
  });

  it('labels a local-only public chain as derived, while internal callers keep local', async () => {
    const local = fakeJudge('local', (questions) => answers(questions), 'local');
    setJevJudge(new ChainedJudge([local]));

    const publicResult = await askJev(state, makeQuestions(), 'weigh', { publicSource: true });
    const internalResult = await askJev(state, makeQuestions(), 'weigh');

    expect(publicResult?.source).toBe('derived');
    expect(internalResult?.source).toBe('local');
  });

  it('caps a fallback at 8 when gates alone exceed the cap', () => {
    const questions: JevQuestion[] = [];
    for (let text = 0; text < 11; text += 1) {
      questions.push({ kind: 'noul', id: `gate_t${text}`, instructions: {} as never });
      for (let i = 0; i < 6; i += 1) {
        questions.push({
          kind: 'choice',
          id: `s_t${text}_${i}`,
          instructions: {} as never,
          criteria: ['supports', 'contradicts'] as never,
        });
      }
    }

    const pruned = pruneLayaQuestions(questions);

    expect(pruned.questions).toHaveLength(8);
    expect(pruned.questions.every((question) => question.id.startsWith('gate_'))).toBe(true);
    expect(pruned.questions.map((question) => question.id)).toEqual(
      Array.from({ length: 8 }, (_, i) => `gate_t${i}`),
    );
    expect(pruned.pruned).toBe(questions.length - 8);
  });

  it('prunes cross-examine corpus and per-passage questions', () => {
    const questions: JevQuestion[] = [];
    for (const text of ['quran', 'torah', 'gita']) {
      questions.push({ kind: 'noul', id: `corpus_${text}`, instructions: {} as never });
      for (let i = 0; i < 3; i += 1) {
        questions.push({ kind: 'noul', id: `r_${text}_${i}`, instructions: {} as never });
      }
    }

    const pruned = pruneLayaQuestions(questions, 8, 2);

    expect(pruned.questions.length).toBeGreaterThan(0);
    expect(pruned.questions.some((question) => question.id.startsWith('corpus_'))).toBe(true);
    expect(pruned.questions.some((question) => question.id.startsWith('r_'))).toBe(true);
    expect(
      pruned.questions.every(
        (question) => question.id.startsWith('corpus_') || question.id.startsWith('r_'),
      ),
    ).toBe(true);
  });

  it('falls back to Laya with cross-examine ids when Jev fails', async () => {
    const jev = fakeJudge('jev', () => {
      throw new Error('Jev unavailable');
    });
    const laya = fakeJudge('laya', (questions) => answers(questions));
    setJevJudge(new JevFirstJudge(jev, laya));

    const questions: JevQuestion[] = [
      { kind: 'noul', id: 'corpus_quran', instructions: {} as never },
      { kind: 'noul', id: 'r_quran_0', instructions: {} as never },
      { kind: 'noul', id: 'r_quran_1', instructions: {} as never },
      { kind: 'noul', id: 'corpus_torah', instructions: {} as never },
      { kind: 'noul', id: 'r_torah_0', instructions: {} as never },
    ];

    const result = await askJev(state, questions, 'cross_examine');

    expect(result?.source).toBe('laya');
    expect(laya.calls).toHaveLength(1);
    expect(laya.calls[0]!.questions.map((question) => question.id)).toEqual(
      expect.arrayContaining([
        'corpus_quran',
        'r_quran_0',
        'corpus_torah',
        'r_torah_0',
      ]),
    );
  });

  it('gates highRigor to keyed callers while preserving quotas for both', () => {
    expect(highRigorRequested(true, { kind: 'anon' })).toBe(false);
    expect(highRigorRequested(true, { kind: 'key' })).toBe(true);
    expect(highRigorRequested(false, { kind: 'key' })).toBe(false);
  });
});