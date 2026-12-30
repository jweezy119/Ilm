/**
 * TypeSafe / Jev client
 *
 * Wraps the official `@typesafe-ai/sdk` so the rest of the app can ask many
 * independent questions in ONE round trip (fan-out) and consume typed answers.
 *
 * When TYPESAFE_API_KEY is absent the client reports itself as unavailable and
 * callers fall back to deterministic local scoring, so the app stays functional
 * without credentials.
 */

import { TypeSafeClient, choice, noul, score } from '@typesafe-ai/sdk';
import type { ChoiceCriteria, EntryType, Questions, ScoreCriteria } from '@typesafe-ai/sdk';
import type { ScoreSource } from '@ilm/shared';
import { judgeBudget, reserveJevCall, confirmJevUsage, releaseJevCall, centsForTokens } from './jev-ledger';
import { getJevPriority } from '../lib/jev-context';
import { acquireJev, releaseJev, JevBusyError } from './jev-gate';
import { recordJevBudgetExhausted, recordJevCall, recordJevBusy } from './jev-metrics';
import { judgeLatency, recordJudgeLatency } from './judge-latency';
import { LocalNeuralJudge } from './local-judge';
import { LayaJudge, isUncertainAnswer, layaHealth } from './laya-judge';
import { getLayaMetrics, setLayaEnabled } from './laya-metrics';
import { recordJudgeEscalation } from './judge-routing';

export type { ChoiceCriteria, EntryType, Questions, ScoreCriteria };
export { judgeBudget, judgeLatency, layaHealth };

export interface JevAnswer {
  /** Probability-weighted 0-1 value for score/noul questions. */
  value: number;
  /** 0-1 distribution across score levels or choice options. */
  probabilities: Record<string, number>;
  confidence: number;
  /** Selected option id, for choice questions only. */
  choice?: string;
}

export interface JevUsage {
  inputTokens: number;
  outputTokens: number;
  /** Estimated cost in cents using the same input-token price as the shared ledger. */
  costCents: number;
  latencyMs: number;
}

/** One engine's reply, tagged with which engine produced it. */
export interface JevVerdict {
  answers: Record<string, JevAnswer>;
  /**
   * Which engine answered. Carried on the reply rather than inferred by the caller,
   * so a fallback that fires mid-request is still labelled honestly.
   */
  source: ScoreSource;
  /** Provider usage when the engine reports it; zeros for local/fallback engines. */
  usage?: JevUsage;
}

/** A question in the shape the rest of the app uses. */
export type JevQuestion =
  | { kind: 'score'; id: string; instructions: EntryType; criteria: string[] }
  | { kind: 'choice'; id: string; instructions: EntryType; criteria: ChoiceCriteria }
  | { kind: 'noul'; id: string; instructions: EntryType; criteria?: { true?: EntryType; false?: EntryType } };

/**
 * Keep every corpus gate and at most `maxPerText` stance questions per text,
 * capped at `maxTotal` questions. Jev-first uses this when it falls back to
 * Laya so an interactive 20-question weigh never becomes a 20-question Laya
 * batch; Laya-first already prunes in `weigh`.
 */
export const LAYA_FALLBACK_MAX_QUESTIONS = 8;
export const LAYA_FALLBACK_MAX_PER_TEXT = 2;

export function pruneLayaQuestions(
  questions: JevQuestion[],
  maxTotal = LAYA_FALLBACK_MAX_QUESTIONS,
  maxPerText = LAYA_FALLBACK_MAX_PER_TEXT
): { questions: JevQuestion[]; pruned: number } {
  const gates = questions.filter(
    (question) => question.id.startsWith('gate_') || question.id.startsWith('corpus_'),
  );
  const stance = questions.filter(
    (question) => question.id.startsWith('s_') || question.id.startsWith('r_'),
  );

  // The total cap is absolute. If gates alone exceed it, keep the first
  // maxTotal gates and no stances: trimming stances cannot make room for a
  // ninth gate, and an interactive fallback must never send a large batch.
  if (gates.length > maxTotal) {
    const capped = gates.slice(0, maxTotal);
    return { questions: capped, pruned: questions.length - capped.length };
  }

  const byText = new Map<string, JevQuestion[]>();
  for (const question of stance) {
    // weigh uses gate_/s_; cross-examine uses corpus_/r_. Both shapes must
    // survive the Laya fallback, or the fallback silently becomes an empty
    // batch and the caller falls back to derived even when Laya works.
    const textId = question.id.startsWith('corpus_')
      ? question.id.slice('corpus_'.length)
      : question.id.slice(2).split('_')[0] ?? '';
    const list = byText.get(textId) ?? [];
    list.push(question);
    byText.set(textId, list);
  }

  const kept: JevQuestion[] = [...gates];
  for (const list of byText.values()) kept.push(...list.slice(0, maxPerText));
  if (kept.length > maxTotal) {
    const stanceKept = kept.filter((question) => question.id.startsWith('s_'));
    const excess = kept.length - maxTotal;
    const drop = new Set(stanceKept.slice(Math.max(0, stanceKept.length - excess)).map((question) => question.id));
    const trimmed = kept.filter((question) => !drop.has(question.id));
    return { questions: trimmed, pruned: questions.length - trimmed.length };
  }
  return { questions: kept, pruned: questions.length - kept.length };
}

