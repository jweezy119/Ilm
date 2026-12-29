/**
 * Laya System-1 Decision Judge (`source: 'laya'`)
 *
 * Wraps `@receptron/laya` (open-source ModernBERT-large non-autoregressive
 * System-1 decision model running via ONNX Runtime) or a remote Laya HTTP
 * sidecar (`LAYA_URL`).
 *
 * Zero-cost reliability & safety features:
 *   1. RAM Safety Guard: refuses in-process ONNX on < 3.5 GiB machines (like
 *      1 GB Fly.io VMs) unless `LAYA_FORCE_INPROCESS=1`, preventing OOM kills.
 *   2. Circuit Breaker: opens for 60s after 2 consecutive failures/timeouts so
 *      an offline or sleeping free sidecar fails fast in 0ms to LocalNeuralJudge
 *      or deterministic `derived` scoring.
 *   3. LRU Verdict Cache: caches identical (state, questions) hashes in memory
 *      so shared links and repeat queries cost 0ms and 0 CPU.
 *   4. Concurrency Cap: bounds concurrent ONNX passes (`LAYA_MAX_CONCURRENT`,
 *      default 2) so traffic bursts cannot saturate CPU or RAM.
 *   5. Bearer Auth (`LAYA_TOKEN`): secures a public free-tunnel / HF Space sidecar.
 */

import { createHash } from 'node:crypto';
import os from 'node:os';
import type {
  EntryType,
  JevAnswer,
  JevJudge,
  JevQuestion,
  JevVerdict,
  JudgeAskOptions,
} from './typesafe-client';
import type { ScoreSource } from '@ilm/shared';
import { LruCache } from '../lib/corpus-cache';
import { recordLayaCall } from './laya-metrics';

export type LayaQuestionPayload =
  | { type: 'choice'; instructions: string | object; criteria: Record<string, string | null> | string[] }
  | { type: 'score'; instructions: string | object; criteria: string[] }
  | { type: 'noul'; instructions: string | object; criteria?: { true?: string; false?: string } };

export type LayaRawAnswer = {
  type?: 'choice' | 'score' | 'noul';
  choice?: string;
  score?: number;
  noul?: number;
  probability?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
  answer_confidence?: number;
  rl_agent?: { act_probability?: number };
};

export type LayaRunnerResult =
  | { model?: string; answers: Record<string, LayaRawAnswer> }
  | Record<string, LayaRawAnswer>;

export type LayaRunner = (
  state: unknown,
  questions: Record<string, LayaQuestionPayload>
) => Promise<LayaRunnerResult>;

export interface LayaJudgeOptions {
  enabled?: boolean;
  url?: string;
  token?: string;
  modelDir?: string;
  repo?: string;
  timeoutMs?: number;
  maxConcurrent?: number;
  failureThreshold?: number;
  cooldownMs?: number;
  /** Override detected system RAM (bytes) for testing the RAM safety guard. */
  totalMemoryBytes?: number;
  /** Disable LRU caching (e.g. in specific unit tests). */
  cacheEnabled?: boolean;
  /** Model sent to an HTTP sidecar. Defaults to LAYA_SIDECAR_MODEL or multilingual. */
  sidecarModel?: string;
  /** Questions above this size use the larger large-batch timeout (default 8). */
  largeBatchQuestionThreshold?: number;
  /** Timeout for large batches (default 30s). */
  largeBatchTimeoutMs?: number;
  runner?: LayaRunner;
}

const MIN_INPROCESS_RAM_BYTES = 3.5 * 1024 * 1024 * 1024; // 3.5 GiB
const DEFAULT_COOLDOWN_MS = 60_000;
const DEFAULT_FAILURE_THRESHOLD = 2;

const verdictCache = new LruCache<JevVerdict>({ ttlMs: 10 * 60_000, max: 256 });

export function clearLayaCache(): void {
  verdictCache.clear();
}

// Track the most recently constructed active judge's telemetry for /health.
let activeLayaTelemetry: (() => LayaHealthSnapshot) | null = null;

