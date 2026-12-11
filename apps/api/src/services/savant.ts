/**
 * SubQ Savant: long-context structured generation.
 *
 * Not a judge, and deliberately kept out of the judge chain. Jev, Laya and the
 * local cross-encoder answer noul/choice/score questions; Savant reads a very
 * long context and produces a structured object. Ilm's zero-prose rule means
 * every caller must give it a JSON schema and accept only labels, keys, spans
 * and numbers back.
 *
 * The client mirrors the operational shape of the judge layer so a new engine
 * cannot quietly become an unbounded cost centre:
 *   - disabled unless SUBQ_API_KEY is set
 *   - a hard, in-process dollar cap (SAVANT_BUDGET_USD)
 *   - a timeout and bounded retries on 429/5xx only
 *   - a circuit breaker so an outage fails fast
 *   - an LRU cache, because identical structured calls are pure waste
 *
 * Failure is never fatal: callers get an error and fall back to the passages
 * they already retrieved.
 */

import { createHash } from 'node:crypto';
import { LruCache } from '../lib/corpus-cache';

/** Published rates, USD per million tokens. Cached input is cheaper. */
const USD_PER_M_INPUT = 0.1;
const USD_PER_M_CACHED_INPUT = 0.01;
const USD_PER_M_OUTPUT = 0.5;

const DEFAULT_BASE_URL = 'https://api.subq.ai';
const DEFAULT_MODEL = 'subq-savant-1.4';
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 2_000;
const FAILURE_THRESHOLD = 2;
const COOLDOWN_MS = 60_000;

export interface SavantConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  maxRetries: number;
  budgetUsd: number;
}

export function getSavantConfig(): SavantConfig | null {
  const apiKey = process.env.SUBQ_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith('your_')) return null;
  return {
    apiKey,
    baseUrl: (process.env.SUBQ_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: process.env.SUBQ_SAVANT_MODEL?.trim() || DEFAULT_MODEL,
    timeoutMs: Number(process.env.SAVANT_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS),
    maxOutputTokens: Number(process.env.SAVANT_MAX_OUTPUT_TOKENS ?? DEFAULT_MAX_OUTPUT_TOKENS),
    maxRetries: Number(process.env.SAVANT_MAX_RETRIES ?? 2),
    budgetUsd: Number(process.env.SAVANT_BUDGET_USD ?? 0),
  };
}

// ============================================================================
// Budget
// ============================================================================

let spentUsd = 0;
let spentTokens = 0;
let refused = 0;

function budgetExhausted(config: SavantConfig): boolean {
  return config.budgetUsd > 0 && spentUsd >= config.budgetUsd;
}

function reserve(config: SavantConfig, estimatedInputTokens: number, maxOutputTokens: number): boolean {
  if (budgetExhausted(config)) {
    refused += 1;
    return false;
  }
  if (config.budgetUsd > 0) {
    const projected =
      (estimatedInputTokens / 1e6) * USD_PER_M_INPUT + (maxOutputTokens / 1e6) * USD_PER_M_OUTPUT;
    if (spentUsd + projected > config.budgetUsd) {
      refused += 1;
      return false;
    }
  }
  return true;
}

export function estimateSavantCostUsd(usage: SavantUsage): number {
  const freshInput = Math.max(0, usage.inputTokens - usage.cachedInputTokens);
  const cost =
    (freshInput / 1e6) * USD_PER_M_INPUT +
    (usage.cachedInputTokens / 1e6) * USD_PER_M_CACHED_INPUT +
    (usage.outputTokens / 1e6) * USD_PER_M_OUTPUT;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function recordUsage(inputTokens: number, outputTokens: number, cachedInputTokens: number): void {
  const cost = estimateSavantCostUsd({ inputTokens, outputTokens, cachedInputTokens });
  spentTokens += inputTokens + outputTokens;
  spentUsd += cost;
}

export interface SavantBudget {
  spentUsd: number;
  spentTokens: number;
  limitUsd: number | null;
  exhausted: boolean;
  refused: number;
}

export function savantBudget(): SavantBudget {
  const config = getSavantConfig();
  const limit = config?.budgetUsd ?? 0;
  return {
    spentUsd,
    spentTokens,
    limitUsd: limit > 0 ? limit : null,
    exhausted: limit > 0 && spentUsd >= limit,
    refused,
  };
}

/** Test seam: forget everything spent. */
export function resetSavantBudget(): void {
  spentUsd = 0;
  spentTokens = 0;
  refused = 0;
}

// ============================================================================
// Client
// ============================================================================

export interface SavantGenerateInput<T> {
  /** The task and the data, one string. Kept explicit so callers own the prompt. */
  prompt: string;
  system?: string;
  /** Name for the schema, shown in errors and used in the cache key. */
  schemaName: string;
  /** JSON Schema sent to the model. Must be strict-compatible. */
  jsonSchema: Record<string, unknown>;
  /** Local validation of the parsed object before it is trusted. */
  parse: (value: unknown) => T;
  maxTokens?: number;
  timeoutMs?: number;
  reasoningEffort?: 'low' | 'high' | 'max';
}

export interface SavantUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}

export interface SavantResult<T> {
  data: T;
  model: string;
  usage: SavantUsage;
  latencyMs: number;
  cached: boolean;
}

export interface SavantHealth {
  configured: boolean;
  model: string | null;
  circuit: 'open' | 'closed';
  consecutiveFailures: number;
  inFlight: number;
  cache: { size: number; hits: number; misses: number; hitRate: number };
  budget: SavantBudget;
}

export class SavantError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = 'SavantError';
  }
}

const cache = new LruCache<unknown>({ ttlMs: 10 * 60_000, max: 128 });

export function clearSavantCache(): void {
  cache.clear();
}

