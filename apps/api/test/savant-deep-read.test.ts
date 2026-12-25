import { beforeEach, describe, expect, it, vi } from 'vitest';

const quotaMocks = vi.hoisted(() => {
  class SavantQuotaError extends Error {
    constructor(readonly quota: unknown) {
      super('Savant deep-read allowance exhausted');
      this.name = 'SavantQuotaError';
    }
  }
  return {
    getSavantQuota: vi.fn(),
    consumeSavantQuota: vi.fn(),
    SavantQuotaError,
  };
});

vi.mock('../src/services/savant-quota', () => ({
  getSavantQuota: quotaMocks.getSavantQuota,
  consumeSavantQuota: quotaMocks.consumeSavantQuota,
  SavantQuotaError: quotaMocks.SavantQuotaError,
}));
import {
  clearSavantDeepReadCaches,
  computeFindingDistribution,
  getSavantScopeInfo,
  hydrateVerifiedFindings,
  runSavantDeepRead,
  type LoadedCanon,
  type LoadedCanonRow,
} from '../src/services/savant-deep-read';
import {
  SavantClient,
  clearSavantCache,
  estimateSavantCostUsd,
  resetSavantBudget,
  type SavantConfig,
} from '../src/services/savant';

const TEST_CONFIG: SavantConfig = {
  apiKey: 'subq_test_key',
  baseUrl: 'https://api.subq.ai',
  model: 'subq-savant-1.4',
  timeoutMs: 30_000,
  maxOutputTokens: 1800,
  maxRetries: 0,
  budgetUsd: 1,
};

const SAMPLE_ROWS: LoadedCanonRow[] = [
  {
    passageKey: 'tao:tao-te-ching:56:1',
    textId: 'tao',
    book: 'Tao Te Ching',
    chapter: 56,
    verse: 1,
    originalText: '知者不言，言者不知。',
    translation: 'Those who know do not speak; those who speak do not know.',
  },
  {
    passageKey: 'gita:bhagavad-gita:17:16',
    textId: 'gita',
    book: 'Bhagavad Gita',
    chapter: 17,
    verse: 16,
    originalText: null,
    translation: 'Serenity of mind, gentleness, silence, self-control, and purity of heart.',
  },
];

function makeCanon(): LoadedCanon {
  const byKey = new Map(SAMPLE_ROWS.map((r) => [r.passageKey, r]));
  return {
    scope: getSavantScopeInfo('eastern-enoch'),
    systemPrompt: '[tao:tao-te-ching:56:1] Those who know do not speak.',
    byKey,
    passagesRead: SAMPLE_ROWS.length,
  };
}

beforeEach(() => {
  clearSavantDeepReadCaches();
  clearSavantCache();
  resetSavantBudget();
  quotaMocks.getSavantQuota.mockReset();
  quotaMocks.consumeSavantQuota.mockReset();
  quotaMocks.getSavantQuota.mockResolvedValue({
    tier: 'anonymous',
    period: '2026-12',
    used: 0,
    bonus: 0,
    limit: 100,
    remaining: 100,
    resetAt: null,
    exhausted: false,
    enforced: true,
  });
  quotaMocks.consumeSavantQuota.mockResolvedValue(true);
});

