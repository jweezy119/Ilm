/**
 * In-process judge-routing counters.
 *
 * These are per-process (they reset with the API) and contain counts and
 * timings only — no query text, no user identifiers, no prompt. They exist so
 * /ops can show which engine produced a route's answers, how often a hybrid
 * escalated, and how many questions Laya absorbed instead of sending to Jev.
 */

export interface JudgeRoutingFeature {
  feature: string;
  calls: number;
  jev: number;
  laya: number;
  derived: number;
  busy: number;
  budget: number;
  provider_error: number;
  questions: number;
  latencyMsSum: number;
  escalations: number;
  escalationsLowConfidence: number;
  escalationsHighRigor: number;
  questionsEscalated: number;
  questionsSaved: number;
  candidateCount: number | null;
  questionCount: number | null;
  prunedQuestions: number | null;
}

export interface JudgeRoutingEscalations {
  total: number;
  lowConfidence: number;
  highRigor: number;
  questionsEscalated: number;
  questionsSaved: number;
}

interface FeatureAccumulator extends Omit<JudgeRoutingFeature, 'feature'> {}

const features = new Map<string, FeatureAccumulator>();
const recent: Array<{ feature: string; source: string; questions: number; latencyMs: number }> = [];
const MAX_RECENT = 200;

function emptyFeature(feature: string): FeatureAccumulator {
  return {
    calls: 0,
    jev: 0,
    laya: 0,
    derived: 0,
    busy: 0,
    budget: 0,
    provider_error: 0,
    questions: 0,
    latencyMsSum: 0,
    escalations: 0,
    escalationsLowConfidence: 0,
    escalationsHighRigor: 0,
    questionsEscalated: 0,
    questionsSaved: 0,
    candidateCount: null,
    questionCount: null,
    prunedQuestions: null,
  };
}

function featureFor(feature: string): FeatureAccumulator {
  let featureRow = features.get(feature);
  if (!featureRow) {
    featureRow = emptyFeature(feature);
    features.set(feature, featureRow);
  }
  return featureRow;
}

export interface JudgeRoutingCallInput {
  feature: string;
  source: string;
  questions: number;
  latencyMs: number;
  outcome?: 'success' | 'busy' | 'budget' | 'provider_error' | 'empty';
}

export function recordJudgeRoutingCall(input: JudgeRoutingCallInput): void {
  const row = featureFor(input.feature);
  row.calls += 1;
  row.questions += Math.max(0, Math.round(input.questions));
  row.latencyMsSum += Math.max(0, Math.round(input.latencyMs));
  if (input.outcome === 'busy') row.busy += 1;
  else if (input.outcome === 'budget') row.budget += 1;
  else if (input.outcome === 'provider_error') row.provider_error += 1;
  else if (input.source === 'jev') row.jev += 1;
  else if (input.source === 'laya') row.laya += 1;
  else row.derived += 1;

  recent.unshift({ feature: input.feature, source: input.source, questions: input.questions, latencyMs: input.latencyMs });
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
}

export interface JudgeWeighMetrics {
  candidateCount: number;
  questionCount: number;
  prunedQuestions: number;
}

export function recordWeighMetrics(metrics: JudgeWeighMetrics, feature = 'weigh'): void {
  const row = featureFor(feature);
  row.candidateCount = metrics.candidateCount;
  row.questionCount = metrics.questionCount;
  row.prunedQuestions = metrics.prunedQuestions;
}

export interface JudgeEscalationInput {
  feature: string;
  reason: 'low_confidence' | 'high_rigor';
  questionsTotal: number;
  questionsEscalated: number;
  questionsSaved: number;
}

export function recordJudgeEscalation(input: JudgeEscalationInput): void {
  const row = featureFor(input.feature);
  row.escalations += 1;
  if (input.reason === 'high_rigor') row.escalationsHighRigor += 1;
  else row.escalationsLowConfidence += 1;
  row.questionsEscalated += Math.max(0, Math.round(input.questionsEscalated));
  row.questionsSaved += Math.max(0, Math.round(input.questionsSaved));
}

export interface JudgeRoutingTotals {
  calls: number;
  jev: number;
  laya: number;
  derived: number;
  busy: number;
  budget: number;
  provider_error: number;
  questions: number;
  latencyMsSum: number;
  escalations: number;
  escalationsLowConfidence: number;
  escalationsHighRigor: number;
  questionsEscalated: number;
  questionsSaved: number;
  escalationRate: number;
}

export function getJudgeRoutingMetrics(): {
  generatedAt: string;
  totals: JudgeRoutingTotals;
  byFeature: JudgeRoutingFeature[];
  escalations: JudgeRoutingEscalations;
  recent: Array<{ feature: string; source: string; questions: number; latencyMs: number }>;
} {
  const byFeature = [...features.entries()].map(([feature, row]) => ({ feature, ...row }));
  const totals: JudgeRoutingTotals = byFeature.reduce(
    (acc, row) => {
      acc.calls += row.calls;
      acc.jev += row.jev;
      acc.laya += row.laya;
      acc.derived += row.derived;
      acc.busy += row.busy;
      acc.budget += row.budget;
      acc.provider_error += row.provider_error;
      acc.questions += row.questions;
      acc.latencyMsSum += row.latencyMsSum;
      acc.escalations += row.escalations;
      acc.escalationsLowConfidence += row.escalationsLowConfidence;
      acc.escalationsHighRigor += row.escalationsHighRigor;
      acc.questionsEscalated += row.questionsEscalated;
      acc.questionsSaved += row.questionsSaved;
      return acc;
    },
    {
      calls: 0,
      jev: 0,
      laya: 0,
      derived: 0,
      busy: 0,
      budget: 0,
      provider_error: 0,
      questions: 0,
      latencyMsSum: 0,
      escalations: 0,
      escalationsLowConfidence: 0,
      escalationsHighRigor: 0,
      questionsEscalated: 0,
      questionsSaved: 0,
      escalationRate: 0,
    }
  );
  totals.escalationRate = totals.calls > 0 ? Number(((totals.escalations / totals.calls) * 100).toFixed(2)) : 0;

  const escalated: JudgeRoutingEscalations = {
    total: totals.escalations,
    lowConfidence: totals.escalationsLowConfidence,
    highRigor: totals.escalationsHighRigor,
    questionsEscalated: totals.questionsEscalated,
    questionsSaved: totals.questionsSaved,
  };

  return {
    generatedAt: new Date().toISOString(),
    totals,
    byFeature,
    escalations: escalated,
    recent: recent.slice(0, 20),
  };
}

/** Test seam: forget every counter (including per-reason escalation splits). */
export function resetJudgeRoutingForTests(): void {
  features.clear();
  recent.length = 0;
}

export type JudgeRoutingMetrics = ReturnType<typeof getJudgeRoutingMetrics>;