/** Per-request routing controls. `feature` is the /ops route label. */
export interface JudgeAskOptions {
  highRigor?: boolean;
  feature?: string;
  /**
   * Map the deterministic local engine's `local` source to the public
   * `derived` label. Internal scoring callers keep `local`; public routes pass
   * this so their source vocabulary is jev | laya | derived.
   */
  publicSource?: boolean;
  /**
   * Interactive fallback budget for Laya. When set, it replaces the normal
   * Laya timeout so a Jev-first fallback never waits for a large-batch budget
   * on a 20-question request. The judge still gets a chance to answer; if it
   * does not, the chain moves to derived.
   */
  fallbackTimeoutMs?: number;
  /**
   * When false, a Jev budget refusal must not silently fall through to Laya.
   * Used by interactive /api/weigh so an exhausted ledger returns derived
   * immediately instead of waiting for the sidecar. Provider errors still fall
   * back when budget remains.
   */
  budgetFallback?: boolean;
}

export interface JudgeTelemetrySnapshot {
  totalCalls: number;
  jevCalls: number;
  layaFallbacks: number;
  escalatedCalls: number;
  questionsEscalated: number;
  questionsSaved: number;
  lowConfidenceEscalated: number;
  highRigorEscalated: number;
  escalationRate: number;
  jevCallsAvoided: number;
  [key: string]: number | string | undefined;
}

export interface JudgeTelemetryEntry {
  id: ScoreSource;
  label: string;
  telemetry?: unknown;
}

export interface JevJudge {
  /** Stable id, and the value reported as `source` when this engine answers. */
  readonly id: ScoreSource;
  /** Human-readable name, for /health and the settings page. */
  readonly label: string;
  /** Ask every question against the same state in a single request. */
  ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict>;
  /** False when this engine cannot run; the chain moves to the next one. */
  readonly available: boolean;
  /** Why this engine is unavailable, for surfacing in health output. */
  readonly reason: string;
  /** Ping the models endpoint. Throws when the key is missing or rejected. */
  verify(): Promise<{ model: string }>;
}

class UnavailableJudge implements JevJudge {
  readonly available = false;
  readonly reason: string;
  readonly id: ScoreSource = 'derived';
  readonly label = 'none';

  constructor(reason: string) {
    this.reason = reason;
  }

  async ask(): Promise<JevVerdict> {
    throw new Error(`No judge available: ${this.reason}`);
  }

  async verify(): Promise<{ model: string }> {
    throw new Error(`No judge available: ${this.reason}`);
  }
}

/**
 * Tries each engine in order until one answers.
 *
 * The engines are independent, so a hosted model that is out of credit, rate
 * limited or simply down should not cost the reader the feature: the next engine
 * answers the same batch of questions. The chain is what makes "a local model as a
 * fallback" a configuration choice rather than a refactor — a new engine is one
 * entry in `buildChain` and nothing else changes.
 *
 * An engine that throws, or that returns nothing, is passed over rather than
 * treated as an answer. An empty answer map is the dangerous case: treating it as a
 * verdict would report silence as a judgement.
 */
export class ChainedJudge implements JevJudge {
  readonly id: ScoreSource = 'jev';
  readonly label: string;

  constructor(private readonly judges: JevJudge[]) {
    this.label = judges.map((j) => j.label).join(' → ');
  }

  get available(): boolean {
    return this.judges.some((judge) => judge.available);
  }

  /** Why each engine is or is not usable, for /health. */
  describe(): Array<{ id: ScoreSource; label: string; available: boolean; reason: string }> {
    return this.judges.map((judge) => ({ id: judge.id, label: judge.label, available: judge.available, reason: judge.reason }));
  }

  get reason(): string {
    if (this.judges.length === 0) return 'no judges registered';
    return this.available
      ? this.judges
          .filter((j) => j.available)
          .map((j) => j.label)
          .join(' → ')
      : this.judges.map((j) => `${j.label}: ${j.reason}`).join('; ');
  }

  async ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    const failures: string[] = [];

    for (const judge of this.judges) {
      if (!judge.available) {
        failures.push(`${judge.label} unavailable (${judge.reason})`);
        continue;
      }

      try {
        const verdict = await judge.ask(state, questions, options);
        if (Object.keys(verdict.answers).length > 0) return verdict;
        failures.push(`${judge.label} returned no answers`);
      } catch (error) {
        failures.push(`${judge.label} failed: ${(error as Error).message}`);
      }
    }

