import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildSavantUserPrompt,
  buildSystemPrompt,
  clearSavantDeepReadCaches,
  getSavantScopeInfo,
  runSavantDeepRead,
} from '../src/services/savant-deep-read';
import type { LoadedCanonRow, SavantDeepReadDeps } from '../src/services/savant-deep-read';
import type { SavantClient } from '../src/services/savant';

const rows: LoadedCanonRow[] = [
  {
    passageKey: 'quran:1:1',
    textId: 'quran',
    book: 'al-fatihah',
    chapter: 1,
    verse: 1,
    originalText: null,
    translation: 'In the name of God, the Compassionate, the Merciful.',
  },
  {
    passageKey: 'quran:1:2',
    textId: 'quran',
    book: 'al-fatihah',
    chapter: 1,
    verse: 2,
    originalText: null,
    translation: 'Master of the Day of Judgment.',
  },
];

const scope = getSavantScopeInfo('quran');

function depsFor(
  savantClient: SavantClient,
  loadCanon: SavantDeepReadDeps['loadCanon'] = async () => ({
    scope,
    systemPrompt: buildSystemPrompt(scope, rows),
    byKey: new Map(rows.map((row) => [row.passageKey, row])),
    passagesRead: rows.length,
  })
): SavantDeepReadDeps {
  return {
    savantClient,
    loadCanon,
    fallbackSearch: async () => ({ results: [], verdict: 'unaddressed' }) as never,
    persistUsage: async () => undefined,
  };
}

describe('Savant prefix stability', () => {
  it('builds a byte-identical system prefix for the same canon and scope', () => {
    expect(buildSystemPrompt(scope, rows)).toBe(buildSystemPrompt(scope, rows));
    expect(buildSystemPrompt(scope, rows)).toContain('--- BEGIN CANON ---');
    expect(buildSystemPrompt(scope, rows)).toContain('--- END CANON ---');
  });

  it('keeps the query in the dynamic user prompt, never in the static system prefix', () => {
    const system = buildSystemPrompt(scope, rows);
    const first = buildSavantUserPrompt('mercy and forgiveness');
    const second = buildSavantUserPrompt('justice and patience');

    expect(first).toContain('Research query: mercy and forgiveness');
    expect(second).toContain('Research query: justice and patience');
    expect(system).not.toContain('mercy and forgiveness');
    expect(system).not.toContain('justice and patience');
    // A different query must not change the cached prefix.
    expect(buildSystemPrompt(scope, rows)).toBe(system);
  });

  it('has no passage count or timestamp in the system header, with scope metadata before the canon', () => {
    const system = buildSystemPrompt(scope, rows);

    // The cached prefix must not vary with a row count, a clock, or a scope
    // manifest that could change per read. Scope metadata is explicit and
    // precedes the dynamic canon body.
    expect(system).not.toMatch(/\(\d+ passages?\)/);
    expect(system).not.toMatch(/\b(19|20)\d\d-\d\d-\d\dT/);
    expect(system).toMatch(/^Scope: .+\.$/m);
    expect(system.indexOf('Scope:')).toBeLessThan(system.indexOf('--- BEGIN CANON ---'));
  });

  it('reports a warm provider read with cached and fresh input tokens', async () => {
    const calls: Array<{ system: string; prompt: string }> = [];
    const savantClient = {
      available: true,
      generateJson: async (input: { system: string; prompt: string }) => {
        calls.push({ system: input.system, prompt: input.prompt });
        return {
          data: {
            verdict: 'addressed',
            findings: [
              {
                passageKey: 'quran:1:1',
                role: 'direct',
                confidence: 0.9,
                matchedSpan: 'In the name of God',
              },
            ],
          },
          model: 'fake-provider',
          usage: { inputTokens: 1200, cachedInputTokens: 900, outputTokens: 40 },
          latencyMs: 12,
          cached: true,
        };
      },
    } as unknown as SavantClient;

    const result = await runSavantDeepRead('quran', 'mercy and forgiveness', depsFor(savantClient));

    expect(calls).toHaveLength(1);
    expect(result.source).toBe('savant');
    expect(result.telemetry.inputTokens).toBe(1200);
    expect(result.telemetry.cachedInputTokens).toBe(900);
    expect(result.telemetry.cachedInputTokens).toBeLessThan(result.telemetry.inputTokens);
    // This is the wiring assertion; a real provider's prefix-cache hit must be
    // re-measured live after deploy (the provider decides whether it reuses
    // the frozen prefix).
    expect(result.telemetry.cached).toBe(true);
    expect(result.findings).toHaveLength(1);
    expect(calls[0]!.system).not.toContain('mercy and forgiveness');
    expect(calls[0]!.prompt).toContain('Research query: mercy and forgiveness');
  });
});