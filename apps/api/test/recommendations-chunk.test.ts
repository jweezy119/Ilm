import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Passage } from '@ilm/shared';
import type { TypeSafeClient } from '@typesafe-ai/sdk';

type Stack = {
  typesafe: typeof import('../src/services/typesafe');
  client: typeof import('../src/services/typesafe-client');
};

async function loadStack(env: Record<string, string>): Promise<Stack> {
  vi.resetModules();
  Object.assign(process.env, env);
  const typesafe = await import('../src/services/typesafe');
  const client = await import('../src/services/typesafe-client');
  return { typesafe, client };
}

function questionList(questions: unknown): Array<{ id: string }> {
  if (Array.isArray(questions)) return questions as Array<{ id: string }>;
  return Object.values(questions as Record<string, unknown>) as Array<{ id: string }>;
}

function fakeProvider(handler: (request: { questions: Record<string, unknown> }) => Promise<{
  answers: Record<string, unknown>;
  usage?: { input_tokens?: number };
}>) {
  let calls = 0;
  let maxActive = 0;
  let active = 0;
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
  process.env.JEV_DAILY_LIMIT_USD = '100000';
  process.env.JEV_ROUTE_CAP_USD = '100';
  process.env.JEV_MAX_CONCURRENCY = '6';
  process.env.JEV_MAX_WAIT_MS = '500';
  process.env.JEV_MAX_QUEUE = '100';
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe('recommendation chunking contract', () => {
  it('falls back locally after the recommendations route cap, without burning the global cap', async () => {
    const stack = await loadStack({ RECOMMEND_JEV_CHUNK: '8', JEV_ROUTE_CAP_USD: '0.01' });
    const fake = fakeProvider(async (request) => ({
      answers: Object.fromEntries(
        Object.keys(request.questions).map((id) => [id, { value: 0.5, probabilities: {}, confidence: 1 }])
      ),
      usage: { input_tokens: 1000 },
    }));
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const source = { textId: 'nt', translation: 'God is love', themes: [] } as unknown as Passage;
    const candidates = Array.from({ length: 12 }, (_, index) => ({
      textId: 'quran',
      translation: `God is merciful ${index}`,
      themes: [],
    }) as unknown as Passage);

    const result = await stack.typesafe.scoreCandidates(source, candidates, {} as never);

    expect(result).toHaveLength(12);
    // The first 8-candidate chunk is allowed by the $0.01 route; the 4-candidate
    // chunk is refused, so it is scored locally instead of spending the global ledger.
    expect(fake.stats().calls).toBe(1);
  });

  it('scores 12 candidates in two calls (8+4) without truncation or dropped candidates', async () => {
    const stack = await loadStack({ RECOMMEND_JEV_CHUNK: '8' });
    const allAnswers = (request: { questions: Record<string, unknown> }) =>
      Object.fromEntries(
        Object.keys(request.questions).map((id) => [id, { value: 0.5, probabilities: {}, confidence: 1 }])
      );
    const fake = fakeProvider(async (request) => ({
      answers: allAnswers(request),
      usage: { input_tokens: 1000 },
    }));
    stack.client.setJevJudge(new stack.client.SdkJudge(fake.client));

    const source = { textId: 'nt', translation: 'God is love', themes: [] } as unknown as Passage;
    const candidates = Array.from({ length: 12 }, (_, index) => ({
      textId: 'quran',
      translation: `God is merciful ${index}`,
      themes: [],
    }) as unknown as Passage);

    const result = await stack.typesafe.scoreCandidates(source, candidates, {} as never);

    expect(result).toHaveLength(12);
    expect(fake.stats().calls).toBe(2);
    expect(fake.stats().maxActive).toBeLessThanOrEqual(6);
    expect(fake.stats().active).toBe(0);
    expect(result.every((candidate) => typeof candidate.scores.composite === 'number')).toBe(true);
  });
});