    throw new Error(`Every judge failed — ${failures.join('; ')}`);
  }

  /** The engines, for telemetry and /health. */
  get engineJudges(): readonly JevJudge[] {
    return this.judges;
  }

  /** Per-engine counters, flattened for /ops; empty when a judge has none. */
  get telemetry(): JudgeTelemetryEntry[] {
    return this.judges.map((judge) => ({
      id: judge.id,
      label: judge.label,
      telemetry: (judge as { telemetry?: unknown }).telemetry,
    }));
  }

  async verify(): Promise<{ model: string }> {
    for (const judge of this.judges) {
      if (!judge.available) continue;
      try {
        return await judge.verify();
      } catch {
        // Try the next engine; verification is only used by an admin probe.
      }
    }
    throw new Error('No judge could be verified');
  }
}

/**
 * The shared daily ledger is exhausted (or unavailable), so no Jev call may be
 * made. This is NOT admission saturation: callers should fall back to derived
 * results rather than returning 429. `askJev` converts it to `null`.
 */
export class JevBudgetExhaustedError extends Error {
  readonly code = 'JEV_BUDGET_EXHAUSTED';
  constructor(message = 'Jev budget exhausted') {
    super(message);
    this.name = 'JevBudgetExhaustedError';
  }
}

/**
 * The provider failed (timeout, 5xx, network). Callers fall back to derived;
 * this is not an admission decision and must not become 429.
 */
export class JevProviderError extends Error {
  readonly code = 'JEV_PROVIDER_ERROR';
  constructor(message: string, readonly reason?: unknown) {
    super(message);
    this.name = 'JevProviderError';
  }
}

export class SdkJudge implements JevJudge {
  readonly available = true;
  readonly reason = 'configured';
  readonly id: ScoreSource = 'jev';
  readonly label = 'Jev';

  constructor(private readonly client: TypeSafeClient) {}

  async ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    if (questions.length === 0) return { answers: {}, source: this.id };

    const payload: Record<string, ReturnType<typeof choice> | ReturnType<typeof noul> | ReturnType<typeof score>> = {};
    for (const q of questions) {
      if (q.kind === 'score') {
        payload[q.id] = score(q.instructions, q.criteria as unknown as ScoreCriteria);
      } else if (q.kind === 'choice') {
        payload[q.id] = choice(q.instructions, q.criteria);
      } else {
        payload[q.id] = noul(q.instructions, q.criteria ?? null);
      }
    }

    // The global semaphore and the shared ledger are checked here, in the one
    // place every hosted request passes through, so a new caller cannot bypass
    // either. Refusing is not an error: the chain moves to the next engine and,
    // failing that, the caller falls back to its deterministic path and labels
    // the result accordingly. A saturated gate throws JevBusyError so the route
    // guard can turn it into 429 when it happens before the handler.
    const estimatedInputTokens = Math.max(1, Math.ceil(JSON.stringify(payload).length / 4));
    const priority = getJevPriority();
    let release: (() => void) | null = null;
    try {
      release = await acquireJev({ priority });
    } catch (error) {
      if (error instanceof JevBusyError) recordJevBusy();
      throw error;
    }

    let reservation: Awaited<ReturnType<typeof reserveJevCall>> = null;
    let answers: Record<string, unknown> | undefined;
    let usage: { input_tokens?: number; output_tokens?: number } | undefined;
    let providerStarted = false;
    const startedAt = Date.now();
    try {
      reservation = await reserveJevCall(estimatedInputTokens, options?.feature ?? 'other');
      if (!reservation) {
        recordJevBudgetExhausted();
        throw new JevBudgetExhaustedError(
          `Judge budget reached (${judgeBudget().spentUsd.toFixed(4)} spent)`
        );
      }

      let response;
      try {
        providerStarted = true;
        response = await this.client.systemOne({ state, questions: payload as unknown as Questions });
      } catch (error) {
        throw new JevProviderError('Jev provider request failed', error);
      } finally {
        // Failed round-trips are real latency too: a timeout is exactly what an
        // operator needs to see when deciding whether to enable a key.
        recordJudgeLatency(Date.now() - startedAt);
      }
      answers = response.answers as Record<string, unknown>;
      usage = response.usage as
        | { input_tokens?: number; output_tokens?: number }
        | undefined;

      if (usage && reservation) {
        try {
          await confirmJevUsage(reservation, usage.input_tokens ?? 0);
        } catch (error) {
          // Reconcile failure must not fail the reader's answer; the estimate
          // is already reserved and the next call sees the conservative total.
          console.error('[jev-budget] could not reconcile usage', error);
        }
      }
      recordJevCall(priority, 'jev');
    } finally {
      // If the provider was never invoked, the estimate is only a local
      // reservation and can be returned to the shared ledger. Once the provider
      // call has started, keep it: a timeout may still have been billed.
      if (reservation && !providerStarted) await releaseJevCall(reservation);
      releaseJev(release);
    }

