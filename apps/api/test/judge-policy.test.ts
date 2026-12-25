import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntryType, JevAnswer, JevJudge, JevQuestion, JevVerdict } from '../src/services/typesafe-client';
import {
  JevFirstJudge,
  LayaFirstNoEscalateJudge,
  describeJudgeChain,
  getJevJudge,
  resetJevJudge,
} from '../src/services/typesafe-client';
import { LayaJudge } from '../src/services/laya-judge';
import { getJudgeRoutingMetrics, resetJudgeRoutingForTests } from '../src/services/judge-routing';

const question = (id: string): JevQuestion => ({ kind: 'noul', id, instructions: 'relevant?' });

function fakeJev(
  answers: Record<string, JevAnswer>,
  onAsk?: (state: EntryType, questions: JevQuestion[]) => void
): JevJudge {
  return {
    id: 'jev',
    label: 'Jev',
    available: true,
    reason: 'configured',
    async ask(state, questions) {
      onAsk?.(state, questions);
      return {
        answers: Object.fromEntries(
          questions.map((question) => [
            question.id,
            answers[question.id] ?? { value: 0.5, probabilities: {}, confidence: 0.9 },
          ])
        ),
        source: 'jev',
      };
    },
    async verify() {
      return { model: 'jev' };
    },
  };
}

function scriptedJev(ask: JevJudge['ask']): JevJudge {
  return {
    id: 'jev',
    label: 'Jev',
    available: true,
    reason: 'configured',
    ask,
    async verify() {
      return { model: 'jev' };
    },
  };
}

function fakeLaya(
  answers: Record<string, JevAnswer>,
  onAsk?: (state: EntryType, questions: JevQuestion[]) => void
): JevJudge {
  return {
    id: 'laya',
    label: 'Laya',
    available: true,
    reason: 'configured',
    async ask(state, questions) {
      onAsk?.(state, questions);
      return {
        answers: Object.fromEntries(
          questions.map((question) => [
            question.id,
            answers[question.id] ?? { value: 0.5, probabilities: {}, confidence: 0.9 },
          ])
        ),
        source: 'laya',
      };
    },
    async verify() {
      return { model: 'laya' };
    },
  };
}

describe('Jev-first routing', () => {
  beforeEach(() => {
    resetJevJudge();
  });

  afterEach(() => {
    resetJevJudge();
    vi.unstubAllEnvs();
  });

  it('uses Jev for the full batch and does not call Laya when Jev answers', async () => {
    const laya = vi.fn();
    const jev = fakeJev({ q1: { value: 0.9, probabilities: {}, confidence: 0.9 } }, undefined);
    const judge = new JevFirstJudge(jev, fakeLaya({}, laya));

    const verdict = await judge.ask({ search: 'mercy' }, [question('q1'), question('q2')]);

    expect(verdict.source).toBe('jev');
    expect(Object.keys(verdict.answers)).toHaveLength(2);
    expect(laya).not.toHaveBeenCalled();
    expect(judge.telemetry.jevCalls).toBe(1);
    expect(judge.telemetry.layaFallbacks).toBe(0);
  });

  it('falls back to Laya on a Jev budget/provider error, not on busy', async () => {
    const jev = fakeJev({}, () => {
      throw new Error('Jev provider request failed');
    });
    const laya = vi.fn(async () => ({ answers: { q1: { value: 0.7, probabilities: {}, confidence: 0.8 } }, source: 'laya' as const }));
    const judge = new JevFirstJudge(jev, fakeLaya({}, laya));

    const verdict = await judge.ask({ search: 'mercy' }, [question('q1')]);

    expect(verdict.source).toBe('laya');
    expect(laya).toHaveBeenCalledTimes(1);
  });

  it('keeps Jev busy as an admission error instead of spending Laya', async () => {
    const { JevBusyError } = await import('../src/services/jev-gate');
    const jev = fakeJev({}, () => {
      throw new JevBusyError('busy');
    });
    const laya = vi.fn();
    const judge = new JevFirstJudge(jev, fakeLaya({}, laya));

    await expect(judge.ask({ search: 'mercy' }, [question('q1')])).rejects.toThrow('busy');
    expect(laya).not.toHaveBeenCalled();
  });
});

