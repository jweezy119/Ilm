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

export interface JevJudge {
  /** Stable id, and the value reported as `source` when this engine answers. */
  readonly id: ScoreSource;
  /** Human-readable name, for /health and the settings page. */
  readonly label: string;
  /** Ask every question against the same state in a single request. */
  ask(state: EntryType, questions: JevQuestion[]): Promise<JevVerdict>;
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

  async ask(state: EntryType, questions: JevQuestion[]): Promise<JevVerdict> {
    const failures: string[] = [];

    for (const judge of this.judges) {
      if (!judge.available) {
        failures.push(`${judge.label} unavailable (${judge.reason})`);
        continue;
      }

      try {
        const verdict = await judge.ask(state, questions);
        if (Object.keys(verdict.answers).length > 0) return verdict;
        failures.push(`${judge.label} returned no answers`);
      } catch (error) {
        failures.push(`${judge.label} failed: ${(error as Error).message}`);
      }
    }

    throw new Error(`Every judge failed — ${failures.join('; ')}`);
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

  async ask(state: EntryType, questions: JevQuestion[]): Promise<JevVerdict> {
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
    let startedAt = 0;
    try {
      reservation = await reserveJevCall(estimatedInputTokens);
      if (!reservation) {
        recordJevBudgetExhausted();
        throw new JevBudgetExhaustedError(
          `Judge budget reached (${judgeBudget().spentUsd.toFixed(4)} spent)`
        );
      }

      const startedAt = Date.now();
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

let judge: JevJudge | null = null;
let activeLayaJudge: LayaJudge | null = null;

/**
 * The engines, in the order they are tried.
 *
 * Supports `JUDGE_MODE`:
 *   - `laya-first` (default when Laya is enabled): Laya (+ confidence-gated Jev escalation) -> LocalNeuralJudge
 *   - `jev-first` (default when Laya is off): Jev -> Laya -> LocalNeuralJudge
 *   - `laya-only`: Laya -> LocalNeuralJudge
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
  const rawMode = (process.env.JUDGE_MODE ?? '').trim().toLowerCase();
  const mode =
    rawMode === 'laya-first' || rawMode === 'jev-first' || rawMode === 'laya-only'
      ? rawMode
      : useLaya
        ? 'laya-first'
        : 'jev-first';

  // In `laya-only` mode, never instantiate SdkJudge even if TYPESAFE_API_KEY
  // happens to be set in the environment — guarantees $0.00 hosted spend.
  if (mode === 'laya-only') {
    if (useLaya) {
      chain.push(layaJudge);
      activeLayaJudge = layaJudge;
    } else {
      activeLayaJudge = null;
    }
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

  if (mode === 'laya-first' && useLaya) {
    if (jevJudge.available) {
      chain.push(new HybridEscalationJudge(layaJudge, jevJudge));
    } else {
      chain.push(layaJudge);
    }
    activeLayaJudge = layaJudge;
  } else {
    chain.push(jevJudge);
    if (useLaya) {
      chain.push(layaJudge);
      activeLayaJudge = layaJudge;
    } else {
      activeLayaJudge = null;
    }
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
  costUsd: number;
}

function layaMetricsFields(): Pick<LayaStatus, 'calls' | 'success' | 'errors' | 'cacheHits' | 'latencyMsSum' | 'costUsd'> {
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