export interface LayaHealthSnapshot {
  configured: boolean;
  mode: 'sidecar' | 'in-process' | 'disabled';
  circuit: 'closed' | 'open';
  consecutiveFailures: number;
  inFlight: number;
  cache: { size: number; hits: number; misses: number; hitRate: number };
}

export function layaHealth(): LayaHealthSnapshot {
  if (activeLayaTelemetry) return activeLayaTelemetry();
  return {
    configured: false,
    mode: 'disabled',
    circuit: 'closed',
    consecutiveFailures: 0,
    inFlight: 0,
    cache: verdictCache.stats,
  };
}

function toLayaInstruction(entry: EntryType): string | object {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object') return entry as object;
  return String(entry ?? '');
}

function toStringCriteria(
  raw: Record<string, unknown> | string[]
): Record<string, string | null> | string[] {
  if (Array.isArray(raw)) return raw.map(String);
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw)) {
    out[k] = v == null ? null : typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}

/** Convert Ilm's JevQuestion[] into `@receptron/laya`'s exact `Question` map. */
export function toLayaQuestions(questions: JevQuestion[]): Record<string, LayaQuestionPayload> {
  const out: Record<string, LayaQuestionPayload> = {};
  for (const q of questions) {
    const instructions = toLayaInstruction(q.instructions);
    if (q.kind === 'score') {
      out[q.id] = { type: 'score', instructions, criteria: q.criteria };
    } else if (q.kind === 'choice') {
      out[q.id] = {
        type: 'choice',
        instructions,
        criteria: toStringCriteria(q.criteria as unknown as Record<string, unknown> | string[]),
      };
    } else {
      const criteria = q.criteria
        ? {
            ...(q.criteria.true !== undefined
              ? { true: typeof q.criteria.true === 'string' ? q.criteria.true : JSON.stringify(q.criteria.true) }
              : {}),
            ...(q.criteria.false !== undefined
              ? { false: typeof q.criteria.false === 'string' ? q.criteria.false : JSON.stringify(q.criteria.false) }
              : {}),
          }
        : undefined;
      out[q.id] = { type: 'noul', instructions, ...(criteria ? { criteria } : {}) };
    }
  }
  return out;
}

function extractAnswersMap(result: LayaRunnerResult): Record<string, LayaRawAnswer> {
  if (result && typeof result === 'object' && 'answers' in result && result.answers && typeof result.answers === 'object') {
    return result.answers as Record<string, LayaRawAnswer>;
  }
  return result as Record<string, LayaRawAnswer>;
}

/** Convert `@receptron/laya`'s raw answer map into Ilm's normalized `JevAnswer` map. */
export function fromLayaAnswers(
  questions: JevQuestion[],
  raw: Record<string, LayaRawAnswer>
): Record<string, JevAnswer> {
  const out: Record<string, JevAnswer> = {};
  for (const q of questions) {
    const ans = raw[q.id];
    if (!ans) continue;

    if (q.kind === 'noul') {
      const p = typeof ans.noul === 'number' ? ans.noul : typeof ans.probability === 'number' ? ans.probability : 0;
      const clamped = Math.max(0, Math.min(1, p));
      const actProb = ans.rl_agent?.act_probability;
      const baseConf = typeof ans.answer_confidence === 'number' ? ans.answer_confidence : Math.max(clamped, 1 - clamped);
      out[q.id] = {
        value: clamped,
        probabilities: { true: clamped, false: 1 - clamped },
        confidence: typeof actProb === 'number' ? Math.min(baseConf, actProb) : baseConf,
      };
      continue;
    }

    const probabilities = ans.probabilities ?? {};
    if (q.kind === 'score') {
      const levelCount = q.criteria.length;
      const rawScore = typeof ans.score === 'number' ? ans.score : 0;
      const normalized = levelCount > 1 ? rawScore / (levelCount - 1) : rawScore;
      const conf =
        typeof ans.confidence === 'number'
          ? ans.confidence
          : typeof ans.answer_confidence === 'number'
            ? ans.answer_confidence
            : 0.7;
      out[q.id] = {
        value: Math.max(0, Math.min(1, normalized)),
        probabilities,
        confidence: conf,
      };
      continue;
    }

    const topProb =
      ans.choice && typeof probabilities[ans.choice] === 'number'
        ? probabilities[ans.choice]
        : Math.max(0, ...Object.values(probabilities));
    const conf =
      typeof ans.confidence === 'number'
        ? ans.confidence
        : typeof ans.answer_confidence === 'number'
          ? ans.answer_confidence
          : topProb;
    out[q.id] = {
      value: Math.max(0, Math.min(1, topProb)),
      probabilities,
      confidence: conf,
      choice: ans.choice,
    };
  }
  return out;
}