    const out: Record<string, JevAnswer> = {};
    for (const q of questions) {
      const answer = answers?.[q.id] as Record<string, unknown> | undefined;
      if (!answer) continue;

      if (q.kind === 'noul') {
        out[q.id] = {
          value: typeof answer.noul === 'number' ? answer.noul : 0,
          probabilities: {},
          confidence: 0,
        };
        continue;
      }

      const probabilities = (answer.probabilities ?? {}) as Record<string, number>;
      const rawScore = typeof answer.score === 'number' ? answer.score : 0;
      const levelCount = q.kind === 'score' ? q.criteria.length : 0;

      out[q.id] = {
        // Score answers are probability-weighted level indices (0-based). Normalize to 0-1.
        value: q.kind === 'score' ? (levelCount > 1 ? rawScore / (levelCount - 1) : 0) : rawScore,
        probabilities,
        confidence: typeof answer.confidence === 'number' ? answer.confidence : 0,
        choice: typeof answer.choice === 'string' ? answer.choice : undefined,
      };
    }

    return {
      answers: out,
      source: this.id,
      usage: {
        inputTokens: usage?.input_tokens ?? 0,
        outputTokens: usage?.output_tokens ?? 0,
        costCents: centsForTokens(usage?.input_tokens ?? 0),
        latencyMs: Date.now() - startedAt,
      },
    };
  }

  async verify(): Promise<{ model: string }> {
    const models = await this.client.models.list();
    return { model: models[0]?.name ?? 'unknown' };
  }
}

/**
 * Hybrid Laya-first judge with confidence-gated escalation to Jev.
 *
 * Runs Laya in a single fast ($0) forward pass. If every answer is confident,
 * returns immediately with `source: 'laya'`. Only uncertain/borderline IDs
 * (e.g. `0.35 <= noul <= 0.65` or narrow `choice` margins) are escalated in a
 * single batched call to Jev when budget allows.
 */
export class HybridEscalationJudge implements JevJudge {
  readonly id: ScoreSource = 'laya';
  readonly label: string;
  private stats = {
    totalCalls: 0,
    layaOnlyCalls: 0,
    escalatedCalls: 0,
    questionsSaved: 0,
    questionsEscalated: 0,
  };

  constructor(
    private readonly primary: JevJudge,
    private readonly escalator: JevJudge
  ) {
    this.label = `${primary.label} ↗ ${escalator.label}`;
  }

  get available(): boolean {
    return this.primary.available || this.escalator.available;
  }

  get reason(): string {
    return `hybrid (${this.primary.reason}; escalate to ${this.escalator.reason})`;
  }

  get telemetry() {
    return { ...this.stats };
  }

  async ask(state: EntryType, questions: JevQuestion[]): Promise<JevVerdict> {
    if (questions.length === 0) return { answers: {}, source: this.primary.id };
    this.stats.totalCalls += 1;

    if (!this.primary.available) {
      return this.escalator.ask(state, questions);
    }

    const layaVerdict = await this.primary.ask(state, questions);
    const uncertain = questions.filter((q) => isUncertainAnswer(q, layaVerdict.answers[q.id]));

    if (uncertain.length === 0 || !this.escalator.available) {
      this.stats.layaOnlyCalls += 1;
      this.stats.questionsSaved += questions.length;
      return layaVerdict;
    }

    try {
      const escalated = await this.escalator.ask(state, uncertain);
      this.stats.escalatedCalls += 1;
      this.stats.questionsEscalated += uncertain.length;
      this.stats.questionsSaved += questions.length - uncertain.length;
      return {
        answers: { ...layaVerdict.answers, ...escalated.answers },
        // Report 'jev' when the hosted judge resolved the borderline verdict(s).
        source: Object.keys(escalated.answers).length > 0 ? escalated.source : layaVerdict.source,
      };
    } catch {
      // Escalation is strictly an enhancement: if Jev is over budget or times out,
      // keep Laya's calibrated answers honestly labelled as `laya`.
      this.stats.layaOnlyCalls += 1;
      this.stats.questionsSaved += questions.length;
      return layaVerdict;
    }
  }

  async verify(): Promise<{ model: string }> {
    return this.primary.available ? this.primary.verify() : this.escalator.verify();
  }
}

/**
 * Jev-first judge: Jev answers the full batch; Laya is a fallback, not an
 * escalation. This is the interactive default: the reader waits on a hosted
 * round trip (often sub-second) and only pays for Laya's $0 forward pass when
 * Jev is unavailable, over budget, rate-limited, or errors. A Jev busy signal
 * is an admission decision and must stay 429, so it is not swallowed here.
 */
