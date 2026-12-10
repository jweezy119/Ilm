/**
 * Savant is the only engine here that costs both input and output money, so the
 * behaviour worth pinning is the guard rails: parse and validate the schema, do
 * not pay twice for an identical call, refuse at the budget, and fail fast once
 * the circuit opens.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SavantClient,
  SavantError,
  clearSavantCache,
  resetSavantBudget,
  savantBudget,
  type SavantConfig,
} from '../src/services/savant';
import { filterResearchEvidence } from '../src/services/mcp/tools';

const CONFIG: SavantConfig = {
  apiKey: 'test-key',
  baseUrl: 'https://api.subq.test',
  model: 'subq-savant-test',
  timeoutMs: 5000,
  maxOutputTokens: 100,
  maxRetries: 0,
  budgetUsd: 0,
};

function response(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function completion(content: string, usage = { prompt_tokens: 100, completion_tokens: 10 }) {
  return {
    model: 'subq-savant-test',
    choices: [{ message: { role: 'assistant', content } }],
    usage,
  };
}

const parseOk = (value: unknown) => {
  const obj = value as { ok?: unknown };
  if (typeof obj?.ok !== 'boolean') throw new Error('expected { ok: boolean }');
  return obj as { ok: boolean };
};

beforeEach(() => {
  clearSavantCache();
  resetSavantBudget();
});

describe('SavantClient', () => {
  it('parses and validates a structured answer', async () => {
    const fetchImpl = vi.fn(async () => response(completion('{"ok":true}')));
    const client = new SavantClient({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });

    const result = await client.generateJson({
      prompt: 'answer',
      schemaName: 'probe',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
      parse: parseOk,
    });

    expect(result.data).toEqual({ ok: true });
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 10, cachedInputTokens: 0 });
    expect(savantBudget().spentUsd).toBeGreaterThan(0);
  });

  it('unwraps a fenced JSON block', async () => {
    const fetchImpl = vi.fn(async () => response(completion('```json\n{"ok":false}\n```')));
    const client = new SavantClient({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await client.generateJson({
      prompt: 'answer',
      schemaName: 'probe',
      jsonSchema: {},
      parse: parseOk,
    });
    expect(result.data).toEqual({ ok: false });
  });

  it('does not pay twice for the same call', async () => {
    const fetchImpl = vi.fn(async () => response(completion('{"ok":true}')));
    const client = new SavantClient({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    const input = {
      prompt: 'same',
      schemaName: 'probe',
      jsonSchema: {},
      parse: parseOk,
    };

    await client.generateJson(input);
    const second = await client.generateJson(input);

    expect(second.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('rejects content that fails local validation', async () => {
    const fetchImpl = vi.fn(async () => response(completion('{"notOk":"yes"}')));
    const client = new SavantClient({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      client.generateJson({ prompt: 'x', schemaName: 'probe', jsonSchema: {}, parse: parseOk })
    ).rejects.toThrow(/expected \{ ok: boolean \}/);
  });

  it('refuses once the budget is spent', async () => {
    const fetchImpl = vi.fn(async () => response(completion('{"ok":true}')));
    // The projected cost of even one call exceeds this cap.
    const client = new SavantClient({
      config: { ...CONFIG, budgetUsd: 0.0000001 },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      client.generateJson({ prompt: 'x', schemaName: 'probe', jsonSchema: {}, parse: parseOk })
    ).rejects.toThrow(/budget/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('opens the circuit after repeated failures', async () => {
    const fetchImpl = vi.fn(async () => response({ detail: { message: 'boom' } }, 500));
    const client = new SavantClient({ config: CONFIG, fetchImpl: fetchImpl as unknown as typeof fetch });
    const call = () =>
      client.generateJson({ prompt: `x${Math.random()}`, schemaName: 'probe', jsonSchema: {}, parse: parseOk });

    await expect(call()).rejects.toBeInstanceOf(SavantError);
    await expect(call()).rejects.toBeInstanceOf(SavantError);
    await expect(call()).rejects.toThrow(/circuit breaker/);
  });

  it('reports unavailable without a key', () => {
    const saved = process.env.SUBQ_API_KEY;
    delete process.env.SUBQ_API_KEY;
    try {
      const client = new SavantClient();
      expect(client.available).toBe(false);
    } finally {
      if (saved !== undefined) process.env.SUBQ_API_KEY = saved;
    }
  });
});

describe('filterResearchEvidence', () => {
  it('drops keys the model could not have seen and clamps relevance', () => {
    const passages = [
      { passageKey: 'quran:2:1:255', textId: 'quran', reference: '2 1:255', translation: 'Ayat al-Kursi' },
    ];
    const evidence = filterResearchEvidence(passages, [
      { passageKey: 'quran:2:1:255', relevance: 2 },
      { passageKey: 'invented:1:1:1', relevance: 1 },
      { passageKey: 'quran:2:1:255', relevance: -1 },
    ]);

    expect(evidence).toEqual([
      { ...passages[0], url: expect.stringMatching(/\/en\/passage\/quran\/2\/1\/255$/), relevance: 1 },
      { ...passages[0], url: expect.stringMatching(/\/en\/passage\/quran\/2\/1\/255$/), relevance: 0 },
    ]);
  });
});