export interface SavantClientOptions {
  config?: SavantConfig;
  fetchImpl?: typeof fetch;
  maxConcurrent?: number;
}

export class SavantClient {
  private readonly config: SavantConfig | null;
  private readonly fetchImpl: typeof fetch;
  private readonly maxConcurrent: number;
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  private inFlight = 0;

  constructor(options: SavantClientOptions = {}) {
    this.config = options.config ?? getSavantConfig();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? Number(process.env.SAVANT_MAX_CONCURRENT ?? 2));
  }

  get available(): boolean {
    return this.config !== null;
  }

  get model(): string | null {
    return this.config?.model ?? null;
  }

  health(): SavantHealth {
    return {
      configured: this.available,
      model: this.model,
      circuit: Date.now() < this.circuitOpenUntil ? 'open' : 'closed',
      consecutiveFailures: this.consecutiveFailures,
      inFlight: this.inFlight,
      cache: cache.stats,
      budget: savantBudget(),
    };
  }

  async generateJson<T>(input: SavantGenerateInput<T>): Promise<SavantResult<T>> {
    const config = this.config;
    if (!config) throw new SavantError('Savant is not configured (SUBQ_API_KEY is unset)');
    if (Date.now() < this.circuitOpenUntil) throw new SavantError('Savant circuit breaker is open');
    if (this.inFlight >= this.maxConcurrent) throw new SavantError('Savant concurrency limit reached');

    const maxTokens = input.maxTokens ?? config.maxOutputTokens;
    const cacheKey = createHash('sha256')
      .update(
        JSON.stringify({
          model: config.model,
          system: input.system ?? '',
          prompt: input.prompt,
          schema: input.jsonSchema,
          maxTokens,
          effort: input.reasoningEffort ?? 'high',
        })
      )
      .digest('hex');

    const hit = cache.get(cacheKey);
    if (hit !== undefined) {
      return { ...(hit as SavantResult<T>), cached: true };
    }

    // Characters per token is a rough 4:1; the estimate only guards the cap.
    const estimatedInputTokens = Math.ceil((input.prompt.length + (input.system?.length ?? 0)) / 4);
    if (!reserve(config, estimatedInputTokens, maxTokens)) {
      throw new SavantError('Savant budget exhausted');
    }

    this.inFlight += 1;
    const startedAt = Date.now();
    try {
      let lastError: SavantError | null = null;
      for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 250 * 3 ** (attempt - 1)));
        try {
          const result = await this.call(config, input, maxTokens);
          this.consecutiveFailures = 0;
          this.circuitOpenUntil = 0;
          cache.set(cacheKey, result);
          return { ...result, latencyMs: Date.now() - startedAt };
        } catch (error) {
          lastError = error instanceof SavantError ? error : new SavantError((error as Error).message);
          // Only transient failures are worth retrying. A 400/401/422 will not change.
          if (lastError.status && lastError.status !== 429 && lastError.status < 500) break;
        }
      }
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= FAILURE_THRESHOLD) {
        this.circuitOpenUntil = Date.now() + COOLDOWN_MS;
      }
      throw lastError ?? new SavantError('Savant request failed');
    } finally {
      this.inFlight -= 1;
    }
  }

  private async call<T>(
    config: SavantConfig,
    input: SavantGenerateInput<T>,
    maxTokens: number
  ): Promise<SavantResult<T>> {
    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
    if (input.system) messages.push({ role: 'system', content: input.system });
    messages.push({ role: 'user', content: input.prompt });

    const response = await this.fetchImpl(`${config.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        reasoning_effort: input.reasoningEffort ?? 'high',
        max_tokens: maxTokens,
        response_format: {
          type: 'json_schema',
          json_schema: { name: input.schemaName, strict: true, schema: input.jsonSchema },
        },
      }),
      signal: AbortSignal.timeout(input.timeoutMs ?? config.timeoutMs),
    });

    const payload = (await response.json().catch(() => null)) as
      | {
          model?: string;
          choices?: Array<{ message?: { content?: unknown } }>;
          usage?: {
            prompt_tokens?: number;
            completion_tokens?: number;
            prompt_tokens_details?: { cached_tokens?: number };
          };
          detail?: { message?: string };
        }
      | null;

    if (!response.ok) {
      throw new SavantError(payload?.detail?.message ?? `Savant returned HTTP ${response.status}`, response.status);
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      throw new SavantError('Savant returned no content');
    }

    const usage: SavantUsage = {
      inputTokens: payload?.usage?.prompt_tokens ?? 0,
      outputTokens: payload?.usage?.completion_tokens ?? 0,
      cachedInputTokens: payload?.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    };
    recordUsage(usage.inputTokens, usage.outputTokens, usage.cachedInputTokens);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(extractJsonPayload(content));
    } catch {
      throw new SavantError('Savant returned content that is not JSON');
    }

    return {
      data: input.parse(parsedJson),
      model: payload?.model ?? config.model,
      usage,
      latencyMs: 0,
      cached: false,
    };
  }
}

/**
 * Models sometimes emit `<think>...</think>` blocks, markdown fences, or brief
 * preamble/postamble even with a JSON schema; extract the JSON object cleanly.
 */
export function extractJsonPayload(content: string): string {
  const withoutThink = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(withoutThink);
  const candidate = (fenced ? fenced[1] : withoutThink).trim();
  if (candidate.startsWith('{') || candidate.startsWith('[')) {
    return candidate;
  }
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

// ============================================================================
// Singleton, mirroring getJevJudge
// ============================================================================

let client: SavantClient | null = null;

export function getSavantClient(): SavantClient {
  if (!client) client = new SavantClient();
  return client;
}

/** Test seam: replace the client, or pass null to re-read the environment. */
export function setSavantClient(next: SavantClient | null): void {
  client = next;
}