export class JevFirstJudge implements JevJudge {
  readonly id: ScoreSource = 'jev';
  readonly label: string;
  private stats = {
    totalCalls: 0,
    jevCalls: 0,
    layaFallbacks: 0,
    escalatedCalls: 0,
    questionsEscalated: 0,
    questionsSaved: 0,
    lowConfidenceEscalated: 0,
    highRigorEscalated: 0,
    fallbackUnavailable: 0,
    fallbackEmpty: 0,
    fallbackBudget: 0,
    fallbackProvider: 0,
    fallbackLayaError: 0,
    fallbackOther: 0,
  };
  lastFallbackReason?: string;

  constructor(
    private readonly primary: JevJudge,
    private readonly fallback: JevJudge,
    options: { fallbackTimeoutMs?: number } = {}
  ) {
    this.label = `${primary.label} → ${fallback.label}`;
    const configured = Number(
      options.fallbackTimeoutMs ?? process.env.JEV_LAYA_FALLBACK_TIMEOUT_MS ?? 5000
    );
    this.fallbackTimeoutMs =
      Number.isFinite(configured) && configured > 0 ? configured : 5000;
  }

  private readonly fallbackTimeoutMs: number;

  get available(): boolean {
    return this.primary.available || this.fallback.available;
  }

  get reason(): string {
    return `Jev first, Laya fallback (${this.primary.reason}; ${this.fallback.reason})`;
  }

  get telemetry(): JudgeTelemetrySnapshot {
    return {
      ...this.stats,
      lastFallbackReason: this.lastFallbackReason,
      escalationRate: 0,
      jevCallsAvoided: 0,
    };
  }

  async ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    if (questions.length === 0) return { answers: {}, source: this.primary.id };
    this.stats.totalCalls += 1;

    if (!this.primary.available) {
      this.stats.layaFallbacks += 1;
      this.stats.fallbackUnavailable += 1;
      this.lastFallbackReason = 'unavailable';
      console.warn('[judge] Jev unavailable; falling back to Laya', {
        reason: this.primary.reason,
        questions: questions.length,
      });
      return this.fallbackForQuestions(state, questions, options);
    }

    try {
      const verdict = await this.primary.ask(state, questions, options);
      if (Object.keys(verdict.answers).length === 0) {
        this.stats.layaFallbacks += 1;
        this.stats.fallbackEmpty += 1;
        this.lastFallbackReason = 'empty';
        console.warn('[judge] Jev returned no answers; falling back to Laya', {
          questions: questions.length,
        });
        return this.fallbackForQuestions(state, questions, options);
      }
      this.stats.jevCalls += 1;
      // A successful Jev call must not leave a prior budget/provider fallback
      // label in telemetry; /health would otherwise look like a silent fallback
      // even though the current call was served by Jev.
      this.lastFallbackReason = undefined;
      return verdict;
    } catch (error) {
      // A saturated Jev gate is the caller's 429; do not silently spend Laya.
      if (error instanceof JevBusyError) throw error;
      if (error instanceof JevBudgetExhaustedError && options?.budgetFallback === false) {
        // Interactive weigh wants a fast derived result, not a sidecar wait.
        throw error;
      }
      this.stats.layaFallbacks += 1;
      if (error instanceof JevBudgetExhaustedError) {
        this.stats.fallbackBudget += 1;
        this.lastFallbackReason = 'budget';
      } else if (error instanceof JevProviderError) {
        this.stats.fallbackProvider += 1;
        this.lastFallbackReason = 'provider';
      } else {
        this.stats.fallbackOther += 1;
        this.lastFallbackReason = 'other';
      }
      console.warn('[judge] Jev failed; falling back to Laya', {
        name: error instanceof Error ? error.name : typeof error,
        message: error instanceof Error ? error.message : String(error),
        questions: questions.length,
      });
      return this.fallbackForQuestions(state, questions, options);
    }
  }

  /**
   * The Laya fallback is interactive: prune to the gate + two stances per text
   * and cap the batch at 8, then give the sidecar 2–5 s rather than the
   * 30 s large-batch budget. A timeout falls through to local/derived.
   */
  private async fallbackForQuestions(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    const pruned = pruneLayaQuestions(questions);
    this.stats.questionsSaved += questions.length - pruned.questions.length;
    try {
      return await this.fallback.ask(state, pruned.questions, {
        ...options,
        fallbackTimeoutMs: options?.fallbackTimeoutMs ?? this.fallbackTimeoutMs,
      });
    } catch (error) {
      this.stats.fallbackLayaError += 1;
      this.lastFallbackReason = 'laya_error';
      console.warn('[judge] Laya fallback failed', {
        name: error instanceof Error ? error.name : typeof error,
        message: error instanceof Error ? error.message : String(error),
        questions: pruned.questions.length,
      });
      throw error;
    }
  }

  async verify(): Promise<{ model: string }> {
    return this.primary.available ? this.primary.verify() : this.fallback.verify();
  }
}

/**
 * Laya-first judge that does not escalate by default. Laya is a $0 forward
 * pass; Jev is spent only when Laya confidence is below an explicit threshold
 * or the caller asked for high-rigor mode. The old Hybrid escalated every
 * borderline answer, which made a 20-question Laya batch cost 19s and then a
 * second Jev call — the worst of both.
 */