describe('Laya-first without default escalation', () => {
  beforeEach(() => {
    resetJevJudge();
    resetJudgeRoutingForTests();
  });

  afterEach(() => {
    resetJevJudge();
    resetJudgeRoutingForTests();
    vi.unstubAllEnvs();
  });

  it('keeps Laya answers when every confidence is above the threshold', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({
        high: { noul: 0.95 },
        mid: { noul: 0.8, answer_confidence: 0.9 },
      }),
    });
    const escalate = vi.fn();
    const judge = new LayaFirstNoEscalateJudge(
      laya,
      fakeJev({}),
      { escalateBelowConfidence: 0.2 }
    );

    const verdict = await judge.ask({ search: 'mercy' }, [question('high'), question('mid')]);

    expect(verdict.source).toBe('laya');
    expect(escalate).not.toHaveBeenCalled();
    expect(judge.telemetry.jevCallsAvoided).toBe(1);
    expect(judge.telemetry.escalationRate).toBe(0);
  });

  it('escalates only below-threshold questions and merges the Jev answers', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({
        high: { noul: 0.95 },
        low: { noul: 0.5, answer_confidence: 0.1 },
      }),
    });
    const escalate = vi.fn(
      async (_state: unknown, questions: JevQuestion[]): Promise<JevVerdict> => ({
        answers: Object.fromEntries(
          questions.map((question) => [question.id, { value: 0.82, probabilities: {}, confidence: 0.9 }])
        ),
        source: 'jev',
      })
    );
    const judge = new LayaFirstNoEscalateJudge(laya, scriptedJev(escalate), { escalateBelowConfidence: 0.2 });

    const verdict = await judge.ask(
      { search: 'mercy' },
      [question('high'), question('low')],
      { highRigor: false, feature: 'weigh' }
    );

    expect(escalate).toHaveBeenCalledTimes(1);
    expect(escalate.mock.calls[0][1].map((question) => question.id)).toEqual(['low']);
    expect(verdict.source).toBe('jev');
    expect(verdict.answers.high.value).toBeCloseTo(0.95);
    expect(verdict.answers.low.value).toBeCloseTo(0.82);
    expect(judge.telemetry.lowConfidenceEscalated).toBe(1);
    expect(judge.telemetry.questionsSaved).toBe(1);

    const routing = getJudgeRoutingMetrics();
    const weigh = routing.byFeature.find((row) => row.feature === 'weigh');
    expect(routing.totals.escalations).toBe(1);
    expect(routing.totals.escalationsLowConfidence).toBe(1);
    expect(weigh?.questionsSaved).toBe(1);
  });

  it('sends every question to Jev in high-rigor mode', async () => {
    const laya = new LayaJudge({
      enabled: true,
      runner: async () => ({ high: { noul: 0.95 }, low: { noul: 0.5, answer_confidence: 0.1 } }),
    });
    const escalate = vi.fn(async (_state: unknown, questions: JevQuestion[]) => ({
      answers: Object.fromEntries(
        questions.map((question) => [question.id, { value: 0.7, probabilities: {}, confidence: 0.9 }])
      ),
      source: 'jev' as const,
    }));
    const judge = new LayaFirstNoEscalateJudge(laya, scriptedJev(escalate), { escalateBelowConfidence: 0.2 });

    const verdict = await judge.ask({ search: 'mercy' }, [question('high'), question('low')], { highRigor: true });

    expect(escalate).toHaveBeenCalledTimes(1);
    expect(escalate.mock.calls[0][1]).toHaveLength(2);
    expect(verdict.source).toBe('jev');
  });
});

describe('judge policy chain', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetJevJudge();
  });

  it('defaults to Jev-first when Laya is enabled', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('TYPESAFE_API_KEY', 'test-key');
    delete process.env.JUDGE_POLICY;
    delete process.env.JUDGE_MODE;
    resetJevJudge();

    const chain = describeJudgeChain();

    expect(chain[0].id).toBe('jev');
    expect(chain[0].label).toContain('→');
    expect(chain[0].label).not.toContain('low confidence only');
  });

  it('uses Laya-first with a low-confidence-only threshold when JUDGE_POLICY=laya_first', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('TYPESAFE_API_KEY', 'test-key');
    vi.stubEnv('JUDGE_POLICY', 'laya_first');
    resetJevJudge();

    const chain = describeJudgeChain();

    expect(chain[0].id).toBe('laya');
    expect(chain[0].label).toContain('low confidence only');
  });

  it('supports derived-only without instantiating Jev or Laya', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ALLOW_LAYA', '1');
    vi.stubEnv('LAYA_BASE_URL', 'https://laya.example.com');
    vi.stubEnv('TYPESAFE_API_KEY', 'test-key');
    vi.stubEnv('JUDGE_POLICY', 'derived_only');
    resetJevJudge();

    const chain = describeJudgeChain();

    expect(chain.length === 0 || chain[0].id === 'local').toBe(true);
    expect(
      chain.every(
        (entry) =>
          entry.id === 'local' &&
          !entry.label.includes('Jev') &&
          !entry.label.includes('Laya')
      )
    ).toBe(true);
  });
});