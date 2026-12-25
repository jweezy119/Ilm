import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntryType, JevJudge, JevQuestion } from '../src/services/typesafe-client';
import { JevFirstJudge, setJevJudge } from '../src/services/typesafe-client';
import { askJev } from '../src/services/typesafe';
import { recordJevFeatureUsage } from '../src/services/usage-ledger';

vi.mock('../src/services/usage-ledger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/usage-ledger')>();
  return { ...actual, recordJevFeatureUsage: vi.fn() };
});

const ledger = vi.mocked(recordJevFeatureUsage);
const state = { input: 'mercy', passages: [] } as unknown as EntryType;

function fakeJudge(): JevJudge {
  return {
    id: 'jev',
    label: 'jev',
    available: true,
    reason: 'fake',
    async ask(_state, questions) {
      return {
        answers: Object.fromEntries(
          questions.map((question) => [
            question.id,
            { value: 0.5, probabilities: {}, confidence: 0.9 },
          ])
        ),
        source: 'jev',
      };
    },
    async verify() {
      return { model: 'fake' };
    },
  };
}

afterEach(() => {
  setJevJudge(null);
  ledger.mockReset();
});

describe('ledger failure cannot degrade the judge result', () => {
  it('keeps the real Jev source when recordJevFeatureUsage throws Prisma 22003', async () => {
    const judge = fakeJudge();
    setJevJudge(new JevFirstJudge(judge, judge));

    ledger.mockRejectedValueOnce(
      Object.assign(new Error('Raw query failed. Code: 22003. Message: ERROR: integer out of range'), {
        meta: { code: '22003', message: 'ERROR: integer out of range' },
      })
    );

    const result = await askJev(state, [{
      kind: 'noul',
      id: 'gate_test',
      instructions: { question: 'Does this address the input?', input: 'mercy', passages: [] } as never,
    }], 'weigh', { publicSource: true });

    expect(result?.source).toBe('jev');
    expect(ledger).toHaveBeenCalledTimes(1);
  });
});