export class LayaFirstNoEscalateJudge implements JevJudge {
  readonly id: ScoreSource = 'laya';
  readonly label: string;
  private readonly escalateBelowConfidence: number;
  private readonly defaultHighRigor: boolean;
  private stats = {
    totalCalls: 0,
    jevCalls: 0,
    layaFallbacks: 0,
    layaOnlyCalls: 0,
    escalatedCalls: 0,
    questionsEscalated: 0,
    questionsSaved: 0,
    lowConfidenceEscalated: 0,
    highRigorEscalated: 0,
  };

  constructor(
    private readonly primary: JevJudge,
    private readonly escalator: JevJudge,
    options: { escalateBelowConfidence?: number; highRigor?: boolean } = {}
  ) {
    const configured = Number(options.escalateBelowConfidence ?? process.env.LAYA_ESCALATE_BELOW_CONFIDENCE ?? 0.2);
    this.escalateBelowConfidence = Number.isFinite(configured) && configured >= 0 ? configured : 0.2;
    this.defaultHighRigor = Boolean(options.highRigor);
    this.label = `${primary.label} → Jev (low confidence only)`;
  }

  get available(): boolean {
    return this.primary.available || this.escalator.available;
  }

  get reason(): string {
    return `Laya first (${this.primary.reason}); Jev only below ${this.escalateBelowConfidence} confidence or high-rigor`;
  }

  get telemetry(): JudgeTelemetrySnapshot {
    return {
      ...this.stats,
      escalationRate: this.stats.totalCalls > 0 ? Number(((this.stats.escalatedCalls / this.stats.totalCalls) * 100).toFixed(2)) : 0,
      jevCallsAvoided: this.stats.layaOnlyCalls,
    };
  }

  async ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    if (questions.length === 0) return { answers: {}, source: this.primary.id };
    this.stats.totalCalls += 1;

    if (!this.primary.available) {
      return this.askJevFallback(state, questions, options);
    }

    let layaVerdict: JevVerdict;
    try {
      layaVerdict = await this.primary.ask(state, questions, options);
    } catch {
      // Laya failed for this batch: spend Jev on a pruned batch rather than
      // returning silence or sending the whole batch to a second engine.
      return this.askJevFallback(state, questions, options);
    }

    const highRigor = Boolean(options?.highRigor ?? this.defaultHighRigor);
    const targets = highRigor
      ? questions
      : questions.filter((question) => {
          const answer = layaVerdict.answers[question.id];
          return !answer || answer.confidence < this.escalateBelowConfidence;
        });
    const reason: 'low_confidence' | 'high_rigor' = highRigor ? 'high_rigor' : 'low_confidence';

    if (targets.length === 0 || !this.escalator.available) {
      this.stats.layaOnlyCalls += 1;
      this.stats.layaFallbacks += 1;
      this.stats.questionsSaved += questions.length;
      return layaVerdict;
    }

    try {
      const escalated = await this.escalator.ask(state, targets, options);
      this.stats.escalatedCalls += 1;
      this.stats.questionsEscalated += targets.length;
      this.stats.questionsSaved += questions.length - targets.length;
      if (reason === 'high_rigor') this.stats.highRigorEscalated += 1;
      else this.stats.lowConfidenceEscalated += 1;
      recordJudgeEscalation({
        feature: options?.feature ?? 'judge',
        reason,
        questionsTotal: questions.length,
        questionsEscalated: targets.length,
        questionsSaved: questions.length - targets.length,
      });
      return {
        answers: { ...layaVerdict.answers, ...escalated.answers },
        source: Object.keys(escalated.answers).length > 0 ? escalated.source : layaVerdict.source,
      };
    } catch {
      // Escalation is an enhancement: keep Laya's answers honestly labelled.
      this.stats.layaFallbacks += 1;
      this.stats.questionsSaved += questions.length;
      return layaVerdict;
    }
  }

  /**
   * Spend Jev for a Laya failure on a pruned interactive batch. The cap keeps a
   * large Laya outage from turning into a full second model call; a busy Jev
   * gate still surfaces as 429, and a Jev budget/provider error reaches askJev's
   * derived fallback.
   */
  private askJevFallback(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    const pruned = pruneLayaQuestions(questions);
    this.stats.questionsSaved += questions.length - pruned.questions.length;
    this.stats.layaFallbacks += 1;
    this.stats.jevCalls += 1;
    return this.escalator.ask(state, pruned.questions, options);
  }

  async verify(): Promise<{ model: string }> {
    return this.primary.available ? this.primary.verify() : this.escalator.verify();
  }
}

let judge: JevJudge | null = null;
let activeLayaJudge: LayaJudge | null = null;

