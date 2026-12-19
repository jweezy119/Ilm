import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEXT_IDS } from '@ilm/shared/constants';
import { loadPackStore, setPackStoreForTests } from '../src/lib/pack-store';
import { readIlmPack } from '../src/lib/ilm-pack';
import { getBookReading } from '../src/services/reader';

beforeAll(() => {
  process.env.ILM_STORAGE = 'pack';
});

afterAll(() => {
  setPackStoreForTests(null);
  delete process.env.ILM_STORAGE;
});

describe('portable corpus pack', () => {
  it('contains all eleven texts, including Bukhari and Muslim', () => {
    const pack = readIlmPack();
    expect(pack.payload.count).toBe(62154);
    expect([...pack.payload.texts].sort()).toEqual([...TEXT_IDS].sort());

    const counts = new Map<string, number>();
    for (const textIdx of pack.payload.textIdx) {
      const textId = pack.payload.texts[textIdx];
      counts.set(textId, (counts.get(textId) ?? 0) + 1);
    }

    expect(counts.get('bukhari')).toBeGreaterThan(1000);
    expect(counts.get('muslim')).toBeGreaterThan(1000);
  });

  it('reads the first Muslim and Bukhari chapters without Postgres', async () => {
    setPackStoreForTests(loadPackStore());
    try {
      const muslim = await getBookReading('muslim', '1', { chapter: 1 });
      expect(muslim?.verses.length).toBeGreaterThan(0);
      expect(muslim?.chapters.length).toBeGreaterThan(0);

      const bukhari = await getBookReading('bukhari', '1', { chapter: 1 });
      expect(bukhari?.verses.length).toBeGreaterThan(0);
      expect(bukhari?.chapters.length).toBeGreaterThan(0);
    } finally {
      setPackStoreForTests(null);
    }
  });
});
