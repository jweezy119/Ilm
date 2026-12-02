/**
 * Laya System-1 Decision Judge (`source: 'laya'`)
 *
 * Wraps `@receptron/laya` (open-source ModernBERT-large non-autoregressive
 * System-1 decision model running via ONNX Runtime) or a remote Laya HTTP
 * sidecar (`LAYA_URL`).
 *
 * Matches `@receptron/laya@0.2.0`'s exact `systemOne(state, questions)` API,
 * which mirrors TypeSafe Jev's three primitives (`choice`, `score`, `noul`)
 * in a single forward pass (~40–150 ms, $0 token cost, zero generated prose)
 * and returns `{ model, answers, usage }`.
 *
 * Graceful degradation & Fly.io 1 GB VM safety:
 *   - Disabled by default unless `LAYA_ENABLED=1` (in-process ONNX) or
 *     `LAYA_URL` (HTTP sidecar) is configured.
 *   - Dynamic `import('@receptron/laya')` is lazy-loaded on first use so weights
 *     never load on boot.
 *   - Supports confidence-gated escalation: `isUncertainAnswer` checks both
 *     Laya's calibrated probability band AND its native `rl_agent.act_probability`
 *     abstention signal so `HybridEscalationJudge` escalates only uncertain IDs
 *     to Jev.
 */

import type { EntryType, JevAnswer, JevJudge, JevQuestion, JevVerdict } from './typesafe-client';
import type { ScoreSource } from '@ilm/shared';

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
  modelDir?: string;
  repo?: string;
  timeoutMs?: number;
  runner?: LayaRunner;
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
        // Combine calibrated confidence with Laya's RL abstention probability when present.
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

    // choice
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
 * Returns true when Laya's answer sits in the uncertain/borderline band and
 * warrants escalating just this question ID to Jev.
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

// Lazy singleton for in-process `@receptron/laya`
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
  timeoutMs: number
): Promise<LayaRunnerResult> {
  const endpoint = url.replace(/\/+$/, '');
  const res = await fetch(`${endpoint}/system-one`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, questions }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Laya sidecar HTTP ${res.status}`);
  }
  return (await res.json()) as LayaRunnerResult;
}

export class LayaJudge implements JevJudge {
  readonly id: ScoreSource = 'laya';
  readonly label: string;
  readonly available: boolean;
  readonly reason: string;
  private readonly url?: string;
  private readonly modelDir?: string;
  private readonly repo?: string;
  private readonly timeoutMs: number;
  private readonly runner?: LayaRunner;

  constructor(options: LayaJudgeOptions = {}) {
    this.url = options.url ?? process.env.LAYA_URL?.trim();
    this.modelDir = options.modelDir ?? process.env.LAYA_MODEL_DIR?.trim();
    this.repo = options.repo ?? process.env.LAYA_MODEL?.trim();
    this.timeoutMs = options.timeoutMs ?? Number(process.env.LAYA_TIMEOUT_MS ?? 2500);
    this.runner = options.runner;

    const envEnabled =
      process.env.LAYA_ENABLED === '1' ||
      process.env.LAYA_ENABLED?.toLowerCase() === 'true';

    const enabled = options.enabled ?? (Boolean(this.runner) || Boolean(this.url) || envEnabled);
    this.available = enabled;
    this.label = this.url ? 'Laya (sidecar)' : 'Laya (ONNX)';
    this.reason = !enabled
      ? 'LAYA_ENABLED is not set and LAYA_URL is unset'
      : this.url
        ? `sidecar ${this.url}`
        : this.modelDir
          ? `in-process ONNX (${this.modelDir})`
          : this.repo
            ? `in-process ONNX (${this.repo})`
            : 'in-process ONNX (receptron/laya-onnx)';
  }

  async ask(state: EntryType, questions: JevQuestion[]): Promise<JevVerdict> {
    if (!this.available) throw new Error(`LayaJudge unavailable: ${this.reason}`);
    if (questions.length === 0) return { answers: {}, source: this.id };

    const layaQuestions = toLayaQuestions(questions);

    let rawResult: LayaRunnerResult;
    if (this.runner) {
      rawResult = await this.runner(state, layaQuestions);
    } else if (this.url) {
      rawResult = await runLayaHttp(this.url, state, layaQuestions, this.timeoutMs);
    } else {
      const instance = await loadInProcessLaya({ modelDir: this.modelDir, repo: this.repo });
      rawResult = await Promise.race([
        instance.systemOne(state, layaQuestions),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Laya ONNX timed out after ${this.timeoutMs}ms`)), this.timeoutMs)
        ),
      ]);
    }

    return {
      answers: fromLayaAnswers(questions, extractAnswersMap(rawResult)),
      source: this.id,
    };
  }

  async verify(): Promise<{ model: string }> {
    if (!this.available) throw new Error(`LayaJudge unavailable: ${this.reason}`);
    return { model: this.modelDir ?? this.repo ?? (this.url ? `laya-sidecar:${this.url}` : 'receptron/laya-onnx') };
  }
}