describe('Savant Deep Read', () => {
  it('filters out hallucinated passageKeys and hydrates verified verbatim passages', () => {
    const canon = makeCanon();
    const hydrated = hydrateVerifiedFindings(
      [
        {
          passageKey: 'tao:tao-te-ching:56:1',
          role: 'metaphor',
          confidence: 0.94,
          matchedSpan: 'Those who know do not speak',
        },
        {
          passageKey: 'tao:tao-te-ching:999:99',
          role: 'direct',
          confidence: 0.99,
          matchedSpan: 'Hallucinated verse',
        },
        {
          passageKey: 'tao:tao-te-ching:56:1',
          role: 'direct',
          confidence: 0.8,
          matchedSpan: 'Duplicate key',
        },
      ],
      canon.byKey,
    );

    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.passageKey).toBe('tao:tao-te-ching:56:1');
    expect(hydrated[0]?.role).toBe('metaphor');
    expect(hydrated[0]?.originalText).toBe('知者不言，言者不知。');

    const dist = computeFindingDistribution(hydrated);
    expect(dist).toEqual([{ label: 'Tao Te Ching', count: 1, textId: 'tao' }]);
  });

  it('computes prefix-cached Savant cost with the 90% cached input discount', () => {
    const fresh = estimateSavantCostUsd({
      inputTokens: 100_000,
      cachedInputTokens: 0,
      outputTokens: 1_000,
    });
    const cached = estimateSavantCostUsd({
      inputTokens: 100_000,
      cachedInputTokens: 99_000,
      outputTokens: 1_000,
    });
    expect(fresh).toBeCloseTo(0.0105, 5);
    expect(cached).toBeCloseTo(0.00159, 5);
    expect(cached).toBeLessThan(fresh / 5);
  });

  it('runs a Savant deep read, returns telemetry, and serves repeat queries from result cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                  {
                    passageKey: 'fake:nonexistent:1:1',
                    role: 'direct',
                    confidence: 0.9,
                    matchedSpan: 'Should be dropped',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });

    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const first = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage: async () => {},
    });

    expect(first.source).toBe('savant');
    expect(first.fallbackReason).toBeNull();
    expect(first.verdict).toBe('addressed');
    expect(first.findings).toHaveLength(1);
    expect(first.findings[0]?.passageKey).toBe('tao:tao-te-ching:56:1');
    expect(first.telemetry.cachedInputTokens).toBe(84_000);
    expect(first.telemetry.estimatedCostUsd).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Repeat query hits the result cache with zero upstream calls
    const second = await runSavantDeepRead('eastern-enoch', 'Metaphors for Silence', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage: async () => {},
    });
    expect(second.telemetry.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('charges the allowance when serving a cached result instead of bypassing it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const subject = {
      subjectKey: 'device:test',
      tier: 'anonymous' as const,
      savantLimit: 10,
    };
    const persistUsage = vi.fn(async (_event: unknown) => {});

    await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      quotaSubject: subject,
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
    });
    expect(quotaMocks.consumeSavantQuota).toHaveBeenCalledTimes(1);
    expect(persistUsage.mock.calls[0]![0]).toMatchObject({
      source: 'savant',
      cached: false,
      estimatedCostUsd: expect.any(Number),
    });

    // Same query, different case: the result is cached, but the allowance must
    // still be consumed rather than served for free.
    const second = await runSavantDeepRead('eastern-enoch', 'Metaphors for Silence', {
      quotaSubject: subject,
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
    });
    expect(second.telemetry.cached).toBe(true);
    expect(quotaMocks.consumeSavantQuota).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(persistUsage).toHaveBeenCalledTimes(2);
    expect(persistUsage.mock.calls[1]![0]).toMatchObject({
      source: 'savant',
      cached: true,
      estimatedCostUsd: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
    });
  });

  it('checks the allowance before serving a cached result', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const subject = {
      subjectKey: 'device:test',
      tier: 'anonymous' as const,
      savantLimit: 10,
    };
    const allowed = {
      tier: 'anonymous',
      period: '2026-12',
      used: 0,
      bonus: 0,
      limit: 100,
      remaining: 100,
      resetAt: null,
      exhausted: false,
      enforced: true,
    };
    const exhausted = { ...allowed, used: 100, remaining: 0, exhausted: true };

    await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      quotaSubject: subject,
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage: async () => {},
    });
    expect(quotaMocks.consumeSavantQuota).toHaveBeenCalledTimes(1);

    quotaMocks.getSavantQuota.mockResolvedValue(exhausted);
    quotaMocks.consumeSavantQuota.mockClear();
    await expect(
      runSavantDeepRead('eastern-enoch', 'Metaphors for Silence', {
        quotaSubject: subject,
        savantClient: client,
        loadCanon: async () => makeCanon(),
        persistUsage: async () => {},
      }),
    ).rejects.toBeInstanceOf(quotaMocks.SavantQuotaError);

    // The refusal happens at the pre-cache check: the cached path never calls
    // consume, so an exhausted reader cannot get a free cached answer.
    expect(quotaMocks.consumeSavantQuota).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to search when Savant is unavailable even if the quota is exhausted', async () => {
    quotaMocks.getSavantQuota.mockResolvedValue({
      tier: 'anonymous',
      period: '2026-12',
      used: 100,
      bonus: 0,
      limit: 100,
      remaining: 0,
      resetAt: null,
      exhausted: true,
      enforced: true,
    });
    const unavailable = { available: false } as unknown as SavantClient;
    const result = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      quotaSubject: {
        subjectKey: 'device:test',
        tier: 'anonymous',
        savantLimit: 10,
      },
      savantClient: unavailable,
      loadCanon: async () => makeCanon(),
      persistUsage: async () => {},
      fallbackSearch: vi.fn().mockResolvedValue({
        verdict: 'partial',
        results: [
          {
            score: 0.82,
            passage: {
              passageKey: 'gita:bhagavad-gita:17:16',
              textId: 'gita',
              book: 'Bhagavad Gita',
              chapter: 17,
              verse: 16,
              originalText: null,
              translation: 'Serenity of mind, gentleness, silence, self-control, and purity of heart.',
            },
          },
        ],
      }),
    });

    expect(result.source).toBe('derived');
    expect(result.fallbackReason).toContain('not configured');
    // Availability is checked before metering: a deployment without a Savant
    // key still serves search rather than spending a quota error on every call.
    expect(quotaMocks.getSavantQuota).not.toHaveBeenCalled();
  });

  it('persists the usage event for a successful deep read', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const persistUsage = vi.fn(async (_event: unknown) => {});

    const result = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
    });

    expect(result.source).toBe('savant');
    expect(persistUsage).toHaveBeenCalledTimes(1);
    const event = persistUsage.mock.calls[0]![0] as {
      estimatedCostUsd: number;
    };
    expect(event).toMatchObject({
      source: 'savant',
      cached: false,
      fallbackReason: null,
      estimatedCostUsd: expect.any(Number),
      passagesRead: expect.any(Number),
      inputTokens: 85_000,
      cachedInputTokens: 84_000,
      outputTokens: 400,
      latencyMs: expect.any(Number),
      findingsCount: 1,
    });
    expect(event.estimatedCostUsd).toBeGreaterThan(0);
  });

  it(
    'persists actual Savant spend and returns derived when the post-call quota write fails',
    async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const subject = {
      subjectKey: 'device:test',
      tier: 'anonymous' as const,
      savantLimit: 10,
    };
    const persistUsage = vi.fn(async (_event: unknown) => {});
    quotaMocks.consumeSavantQuota.mockResolvedValue(false);

    const result = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      quotaSubject: subject,
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
    });

    expect(result.source).toBe('derived');
    expect(result.telemetry.estimatedCostUsd).toBe(0);
    // The model call is charged in the ledger; the derived fallback is not.
    expect(persistUsage).toHaveBeenCalledTimes(1);
    const event = persistUsage.mock.calls[0]![0] as {
      source: string;
      cached: boolean;
      fallbackReason: string | null;
      estimatedCostUsd: number;
      inputTokens: number;
      cachedInputTokens: number;
      outputTokens: number;
      findingsCount: number;
    };
    expect(event).toMatchObject({
      source: 'savant',
      cached: false,
      fallbackReason: 'quota_write_failed',
      estimatedCostUsd: expect.any(Number),
      inputTokens: 85_000,
      cachedInputTokens: 84_000,
      outputTokens: 400,
      findingsCount: 1,
    });
    expect(event.estimatedCostUsd).toBeGreaterThan(0);
  }, 60_000);

  it('persists actual Savant spend and returns derived when the post-call quota write throws', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'subq-savant-1.4',
        choices: [
          {
            message: {
              content: JSON.stringify({
                verdict: 'addressed',
                findings: [
                  {
                    passageKey: 'tao:tao-te-ching:56:1',
                    role: 'metaphor',
                    confidence: 0.95,
                    matchedSpan: 'Those who know do not speak',
                  },
                ],
              }),
            },
          },
        ],
        usage: {
          prompt_tokens: 85_000,
          completion_tokens: 400,
          prompt_tokens_details: { cached_tokens: 84_000 },
        },
      }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const subject = {
      subjectKey: 'device:test',
      tier: 'anonymous' as const,
      savantLimit: 10,
    };
    const persistUsage = vi.fn(async (_event: unknown) => {});
    quotaMocks.consumeSavantQuota.mockRejectedValue(new Error('quota ledger unavailable'));

    const result = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      quotaSubject: subject,
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
    });

    expect(result.source).toBe('derived');
    expect(persistUsage).toHaveBeenCalledTimes(1);
    const event = persistUsage.mock.calls[0]![0] as {
      source: string;
      fallbackReason: string | null;
      estimatedCostUsd: number;
    };
    expect(event).toMatchObject({
      source: 'savant',
      fallbackReason: 'quota_write_failed',
    });
    expect(event.estimatedCostUsd).toBeGreaterThan(0);
  }, 60_000);

  it('persists a derived fallback event with zero Savant cost', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ detail: { message: 'provider down' } }),
    });
    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const persistUsage = vi.fn(async (_event: unknown) => {});
    const fallbackSearch = vi.fn().mockResolvedValue({
      verdict: 'partial',
      results: [
        {
          score: 0.82,
          passage: {
            passageKey: 'gita:bhagavad-gita:17:16',
            textId: 'gita',
            book: 'Bhagavad Gita',
            chapter: 17,
            verse: 16,
            originalText: null,
            translation: 'Serenity of mind, gentleness, silence, self-control, and purity of heart.',
          },
        },
      ],
    });

    const result = await runSavantDeepRead('eastern-enoch', 'silence and restraint', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage,
      fallbackSearch: fallbackSearch as unknown as typeof import('../src/services/search').searchPassages,
    });

    expect(result.source).toBe('derived');
    expect(persistUsage).toHaveBeenCalledTimes(1);
    expect(persistUsage.mock.calls[0]![0]).toMatchObject({
      source: 'derived',
      cached: false,
      fallbackReason: expect.stringContaining('provider down'),
      estimatedCostUsd: 0,
      passagesRead: 2,
      inputTokens: 0,
      cachedInputTokens: 0,
      findingsCount: 1,
    });
  });

  it('degrades cleanly to deterministic ranked search when Savant fails or budget is exhausted', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ detail: { message: 'rate limited' } }),
    });

    const client = new SavantClient({
      config: TEST_CONFIG,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const fallbackSearch = vi.fn().mockResolvedValue({
      verdict: 'partial',
      results: [
        {
          score: 0.82,
          passage: {
            passageKey: 'gita:bhagavad-gita:17:16',
            textId: 'gita',
            book: 'Bhagavad Gita',
            chapter: 17,
            verse: 16,
            originalText: null,
            translation: 'Serenity of mind, gentleness, silence, self-control, and purity of heart.',
          },
        },
      ],
    });

    const result = await runSavantDeepRead('eastern-enoch', 'silence and restraint', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
      persistUsage: async () => {},
      fallbackSearch: fallbackSearch as unknown as typeof import('../src/services/search').searchPassages,
    });

    expect(result.source).toBe('derived');
    expect(result.fallbackReason).toContain('rate limited');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.passageKey).toBe('gita:bhagavad-gita:17:16');
    expect(result.telemetry.estimatedCostUsd).toBe(0);
  });
});