/**
 * Confidence gate for hybrid Laya-first -> Jev escalation.
 * Returns true when Laya's answer sits in the uncertain/borderline band.
 */
export function isUncertainAnswer(
  q: JevQuestion,
  answer: JevAnswer | undefined,
  thresholds: { noulLow?: number; noulHigh?: number; choiceMinMargin?: number; scoreMinConfidence?: number } = {}
): boolean {
  if (!answer) return true;
  const noulLow = thresholds.noulLow ?? 0.35;
  const noulHigh = thresholds.noulHigh ?? 0.65;
  const choiceMinMargin = thresholds.choiceMinMargin ?? 0.15;
  const scoreMinConfidence = thresholds.scoreMinConfidence ?? 0.45;

  if (q.kind === 'noul') {
    return answer.value >= noulLow && answer.value <= noulHigh;
  }

  if (q.kind === 'choice') {
    const probs = Object.values(answer.probabilities).sort((a, b) => b - a);
    if (probs.length >= 2) {
      return probs[0] - probs[1] < choiceMinMargin;
    }
    return answer.confidence < 0.55;
  }

  return answer.confidence > 0 && answer.confidence < scoreMinConfidence;
}

type LoadedLaya = {
  modelDir: string;
  systemOne: (
    state: unknown,
    questions: Record<string, LayaQuestionPayload>
  ) => Promise<{ model: string; answers: Record<string, LayaRawAnswer> }>;
};

let layaInstancePromise: Promise<LoadedLaya> | null = null;

async function loadInProcessLaya(opts: { modelDir?: string; repo?: string }): Promise<LoadedLaya> {
  if (!layaInstancePromise) {
    layaInstancePromise = (async () => {
      const pkgName = '@receptron/laya';
      const mod = (await import(/* @vite-ignore */ pkgName)) as {
        Laya?: {
          load: (loadOpts?: { modelDir?: string; repo?: string; cacheDir?: string }) => Promise<LoadedLaya>;
        };
      };
      if (!mod?.Laya?.load) {
        throw new Error('@receptron/laya is installed but did not export Laya.load');
      }
      const cacheDir = process.env.LOCAL_MODEL_CACHE_DIR?.trim() || undefined;
      return mod.Laya.load({
        ...(opts.modelDir ? { modelDir: opts.modelDir } : {}),
        ...(opts.repo ? { repo: opts.repo } : {}),
        ...(cacheDir ? { cacheDir } : {}),
      });
    })().catch((err) => {
      layaInstancePromise = null;
      throw err;
    });
  }
  return layaInstancePromise;
}

