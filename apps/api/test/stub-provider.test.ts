import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage } from '@ilm/shared';
import type { TypeSafeClient } from '@typesafe-ai/sdk';

type Stack = {
  typesafe: typeof import('../src/services/typesafe');
  client: typeof import('../src/services/typesafe-client');
  gate: typeof import('../src/services/jev-gate');
  ledger: typeof import('../src/services/judge-budget');
};

/**
 * The gate/ledger read their limits at module load, so each test loads a fresh
 * stack with the limits it needs. The fake provider stands in for TypeSafe and
 * records concurrency; no real model call is made.
 */
async function loadStack(env: Record<string, string>): Promise<Stack> {
  vi.resetModules();
  Object.assign(process.env, env);
  const typesafe = await import('../src/services/typesafe');
  const client = await import('../src/services/typesafe-client');
  const gate = await import('../src/services/jev-gate');
  const ledger = await import('../src/services/judge-budget');
  return { typesafe, client, gate, ledger };
}

function noulQuestion() {
  return {
    kind: 'noul' as const,
    id: 'r0',
    instructions: { question: 'Does this passage address mercy?' },
    criteria: { true: 'yes', false: 'no' },
  };
}

function questionList(questions: unknown): Array<{ id: string }> {
  if (Array.isArray(questions)) return questions as Array<{ id: string }>;
  return Object.values(questions as Record<string, unknown>) as Array<{ id: string }>;
}

function fakeProvider(
  handler: (request: { questions: Record<string, unknown> }) => Promise<{
    answers: Record<string, unknown>;
    usage?: { input_tokens?: number };
  }>
) {
  let active = 0;
  let maxActive = 0;
  let calls = 0;

  const client = {
    systemOne: async (request: { questions: Record<string, unknown> }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls += 1;
      try {
        return await handler(request);
      } finally {
        active -= 1;
      }
    },
    models: { list: async () => [] },
  } as unknown as TypeSafeClient;

  return { client, stats: () => ({ active, maxActive, calls }) };
}

const savedEnv = { ...process.env };

