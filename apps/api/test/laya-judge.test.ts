import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LayaJudge, clearLayaCache, isUncertainAnswer, toLayaQuestions, fromLayaAnswers } from '../src/services/laya-judge';
import { HybridEscalationJudge, describeJudgeChain, resetJevJudge, type JevJudge, type JevQuestion } from '../src/services/typesafe-client';

beforeEach(() => {
  clearLayaCache();
});

describe('LayaJudge', () => {
  it('maps score, choice, and noul questions to Laya native primitives', () => {
    const questions: JevQuestion[] = [
      { kind: 'noul', id: 'q_noul', instructions: { question: 'Does this address mercy?' } },
      { kind: 'choice', id: 'q_choice', instructions: 'Intent?', criteria: { comparison: 'Compare', reading: 'Read' } },
      { kind: 'score', id: 'q_score', instructions: 'Overlap?', criteria: ['none', 'weak', 'moderate', 'strong'] },
    ];

    const payload = toLayaQuestions(questions);
    expect(payload.q_noul.type).toBe('noul');
    expect(payload.q_choice).toMatchObject({ type: 'choice', criteria: { comparison: 'Compare', reading: 'Read' } });
    expect(payload.q_score).toMatchObject({ type: 'score', criteria: ['none', 'weak', 'moderate', 'strong'] });

    const answers = fromLayaAnswers(questions, {
      q_noul: { noul: 0.91 },
      q_choice: { choice: 'comparison', probabilities: { comparison: 0.85, reading: 0.15 } },
      q_score: { score: 2.4, confidence: 0.8 },
    });

    expect(answers.q_noul.value).toBeCloseTo(0.91);
    expect(answers.q_choice.choice).toBe('comparison');
    expect(answers.q_score.value).toBeCloseTo(2.4 / 3);
  });

  it('posts to the laya-serve /v1/systemone Jev endpoint and maps its answers', async () => {
    const fetchSpy = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            model: 'multilingual',
            answers: { r_0: { noul: 0.91 } },
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );
    vi.stubGlobal('fetch', fetchSpy);

    try {
      const judge = new LayaJudge({
        enabled: true,
        url: 'http://yadailm-laya.internal:8000',
        timeoutMs: 1000,
        cacheEnabled: false,
      });
      const verdict = await judge.ask({ search: 'mercy' }, [
        { kind: 'noul', id: 'r_0', instructions: 'relevant?' },
      ]);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('http://yadailm-laya.internal:8000/v1/systemone');
      expect(init.method).toBe('POST');
      expect(JSON.parse(init.body as string)).toEqual({
        state: { search: 'mercy' },
        questions: { r_0: { type: 'noul', instructions: 'relevant?' } },
        model: 'multilingual',
      });
      expect(verdict.answers.r_0.value).toBeCloseTo(0.91);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses the large-batch timeout for batches above the threshold', async () => {
    const runner = vi.fn(async (_state, questions: Record<string, unknown>) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return Object.fromEntries(Object.keys(questions).map((id) => [id, { noul: 0.5 }]));
    });
    const judge = new LayaJudge({
      enabled: true,
      runner,
      timeoutMs: 50,
      largeBatchQuestionThreshold: 4,
      largeBatchTimeoutMs: 2000,
      cacheEnabled: false,
    });
    const questions = Array.from({ length: 6 }, (_, i) => ({
      kind: 'noul' as const,
      id: `q${i}`,
      instructions: 'x',
    }));

    const started = Date.now();
    const verdict = await judge.ask('state', questions);

    expect(Date.now() - started).toBeGreaterThanOrEqual(200);
    expect(Object.keys(verdict.answers)).toHaveLength(6);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(Object.keys(runner.mock.calls[0][1])).toHaveLength(6);
  });

  it('uses the normal timeout for batches at or below the threshold', async () => {
    const runner = vi.fn(async (_state, questions: Record<string, unknown>) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return Object.fromEntries(Object.keys(questions).map((id) => [id, { noul: 0.5 }]));
    });
    const judge = new LayaJudge({
      enabled: true,
      runner,
      timeoutMs: 50,
      largeBatchQuestionThreshold: 4,
      largeBatchTimeoutMs: 2000,
      cacheEnabled: false,
    });

    await expect(judge.ask('state', [{ kind: 'noul', id: 'q0', instructions: 'x' }])).rejects.toThrow(/timed out/);
  });

  it('uses the large-batch timeout for HTTP large batches', async () => {
    const fetchSpy = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const body = JSON.parse(init?.body as string) as { questions: Record<string, unknown> };
      return new Response(
        JSON.stringify({
          answers: Object.fromEntries(Object.keys(body.questions).map((id) => [id, { noul: 0.5 }])),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchSpy);

    try {
      const judge = new LayaJudge({
        enabled: true,
        url: 'http://sidecar',
        timeoutMs: 50,
        largeBatchQuestionThreshold: 4,
        largeBatchTimeoutMs: 2000,
        cacheEnabled: false,
      });
      const questions = Array.from({ length: 6 }, (_, i) => ({
        kind: 'noul' as const,
        id: `q${i}`,
        instructions: 'x',
      }));

      const verdict = await judge.ask('state', questions);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const init = fetchSpy.mock.calls[0][1] as RequestInit;
      expect(Object.keys(JSON.parse(init.body as string).questions)).toHaveLength(6);
      expect(Object.keys(verdict.answers)).toHaveLength(6);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('detects uncertain borderline answers for escalation', () => {
    const noulQ: JevQuestion = { kind: 'noul', id: 'n1', instructions: 'relevant?' };
    expect(isUncertainAnswer(noulQ, { value: 0.92, probabilities: {}, confidence: 0.84 })).toBe(false);
    expect(isUncertainAnswer(noulQ, { value: 0.08, probabilities: {}, confidence: 0.84 })).toBe(false);
    expect(isUncertainAnswer(noulQ, { value: 0.51, probabilities: {}, confidence: 0.02 })).toBe(true);

    const choiceQ: JevQuestion = { kind: 'choice', id: 'c1', instructions: 'intent?', criteria: { a: 'A', b: 'B' } };
    expect(isUncertainAnswer(choiceQ, { value: 0.8, probabilities: { a: 0.8, b: 0.2 }, confidence: 0.8, choice: 'a' })).toBe(false);
    expect(isUncertainAnswer(choiceQ, { value: 0.52, probabilities: { a: 0.52, b: 0.48 }, confidence: 0.52, choice: 'a' })).toBe(true);
  });
});

describe('HybridEscalationJudge', () => {
  it('returns Laya verdict directly without calling Jev when all answers are confident', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({
        r_0: { noul: 0.93 },
        r_1: { noul: 0.07 },
      }),
    });

    const escalateSpy = vi.fn();
    const fakeJev: JevJudge = {
      id: 'jev',
      label: 'Jev',
      available: true,
      reason: 'configured',
      ask: escalateSpy,
      verify: async () => ({ model: 'jev' }),
    };

    const hybrid = new HybridEscalationJudge(laya, fakeJev);
    const verdict = await hybrid.ask(
      { search: 'mercy' },
      [
        { kind: 'noul', id: 'r_0', instructions: 'relevant?' },
        { kind: 'noul', id: 'r_1', instructions: 'relevant?' },
      ]
    );

    expect(verdict.source).toBe('laya');
    expect(escalateSpy).not.toHaveBeenCalled();
    expect(hybrid.telemetry.layaOnlyCalls).toBe(1);
    expect(hybrid.telemetry.questionsSaved).toBe(2);
  });

  it('escalates ONLY uncertain question IDs to Jev and merges the answers', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({
        r_confident: { noul: 0.95 },
        r_borderline: { noul: 0.48 },
      }),
    });

    const escalateSpy = vi.fn(async (_state, qs: JevQuestion[]) => ({
      source: 'jev' as const,
      answers: Object.fromEntries(qs.map((q) => [q.id, { value: 0.82, probabilities: {}, confidence: 0.9 }])),
    }));

    const fakeJev: JevJudge = {
      id: 'jev',
      label: 'Jev',
      available: true,
      reason: 'configured',
      ask: escalateSpy,
      verify: async () => ({ model: 'jev' }),
    };

    const hybrid = new HybridEscalationJudge(laya, fakeJev);
    const verdict = await hybrid.ask(
      { search: 'covenant' },
      [
        { kind: 'noul', id: 'r_confident', instructions: 'relevant?' },
        { kind: 'noul', id: 'r_borderline', instructions: 'relevant?' },
      ]
    );

    expect(escalateSpy).toHaveBeenCalledTimes(1);
    expect(escalateSpy.mock.calls[0][1].map((q: JevQuestion) => q.id)).toEqual(['r_borderline']);
    expect(verdict.source).toBe('jev');
    expect(verdict.answers.r_confident.value).toBeCloseTo(0.95);
    expect(verdict.answers.r_borderline.value).toBeCloseTo(0.82);
    expect(hybrid.telemetry.questionsEscalated).toBe(1);
    expect(hybrid.telemetry.questionsSaved).toBe(1);
  });

  it('gracefully keeps Laya answers when Jev escalation fails or hits budget', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({ r_borderline: { noul: 0.5 } }),
    });

    const fakeJev: JevJudge = {
      id: 'jev',
      label: 'Jev',
      available: true,
      reason: 'configured',
      ask: async () => {
        throw new Error('Judge budget reached');
      },
      verify: async () => ({ model: 'jev' }),
    };

    const hybrid = new HybridEscalationJudge(laya, fakeJev);
    const verdict = await hybrid.ask({ search: 'peace' }, [{ kind: 'noul', id: 'r_borderline', instructions: 'relevant?' }]);
    expect(verdict.source).toBe('laya');
    expect(verdict.answers.r_borderline.value).toBeCloseTo(0.5);
  });
});