/**
 * The engines, in the order they are tried.
 *
 * Supports `JUDGE_POLICY` (and the legacy `JUDGE_MODE` alias):
 *   - `jev-first` (default): Jev answers the batch; Laya is a fallback, not an
 *     escalation. Jev busy stays 429; budget/provider errors fall to Laya.
 *   - `laya-first`: Laya answers; Jev is spent only below an explicit confidence
 *     threshold or when the caller requests high-rigor mode.
 *   - `laya-only`: Laya -> LocalNeuralJudge (never instantiates Jev).
 *   - `derived-only`: LocalNeuralJudge only (no hosted/Laya inference).
 */
function buildChain(): JevJudge[] {
  const chain: JevJudge[] = [];

  const layaJudge = new LayaJudge();
  const localJudge = new LocalNeuralJudge();
  // The ONNX cross-encoder owns a multi-GB native arena and blocked the event
  // loop long enough to take /health and /ready down. Keep it available for
  // local development and tests, but do not let a stray production secret
  // re-enable it in the API process; run it as a separate memory-capped
  // service if it is ever needed in production.
  const localJudgeAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_LOCAL_JUDGE === '1';
  const layaJudgeAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_LAYA === '1';

  const useLaya = layaJudgeAllowed && layaJudge.available;
  const rawPolicy = (process.env.JUDGE_POLICY ?? process.env.JUDGE_MODE ?? '')
    .trim()
    .toLowerCase()
    .replace(/-/g, '_');
  const mode =
    rawPolicy === 'jev_first' || rawPolicy === 'laya_first' || rawPolicy === 'laya_only' || rawPolicy === 'derived_only'
      ? rawPolicy
      : 'jev_first';

  // In `laya-only` mode, never instantiate SdkJudge even if TYPESAFE_API_KEY
  // happens to be set in the environment — guarantees $0.00 hosted spend.
  if (mode === 'laya_only') {
    if (useLaya) {
      chain.push(layaJudge);
      activeLayaJudge = layaJudge;
    } else {
      activeLayaJudge = null;
    }
    if (localJudgeAllowed && localJudge.available) chain.push(localJudge);
    return chain;
  }

  // `derived_only` is a hard zero-inference mode: no Laya, no hosted judge.
  if (mode === 'derived_only') {
    activeLayaJudge = null;
    if (localJudgeAllowed && localJudge.available) chain.push(localJudge);
    return chain;
  }

  const apiKey = process.env.TYPESAFE_API_KEY?.trim();
  const jevJudge: JevJudge =
    apiKey && !apiKey.startsWith('your_')
      ? new SdkJudge(
          new TypeSafeClient({
            apiKey,
            timeout: Number(process.env.TYPESAFE_TIMEOUT_MS ?? 4000),
            retry: { maxRetries: Number(process.env.TYPESAFE_MAX_RETRIES ?? 0) },
          })
        )
      : new UnavailableJudge(apiKey ? 'TYPESAFE_API_KEY is a placeholder' : 'TYPESAFE_API_KEY is not set');

  if (mode === 'laya_first' && useLaya) {
    if (jevJudge.available) {
      chain.push(
        new LayaFirstNoEscalateJudge(layaJudge, jevJudge, {
          escalateBelowConfidence: Number(process.env.LAYA_ESCALATE_BELOW_CONFIDENCE ?? 0.2),
        })
      );
    } else {
      chain.push(layaJudge);
    }
    activeLayaJudge = layaJudge;
  } else if (useLaya) {
    chain.push(new JevFirstJudge(jevJudge, layaJudge));
    activeLayaJudge = layaJudge;
  } else {
    chain.push(jevJudge);
  }

  if (localJudgeAllowed && localJudge.available) {
    chain.push(localJudge);
  }

  return chain;
}

export function getJevJudge(): JevJudge {
  if (!judge) judge = new ChainedJudge(buildChain());
  return judge;
}

/** The chain's composition, for /health. */
export function describeJudgeChain(): Array<{ id: ScoreSource; label: string; available: boolean; reason: string }> {
  const current = getJevJudge();
  return current instanceof ChainedJudge ? current.describe() : [{ id: current.id, label: current.label, available: current.available, reason: current.reason }];
}

/** Per-engine counters, flattened for /ops (per-process; resets with the API). */
export function getJudgeTelemetry(): JudgeTelemetryEntry[] {
  const current = getJevJudge();
  const judges = current instanceof ChainedJudge ? current.engineJudges : [current];
  return judges.map((judge) => ({
    id: judge.id,
    label: judge.label,
    telemetry: (judge as { telemetry?: unknown }).telemetry,
  }));
}

/** Last budget/provider/empty fallback reason, without any spend amounts. */
export function getLastFallbackReason(): string | null {
  for (const entry of getJudgeTelemetry()) {
    const telemetry = entry.telemetry as { lastFallbackReason?: string } | undefined;
    if (telemetry?.lastFallbackReason) return telemetry.lastFallbackReason;
  }
  return null;
}