beforeEach(() => {
  process.env.JEV_LEDGER_BACKEND = 'memory';
  process.env.JEV_DAILY_LIMIT_USD = '100';
  process.env.JEV_MAX_CONCURRENCY = '6';
  process.env.JEV_MAX_WAIT_MS = '500';
  process.env.JEV_MAX_QUEUE = '100';
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('stubbed Jev provider / admission harness', () => {
  it('caps provider concurrency at 6 and returns 429 for overflow without extra provider calls', async () => {
    const stack = await loadStack({
      JEV_MAX_CONCURRENCY: '6',
      JEV_MAX_WAIT_MS: '40',
      JEV_MAX_QUEUE: '100',
    });
    const fake = fakeProvider(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { answers: { r0: { noul: 0.9 } }, usage: { input_tokens: 1000 } };
    });
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () => stack.typesafe.askJev({ query: 'mercy' }, [noulQuestion()]))
    );

    expect(fake.stats().maxActive).toBeLessThanOrEqual(6);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter(
      (result) => result.status === 'rejected' && result.reason instanceof stack.gate.JevBusyError
    );
    expect(fulfilled.length).toBeLessThanOrEqual(6);
    expect(rejected.length).toBeGreaterThan(0);
    // A caller rejected by the semaphore never reached the provider.
    expect(fake.stats().calls).toBe(fulfilled.length);
  });

  it('runs a multi-question fan-out in one provider call and releases the slot', async () => {
    const stack = await loadStack({});
    const fake = fakeProvider(async (request) => ({
      answers: Object.fromEntries(Object.keys(request.questions).map((id) => [id, { noul: 0.8 }])),
      usage: { input_tokens: 500 },
    }));
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const questions = [noulQuestion(), { ...noulQuestion(), id: 'r1' }, { ...noulQuestion(), id: 'r2' }];
    const verdict = await stack.typesafe.askJev({ query: 'mercy' }, questions);

    expect(verdict).not.toBeNull();
    expect(Object.keys(verdict!.answers).sort()).toEqual(['r0', 'r1', 'r2']);
    expect(fake.stats().calls).toBe(1);
    expect(fake.stats().active).toBe(0);
  });

  it('reports provider latency as a duration, not epoch milliseconds', async () => {
    const stack = await loadStack({});
    const fake = fakeProvider(async () => ({
      answers: { r0: { noul: 0.8 } },
      usage: { input_tokens: 500 },
    }));
    const judge = new stack.client.SdkJudge(fake.client);

    const verdict = await judge.ask({ query: 'mercy' }, [noulQuestion()]);

    expect(verdict).not.toBeNull();
    expect(verdict?.usage?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(verdict?.usage?.latencyMs).toBeLessThan(60_000);
  });

  it('scores a recommendation fan-out in three chunk calls without deadlock', async () => {
    const stack = await loadStack({ RECOMMEND_JEV_CHUNK: '4' });
    const fake = fakeProvider(async (request) => ({
      answers: Object.fromEntries(
        Object.keys(request.questions).map((id) => [id, { value: 0.5, probabilities: {}, confidence: 1 }])
      ),
      usage: { input_tokens: 500 },
    }));
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const source = { textId: 'nt', translation: 'God is love', themes: [] } as unknown as Passage;
    const candidates = Array.from({ length: 10 }, (_, index) => ({
      textId: 'quran',
      translation: `God is merciful ${index}`,
      themes: [],
    }) as unknown as Passage);

    const fresh = await stack.typesafe.scoreCandidates(source, candidates, {} as never);

    expect(fresh).toHaveLength(10);
    expect(fake.stats().calls).toBe(3);
    expect(fake.stats().maxActive).toBeLessThanOrEqual(6);
    expect(fake.stats().active).toBe(0);
  });

  it('retries a truncated 12-candidate recommendation chunk without dropping candidates', async () => {
    const stack = await loadStack({ RECOMMEND_JEV_CHUNK: '8' });
    const allAnswers = (questions: Array<{ id: string }>) =>
      Object.fromEntries(questions.map((q) => [q.id, { value: 0.5, probabilities: {}, confidence: 1 }]));
    const fake = fakeProvider(async (request) => {
      const questions = questionList(request.questions);
      if (questions.length > 40) {
        // Simulate a model output limit that keeps the first 8 candidates.
        const kept = questions.filter((q) => /^c[0-7]\./.test(q.id));
        return { answers: allAnswers(kept), usage: { input_tokens: 1000 } };
      }
      return { answers: allAnswers(questions), usage: { input_tokens: 1000 } };
    });
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const source = { textId: 'nt', translation: 'God is love', themes: [] } as unknown as Passage;
    const candidates = Array.from({ length: 12 }, (_, index) => ({
      textId: 'quran',
      translation: `God is merciful ${index}`,
      themes: [],
    }) as unknown as Passage);
    const weights = Object.fromEntries(
      ['thematic', 'linguistic', 'historical', 'narrative', 'theological'].map((d) => [d, 0.2])
    ) as never;

    const fresh = await stack.typesafe.scoreCandidates(source, candidates, weights);

    expect(fresh).toHaveLength(12);
    expect(fresh.map((row) => row.candidate.passageKey)).toHaveLength(12);
  });

  it('falls back to derived (null) when the provider returns 5xx/timeout, without 429', async () => {
    const stack = await loadStack({});
    const fake = fakeProvider(async () => {
      throw new Error('provider 500');
    });
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    await expect(stack.typesafe.askJev({ query: 'mercy' }, [noulQuestion()])).resolves.toBeNull();
    expect(fake.stats().calls).toBe(1);
    expect(fake.stats().active).toBe(0);
  });

  it('budget exhaustion returns null instead of throwing JevBusyError and calls the provider once', async () => {
    const stack = await loadStack({
      JEV_LEDGER_BACKEND: 'memory',
      JEV_DAILY_LIMIT_USD: '0.01',
    });
    stack.ledger.resetJudgeBudget();
    const fake = fakeProvider(async () => ({
      answers: { r0: { noul: 0.9 } },
      usage: { input_tokens: 1000 },
    }));
    const judge = new stack.client.SdkJudge(fake.client);
    stack.client.setJevJudge(judge);

    const first = await stack.typesafe.askJev({ query: 'mercy' }, [noulQuestion()]);
    expect(first).not.toBeNull();

    const second = await stack.typesafe.askJev({ query: 'mercy' }, [noulQuestion()]);
    expect(second).toBeNull();
    expect(fake.stats().calls).toBe(1);

    await expect(judge.ask({ query: 'mercy' }, [noulQuestion()])).rejects.toBeInstanceOf(
      stack.client.JevBudgetExhaustedError
    );
  });

  it('exposes JevBusyError only for semaphore admission, not budget/provider failures', async () => {
    const stack = await loadStack({
      JEV_MAX_CONCURRENCY: '1',
      JEV_MAX_WAIT_MS: '20',
      JEV_LEDGER_BACKEND: 'memory',
      JEV_DAILY_LIMIT_USD: '100',
    });
    const fake = fakeProvider(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      return { answers: { r0: { noul: 0.9 } }, usage: { input_tokens: 1000 } };
    });
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => stack.typesafe.askJev({ query: 'mercy' }, [noulQuestion()]))
    );
    const busy = results.filter(
      (result) => result.status === 'rejected' && result.reason instanceof stack.gate.JevBusyError
    );
    expect(busy.length).toBeGreaterThan(0);
    expect(fake.stats().maxActive).toBeLessThanOrEqual(1);
  });
});
