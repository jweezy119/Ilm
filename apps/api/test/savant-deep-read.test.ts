import { beforeEach, describe, expect, it, vi } from 'vitest';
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
      canon.byKey
    );

    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]?.passageKey).toBe('tao:tao-te-ching:56:1');
    expect(hydrated[0]?.role).toBe('metaphor');
    expect(hydrated[0]?.originalText).toBe('知者不言，言者不知。');

    const dist = computeFindingDistribution(hydrated);
    expect(dist).toEqual([{ label: 'Tao Te Ching', count: 1, textId: 'tao' }]);
  });

  it('computes prefix-cached Savant cost with the 90% cached input discount', () => {
    const fresh = estimateSavantCostUsd({ inputTokens: 100_000, cachedInputTokens: 0, outputTokens: 1_000 });
    const cached = estimateSavantCostUsd({ inputTokens: 100_000, cachedInputTokens: 99_000, outputTokens: 1_000 });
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

    const client = new SavantClient({ config: TEST_CONFIG, fetchImpl: fetchMock as unknown as typeof fetch });
    const first = await runSavantDeepRead('eastern-enoch', 'metaphors for silence', {
      savantClient: client,
      loadCanon: async () => makeCanon(),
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
    });
    expect(second.telemetry.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('degrades cleanly to deterministic ranked search when Savant fails or budget is exhausted', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ detail: { message: 'rate limited' } }),
    });

    const client = new SavantClient({ config: TEST_CONFIG, fetchImpl: fetchMock as unknown as typeof fetch });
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
      fallbackSearch: fallbackSearch as unknown as typeof import('../src/services/search').searchPassages,
    });

    expect(result.source).toBe('derived');
    expect(result.fallbackReason).toContain('rate limited');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.passageKey).toBe('gita:bhagavad-gita:17:16');
    expect(result.telemetry.estimatedCostUsd).toBe(0);
  });
});
