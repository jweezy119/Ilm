import { describe, expect, it } from 'vitest';
import { TEXT_IDS } from '@ilm/shared/constants';
import { readIlmPack } from '../src/lib/ilm-pack';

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
});
