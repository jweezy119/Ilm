import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavantDeepReadResult } from '@ilm/shared';

const recordProductUsage = vi.hoisted(() => vi.fn(async (_input: unknown) => undefined));

vi.mock('../src/services/usage-ledger', () => ({
  recordProductUsage,
}));

import {
  clearSavantDeepReadCaches,
  getSavantScopeInfo,
  runSavantDeepRead,
  type LoadedCanon,
  type LoadedCanonRow,
} from '../src/services/savant-deep-read';

const ROWS: LoadedCanonRow[] = [
  {
    passageKey: 'tao:tao-te-ching:56:1',
    textId: 'tao',
    book: 'Tao Te Ching',
    chapter: 56,
    verse: 1,
    originalText: null,
    translation: 'Those who know do not speak.',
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

function canon(): LoadedCanon {
  return {
    scope: getSavantScopeInfo('eastern-enoch'),
    systemPrompt: 'canon',
    byKey: new Map(ROWS.map((row) => [row.passageKey, row])),
    passagesRead: ROWS.length,
  };
}

function savantClient() {
  return {
    available: true,
    generateJson: async () => ({
      data: {
        verdict: 'addressed',
        findings: [
          {
            passageKey: 'tao:tao-te-ching:56:1',
            role: 'direct',
            confidence: 0.9,
            matchedSpan: 'Those who know do not speak',
          },
          {
            passageKey: 'gita:bhagavad-gita:17:16',
            role: 'metaphor',
            confidence: 0.8,
            matchedSpan: null,
          },
        ],
      },
      model: 'test-model',
      usage: { inputTokens: 1000, cachedInputTokens: 900, outputTokens: 40 },
      latencyMs: 123,
      cached: false,
    }),
  } as never;
}

describe('Savant deep-read product usage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSavantDeepReadCaches();
  });

  it('records reads, scope, source, prefix cache, texts, and traditions', async () => {
    const events: unknown[] = [];
    const result = (await runSavantDeepRead('eastern-enoch', 'silence', {
      savantClient: savantClient(),
      loadCanon: async () => canon(),
      persistUsage: async (event) => {
        events.push(event);
      },
    })) as SavantDeepReadResult;

    expect(result.source).toBe('savant');
    expect(result.telemetry.inputTokens).toBe(1000);
    expect(result.telemetry.cachedInputTokens).toBe(900);
    expect(events).toHaveLength(1);

    const calls = recordProductUsage.mock.calls.map(([input]) => input as Record<string, string>);
    expect(calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ surface: 'savant', category: 'total', key: 'deep_read' }),
        expect.objectContaining({ surface: 'savant', category: 'scope', key: 'eastern-enoch' }),
        expect.objectContaining({ surface: 'savant', category: 'source', key: 'savant' }),
        expect.objectContaining({ surface: 'savant', category: 'prefix_cache', key: 'miss' }),
        expect.objectContaining({ surface: 'savant', category: 'text', key: 'tao' }),
        expect.objectContaining({ surface: 'savant', category: 'text', key: 'gita' }),
        expect.objectContaining({ surface: 'savant', category: 'tradition', key: 'daoism' }),
        expect.objectContaining({ surface: 'savant', category: 'tradition', key: 'hinduism' }),
      ]),
    );
  });
});