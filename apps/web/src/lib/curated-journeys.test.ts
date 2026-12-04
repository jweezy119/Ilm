import { describe, expect, it } from 'vitest';
import { PassageKeySchema, TRADITION_FAMILIES } from '@ilm/shared';
import { CURATED_WORLD_JOURNEYS } from './curated-journeys';

describe('CURATED_WORLD_JOURNEYS', () => {
  it('uses only valid canonical passageKeys across both Abrahamic and Dharmic/Eastern families', () => {
    const abrahamic = new Set<string>(TRADITION_FAMILIES.abrahamic.texts);
    const dharmic = new Set<string>(TRADITION_FAMILIES.dharmic_eastern.texts);

    expect(CURATED_WORLD_JOURNEYS.length).toBeGreaterThanOrEqual(5);

    for (const journey of CURATED_WORLD_JOURNEYS) {
      expect(journey.passageKeys.length).toBeGreaterThanOrEqual(5);
      for (const key of journey.passageKeys) {
        expect(PassageKeySchema.safeParse(key).success, `invalid key: ${key}`).toBe(true);
      }
      const hasAbrahamic = journey.corpora.some((c) => abrahamic.has(c));
      const hasDharmic = journey.corpora.some((c) => dharmic.has(c));
      expect(hasAbrahamic).toBe(true);
      expect(hasDharmic).toBe(true);
    }
  });
});
