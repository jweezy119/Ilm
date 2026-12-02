import { describe, expect, it, vi } from 'vitest';
import { LayaJudge, isUncertainAnswer, toLayaQuestions, fromLayaAnswers } from '../src/services/laya-judge';
import { HybridEscalationJudge, type JevJudge, type JevQuestion } from '../src/services/typesafe-client';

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
