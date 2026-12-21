import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Passage } from '@ilm/shared';
import { askJev, scoreCandidates } from '../src/services/typesafe';
import { setJevJudge, resetJevJudge, type JevJudge } from '../src/services/typesafe-client';
import { JevBusyError } from '../src/services/jev-gate';
import { JevProviderError } from '../src/services/typesafe-client';
import { getJevMetrics } from '../src/services/jev-metrics';

function stubJudge(implementation: () => Promise<never> | never): JevJudge {
  return {
    id: 'jev',
    label: 'stub',
    available: true,
    reason: 'stub',
    async ask() {
      return implementation();
    },
    async verify() {
      return { model: 'stub' };
    },
  };
}

beforeEach(() => {
  resetJevJudge();
});

afterEach(() => {
  resetJevJudge();
});

describe('recommendation admission failures', () => {
  it('propagates a full semaphore instead of returning a derived recommendation', async () => {
    setJevJudge(stubJudge(() => Promise.reject(new JevBusyError())));
    const source = { textId: 'nt', translation: 'God is love', themes: [] } as unknown as Passage;
    const candidate = { textId: 'quran', translation: 'God is merciful', themes: [] } as unknown as Passage;

    await expect(scoreCandidates(source, [candidate], {} as never)).rejects.toBeInstanceOf(JevBusyError);
  });
});

describe('askJev admission failures', () => {
  it('propagates a full semaphore as 429 instead of silently using derived scoring', async () => {
    setJevJudge(stubJudge(() => Promise.reject(new JevBusyError())));

    await expect(
      askJev({ search: 'mercy' }, [
        {
          kind: 'noul',
          id: 'r0',
          instructions: { question: 'Does this passage address mercy?', search: 'mercy', candidate: {} as never },
          criteria: { true: 'yes', false: 'no' },
        },
      ])
    ).rejects.toBeInstanceOf(JevBusyError);
  });

  it('records provider errors while falling back to derived scoring', async () => {
    setJevJudge(stubJudge(() => Promise.reject(new JevProviderError('Jev provider request failed', new Error('500')))));
    const before = getJevMetrics().providerErrors;

    await expect(
      askJev({ search: 'mercy' }, [
        {
          kind: 'noul',
          id: 'r0',
          instructions: { question: 'Does this passage address mercy?', search: 'mercy', candidate: {} as never },
          criteria: { true: 'yes', false: 'no' },
        },
      ])
    ).resolves.toBeNull();

    expect(getJevMetrics().providerErrors).toBe(before + 1);
  });

  it('returns null when the judge chain is unavailable', async () => {
    setJevJudge({
      id: 'derived',
      label: 'none',
      available: false,
      reason: 'no key',
      async ask() {
        throw new Error('unavailable');
      },
      async verify() {
        throw new Error('unavailable');
      },
    });

    await expect(askJev({ search: 'mercy' }, [])).resolves.toBeNull();
  });
});