describe('LayaJudge safety guards', () => {
  it('refuses in-process ONNX on <3.5 GiB machines to prevent Fly.io OOMs', () => {
    const judge = new LayaJudge({
      enabled: true,
      totalMemoryBytes: 1024 * 1024 * 1024, // 1 GiB Fly VM
    });
    expect(judge.available).toBe(false);
    expect(judge.reason).toContain('insufficient RAM');
  });

  it('allows sidecar mode (LAYA_URL) even on 1 GiB machines', () => {
    const judge = new LayaJudge({
      enabled: true,
      url: 'https://laya.example.com',
      totalMemoryBytes: 1024 * 1024 * 1024,
    });
    expect(judge.available).toBe(true);
    expect(judge.label).toBe('Laya (sidecar)');
  });

  it('caches identical (state, questions) verdicts in LRU memory', async () => {
    const runner = vi.fn(async () => ({ r_0: { noul: 0.88 } }));
    const judge = new LayaJudge({ enabled: true, runner });
    const q: JevQuestion[] = [{ kind: 'noul', id: 'r_0', instructions: 'relevant?' }];

    const first = await judge.ask({ search: 'mercy' }, q);
    const second = await judge.ask({ search: 'mercy' }, q);

    expect(first.answers.r_0.value).toBeCloseTo(0.88);
    expect(second.answers.r_0.value).toBeCloseTo(0.88);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it('trips circuit breaker after consecutive failures and fails fast in 0ms', async () => {
    const runner = vi.fn(async () => {
      throw new Error('sidecar sleeping');
    });
    const judge = new LayaJudge({
      enabled: true,
      runner,
      failureThreshold: 2,
      cooldownMs: 60_000,
      cacheEnabled: false,
    });
    const q: JevQuestion[] = [{ kind: 'noul', id: 'r_0', instructions: 'relevant?' }];

    await expect(judge.ask({ search: 'a' }, q)).rejects.toThrow('sidecar sleeping');
    await expect(judge.ask({ search: 'b' }, q)).rejects.toThrow('sidecar sleeping');
    expect(judge.circuitOpen).toBe(true);

    // Third call fails immediately without invoking the runner.
    await expect(judge.ask({ search: 'c' }, q)).rejects.toThrow('circuit breaker open');
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it('never registers Jev in JUDGE_MODE=laya-only even when TYPESAFE_API_KEY is set', () => {
    const prevKey = process.env.TYPESAFE_API_KEY;
    const prevMode = process.env.JUDGE_MODE;
    const prevLaya = process.env.LAYA_URL;
    try {
      process.env.TYPESAFE_API_KEY = 'ts_live_fake_key_for_test';
      process.env.JUDGE_MODE = 'laya-only';
      process.env.LAYA_URL = 'https://laya.example.com';
      resetJevJudge();

      const chain = describeJudgeChain();
      expect(chain.some((j) => j.id === 'jev')).toBe(false);
      expect(chain.some((j) => j.id === 'laya')).toBe(true);
    } finally {
      if (prevKey === undefined) delete process.env.TYPESAFE_API_KEY;
      else process.env.TYPESAFE_API_KEY = prevKey;
      if (prevMode === undefined) delete process.env.JUDGE_MODE;
      else process.env.JUDGE_MODE = prevMode;
      if (prevLaya === undefined) delete process.env.LAYA_URL;
      else process.env.LAYA_URL = prevLaya;
      resetJevJudge();
    }
  });
});