async function runLayaHttp(
  url: string,
  state: unknown,
  questions: Record<string, LayaQuestionPayload>,
  timeoutMs: number,
  token?: string,
  model?: string,
): Promise<LayaRunnerResult> {
  const endpoint = url.replace(/\/+$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const body: Record<string, unknown> = { state, questions };
  // Pin the sidecar to the configured checkpoint. Without this the server's
  // language router may swap in its English encoder and reload a second model,
  // which contradicts LAYA_MAX_LOADED=1 and causes a cold reload per language.
  if (model) body.model = model;

  const res = await fetch(`${endpoint}/v1/systemone`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Laya sidecar HTTP ${res.status}`);
  }
  return (await res.json()) as LayaRunnerResult;
}

function hashPayload(state: unknown, questions: Record<string, LayaQuestionPayload>): string {
  return createHash('sha256').update(JSON.stringify({ state, questions })).digest('hex');
}

/** Race a promise against a timeout and clear the timer when it settles. */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export class LayaJudge implements JevJudge {
  readonly id: ScoreSource = 'laya';
  readonly label: string;
  readonly available: boolean;
  readonly reason: string;
  private readonly url?: string;
  private readonly token?: string;
  private readonly modelDir?: string;
  private readonly repo?: string;
  private readonly timeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly cacheEnabled: boolean;
  private readonly costPerCall: number;
  private readonly sidecarModel: string;
  private readonly largeBatchQuestionThreshold: number;
  private readonly largeBatchTimeoutMs: number;
  private readonly runner?: LayaRunner;

  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  private inFlight = 0;

  constructor(options: LayaJudgeOptions = {}) {
    this.url = options.url ?? process.env.LAYA_URL?.trim() ?? process.env.LAYA_BASE_URL?.trim();
    this.token = options.token ?? process.env.LAYA_TOKEN?.trim();
    this.modelDir = options.modelDir ?? process.env.LAYA_MODEL_DIR?.trim();
    this.repo = options.repo ?? process.env.LAYA_MODEL?.trim();
    this.timeoutMs = options.timeoutMs ?? Number(process.env.LAYA_TIMEOUT_MS ?? 2500);
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? Number(process.env.LAYA_MAX_CONCURRENT ?? 2));
    this.failureThreshold = options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.cacheEnabled = options.cacheEnabled ?? true;
    this.costPerCall = Math.max(0, Number(process.env.LAYA_COST_PER_CALL_USD ?? 0));
    this.sidecarModel =
      options.sidecarModel ?? process.env.LAYA_SIDECAR_MODEL?.trim() ?? 'multilingual';
    this.runner = options.runner;

    const threshold =
      options.largeBatchQuestionThreshold ??
      Number(process.env.LAYA_LARGE_BATCH_QUESTION_THRESHOLD ?? 8);
    this.largeBatchQuestionThreshold =
      Number.isFinite(threshold) && threshold > 0 ? Math.floor(threshold) : 8;
    const largeTimeout =
      options.largeBatchTimeoutMs ??
      Number(process.env.LAYA_LARGE_BATCH_TIMEOUT_MS ?? 30_000);
    this.largeBatchTimeoutMs = Math.max(
      this.timeoutMs,
      Number.isFinite(largeTimeout) && largeTimeout > 0 ? largeTimeout : 30_000
    );

    const envEnabled =
      process.env.LAYA_ENABLED === '1' ||
      process.env.LAYA_ENABLED?.toLowerCase() === 'true';
    const forceInProcess = process.env.LAYA_FORCE_INPROCESS === '1';

    const requested = options.enabled ?? (Boolean(this.runner) || Boolean(this.url) || envEnabled);
    const totalMem = options.totalMemoryBytes ?? os.totalmem();

    // Production never loads local ONNX in the API process. A stray ALLOW_LAYA=1
    // without LAYA_URL/LAYA_BASE_URL must fail closed to disabled, not try to
    // allocate a multi-GB model on the 3 GB API machine.
    if (process.env.NODE_ENV === 'production' && !this.runner && !this.url) {
      this.available = false;
      this.label = 'Laya (ONNX)';
      this.reason = 'in-process Laya/ONNX disabled in production; use a sidecar with LAYA_URL or LAYA_BASE_URL';
    } else if (requested && !this.runner && !this.url && !forceInProcess && totalMem < MIN_INPROCESS_RAM_BYTES) {
      this.available = false;
      this.label = 'Laya (ONNX)';
      this.reason = `insufficient RAM for in-process ONNX (${(totalMem / 1024 ** 3).toFixed(1)} GiB < 3.5 GiB; set LAYA_URL for a sidecar)`;
    } else {
      this.available = requested;
      this.label = this.url ? 'Laya (sidecar)' : 'Laya (ONNX)';
      this.reason = !requested
        ? 'LAYA_ENABLED is not set and LAYA_URL is unset'
        : this.url
          ? `sidecar ${this.url}`
          : this.modelDir
            ? `in-process ONNX (${this.modelDir})`
            : this.repo
              ? `in-process ONNX (${this.repo})`
              : 'in-process ONNX (receptron/laya-onnx)';
    }

    if (!this.runner) {
      activeLayaTelemetry = () => ({
        configured: this.available,
        mode: !this.available ? 'disabled' : this.url ? 'sidecar' : 'in-process',
        circuit: Date.now() < this.circuitOpenUntil ? 'open' : 'closed',
        consecutiveFailures: this.consecutiveFailures,
        inFlight: this.inFlight,
        cache: verdictCache.stats,
      });
    }
  }

  get circuitOpen(): boolean {
    return Date.now() < this.circuitOpenUntil;
  }

  async ask(
    state: EntryType,
    questions: JevQuestion[],
    options?: JudgeAskOptions
  ): Promise<JevVerdict> {
    if (!this.available) throw new Error(`LayaJudge unavailable: ${this.reason}`);
    if (questions.length === 0) return { answers: {}, source: this.id };

    const startedAt = Date.now();
    const layaQuestions = toLayaQuestions(questions);
    const cacheKey = this.cacheEnabled ? hashPayload(state, layaQuestions) : null;
    if (cacheKey) {
      const hit = verdictCache.get(cacheKey);
      if (hit) {
        recordLayaCall('cache_hit', 0, Date.now() - startedAt);
        return hit;
      }
    }

    // Fail-fast in 0ms while circuit breaker is open so users never wait on a sleeping sidecar.
    if (this.circuitOpen) {
      throw new Error('Laya circuit breaker open (cooling down before retry)');
    }

    if (this.inFlight >= this.maxConcurrent) {
      throw new Error(`Laya concurrency limit reached (${this.maxConcurrent})`);
    }

    // Large batches need a longer per-request budget: a 20-question weigh is a
    // single CPU batch on the 2 vCPU sidecar, not 20 independent calls. An
    // explicit interactive fallback budget wins because Jev-first must not
    // wait for the large-batch budget after a Jev failure.
    const requestTimeoutMs =
      options?.fallbackTimeoutMs ??
      (questions.length > this.largeBatchQuestionThreshold
        ? this.largeBatchTimeoutMs
        : this.timeoutMs);

    this.inFlight += 1;
    try {
      let rawResult: LayaRunnerResult;
      if (this.runner) {
        rawResult = await withTimeout(this.runner(state, layaQuestions), requestTimeoutMs, 'Laya runner');
      } else if (this.url) {
        rawResult = await runLayaHttp(
          this.url,
          state,
          layaQuestions,
          requestTimeoutMs,
          this.token,
          this.sidecarModel,
        );
      } else {
        const instance = await loadInProcessLaya({ modelDir: this.modelDir, repo: this.repo });
        rawResult = await withTimeout(
          instance.systemOne(state, layaQuestions),
          requestTimeoutMs,
          'Laya ONNX',
        );
      }

      // Healthy call resets the breaker.
      this.consecutiveFailures = 0;
      this.circuitOpenUntil = 0;

      const verdict: JevVerdict = {
        answers: fromLayaAnswers(questions, extractAnswersMap(rawResult)),
        source: this.id,
      };
      if (cacheKey && Object.keys(verdict.answers).length > 0) {
        verdictCache.set(cacheKey, verdict);
      }
      recordLayaCall('success', this.costPerCall, Date.now() - startedAt);
      return verdict;
    } catch (error) {
      console.error('[laya] call failed', {
        message: error instanceof Error ? error.message : String(error),
        feature: options?.feature ?? 'other',
        questions: layaQuestions.length,
        timeoutMs: requestTimeoutMs,
        consecutiveFailures: this.consecutiveFailures + 1,
        circuitOpen: Date.now() < this.circuitOpenUntil,
        sidecarConfigured: Boolean(this.url || this.runner),
      });
      recordLayaCall('error', 0, Date.now() - startedAt);
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= this.failureThreshold) {
        this.circuitOpenUntil = Date.now() + this.cooldownMs;
      }
      throw error;
    } finally {
      this.inFlight -= 1;
    }
  }

  async verify(): Promise<{ model: string }> {
    if (!this.available) throw new Error(`LayaJudge unavailable: ${this.reason}`);
    return { model: this.modelDir ?? this.repo ?? (this.url ? `laya-sidecar:${this.url}` : 'receptron/laya-onnx') };
  }
}