export interface LayaStatus {
  enabled: boolean;
  allowed: boolean;
  configured: boolean;
  mode: 'sidecar' | 'in-process' | 'disabled';
  circuit: 'closed' | 'open';
  consecutiveFailures: number;
  inFlight: number;
  cache: { size: number; hits: number; misses: number; hitRate: number };
  reason: string;
  disabledReason: string | null;
  guardFlags: { ALLOW_LAYA: string | null; LOCAL_JUDGE_ENABLED: string | null };
  sidecarConfigured: boolean;
  costPerCallConfigured: boolean;
  calls: number;
  success: number;
  errors: number;
  cacheHits: number;
  latencyMsSum: number;
  latencyP50Ms?: number;
  latencyP95Ms?: number;
  latencySamples?: number;
  costUsd: number;
}

function layaMetricsFields(): Pick<
  LayaStatus,
  'calls' | 'success' | 'errors' | 'cacheHits' | 'latencyMsSum' | 'latencyP50Ms' | 'latencyP95Ms' | 'latencySamples' | 'costUsd'
> {
  const metrics = getLayaMetrics();
  const calls =
    metrics.callsByOutcome.success +
    metrics.callsByOutcome.error +
    metrics.callsByOutcome.cache_hit;
  return {
    calls,
    success: metrics.callsByOutcome.success,
    errors: metrics.callsByOutcome.error,
    cacheHits: metrics.callsByOutcome.cache_hit,
    latencyMsSum: metrics.latencyMsSum,
    latencyP50Ms: metrics.latencyP50Ms,
    latencyP95Ms: metrics.latencyP95Ms,
    latencySamples: metrics.latencySamples,
    costUsd: metrics.costUsd,
  };
}

/**
 * Laya is a feature, not an inference: production keeps it off unless
 * ALLOW_LAYA=1, and the active chain must actually contain it. /health and
 * /api/admin/ops use this so a constructed-but-unused Laya judge cannot show
 * as enabled.
 */
export function getLayaStatus(): LayaStatus {
  const allowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_LAYA === '1';
  const judge = activeLayaJudge;
  const guardFlags = {
    ALLOW_LAYA: process.env.ALLOW_LAYA ?? null,
    LOCAL_JUDGE_ENABLED: process.env.LOCAL_JUDGE_ENABLED ?? null,
  };
  const sidecarConfigured = Boolean(
    (process.env.LAYA_URL?.trim() || process.env.LAYA_BASE_URL?.trim()) && !process.env.LAYA_FORCE_INPROCESS
  );
  const costPerCallConfigured = Number(process.env.LAYA_COST_PER_CALL_USD ?? 0) > 0;
  const metrics = layaMetricsFields();

  if (!allowed) {
    setLayaEnabled(0);
    return {
      enabled: false,
      allowed: false,
      configured: false,
      mode: 'disabled',
      circuit: 'closed',
      consecutiveFailures: 0,
      inFlight: 0,
      cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
      reason: 'Disabled in production by ALLOW_LAYA guard',
      disabledReason: 'Disabled in production by ALLOW_LAYA guard',
      guardFlags,
      sidecarConfigured,
      costPerCallConfigured,
      ...metrics,
    };
  }

  if (!judge) {
    setLayaEnabled(0);
    const noSidecar = Boolean(process.env.ALLOW_LAYA === '1' && !sidecarConfigured);
    const reason = noSidecar
      ? 'Laya is not in the active judge chain; ALLOW_LAYA=1 requires LAYA_URL/LAYA_BASE_URL or a runner'
      : 'Laya is not in the active judge chain';
    return {
      enabled: false,
      allowed: true,
      configured: false,
      mode: 'disabled',
      circuit: 'closed',
      consecutiveFailures: 0,
      inFlight: 0,
      cache: { size: 0, hits: 0, misses: 0, hitRate: 0 },
      reason,
      disabledReason: reason,
      guardFlags,
      sidecarConfigured,
      costPerCallConfigured,
      ...metrics,
    };
  }

  const health = layaHealth();
  const status: LayaStatus = {
    enabled: health.configured,
    allowed: true,
    configured: health.configured,
    mode: health.mode,
    circuit: health.circuit,
    consecutiveFailures: health.consecutiveFailures,
    inFlight: health.inFlight,
    cache: health.cache,
    reason: judge.reason,
    disabledReason: health.configured ? null : judge.reason,
    guardFlags,
    sidecarConfigured,
    costPerCallConfigured,
    ...metrics,
  };
  setLayaEnabled(status.enabled ? 1 : 0);
  return status;
}

/**
 * Replace the judge. Tests pass a stub to exercise the fallback paths, including
 * the degraded ones, without a key or network access.
 */
export function setJevJudge(next: JevJudge | null): void {
  judge = next;
}

/** Reset the memoized chain so the next call re-reads the environment. */
export function resetJevJudge(): void {
  judge = null;
  activeLayaJudge = null;
}
