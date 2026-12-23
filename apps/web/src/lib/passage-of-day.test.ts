import { describe, expect, it } from 'vitest';
import { TEXT_IDS, TEXT_TRADITION_ID, VALID_TEXT_IDS } from '@ilm/shared/constants';
import { DAILY_PASSAGE_MANIFEST, dailyPassageFor, utcDayKey } from './passage-of-day';

function dateAt(dayIndex: number): Date {
  return new Date(Date.UTC(2026, 0, 1) + dayIndex * 86_400_000);
}

describe('passage of the day', () => {
  it('uses a UTC day key', () => {
    expect(utcDayKey(new Date('2026-12-22T23:30:00-05:00'))).toBe('2026-12-23');
  });

  it('is deterministic by date', () => {
    const d = dateAt(400);
    expect(dailyPassageFor(d)).toEqual(dailyPassageFor(new Date(d.getTime())));
  });

  it('balances across all eleven manifest entries in an eleven-day window', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 11; i += 1) seen.add(dailyPassageFor(dateAt(i)).passageKey);
    expect(seen.size).toBe(11);
    expect(DAILY_PASSAGE_MANIFEST).toHaveLength(11);
    expect(new Set(DAILY_PASSAGE_MANIFEST.map((p) => p.textId)).size).toBe(11);
  });

  it('uses only in-corpus text ids and well-formed passage keys', () => {
    expect(DAILY_PASSAGE_MANIFEST).toHaveLength(11);
    expect(new Set(DAILY_PASSAGE_MANIFEST.map((p) => p.textId)).size).toBe(11);
    expect(TEXT_IDS).toContain('talmud');
    for (const passage of DAILY_PASSAGE_MANIFEST) {
      expect(TEXT_IDS).toContain(passage.textId);
      expect(passage.passageKey.startsWith(`${passage.textId}:`)).toBe(true);
      expect(passage.sourceUrl.startsWith('https://')).toBe(true);
      expect(passage.translationLanguage).toBe('en');
      expect(passage.translationDirection).toBe('ltr');
      expect(['ltr', 'rtl']).toContain(passage.originalDirection);
    }
    expect(DAILY_PASSAGE_MANIFEST.some((p) => p.passageKey === 'talmud:Kiddushin:4:13')).toBe(false);
  });

  it('selects by UTC day even near midnight', () => {
    const lateLocal = new Date('2026-12-22T23:59:59-05:00');
    const sameUtc = new Date('2026-12-23T04:59:59.000Z');
    expect(utcDayKey(lateLocal)).toBe('2026-12-23');
    expect(dailyPassageFor(lateLocal).passageKey).toBe(dailyPassageFor(sameUtc).passageKey);
  });

  it('covers every valid text id exactly once and maps it to a tradition', () => {
    expect(new Set(DAILY_PASSAGE_MANIFEST.map((p) => p.textId))).toEqual(new Set(VALID_TEXT_IDS));
    for (const passage of DAILY_PASSAGE_MANIFEST) {
      expect(TEXT_TRADITION_ID[passage.textId as keyof typeof TEXT_TRADITION_ID]).toBe(passage.traditionId);
    }
  });

  it('does not repeat an entry inside a nine-day window', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 11; i += 1) {
      const p = dailyPassageFor(dateAt(i)).passageKey;
      expect(seen.has(p)).toBe(false);
      seen.add(p);
    }
  });
});
