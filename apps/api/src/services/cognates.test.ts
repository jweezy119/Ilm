import { describe, expect, it } from 'vitest';
import { findSemiticCognates, getAllSemiticCognates } from './cognates';

describe('Semitic trilateral root cognates', () => {
  it('ships 40 unique attested Arabic <-> Hebrew/Aramaic cognate pairs', () => {
    const all = getAllSemiticCognates();
    expect(all.length).toBe(40);

    const keys = new Set(all.map((c) => `${c.arabicRoot}|${c.hebrewRoot}`));
    expect(keys.size).toBe(all.length);

    for (const c of all) {
      expect(c.arabicRoot.trim().length).toBeGreaterThan(0);
      expect(c.hebrewRoot.trim().length).toBeGreaterThan(0);
      expect(c.gloss.trim().length).toBeGreaterThan(0);
      expect(c.arabicForm.trim().length).toBeGreaterThan(0);
      expect(c.hebrewForm.trim().length).toBeGreaterThan(0);
    }
  });

  it('resolves every curated pair bidirectionally via its canonical forms', () => {
    for (const c of getAllSemiticCognates()) {
      const fromAr = findSemiticCognates(c.arabicForm, 'arabic');
      expect(
        fromAr.some((m) => m.arabicRoot === c.arabicRoot && m.hebrewRoot === c.hebrewRoot),
        `Arabic form "${c.arabicForm}" should match ${c.arabicRoot} <-> ${c.hebrewRoot}`
      ).toBe(true);

      const fromHe = findSemiticCognates(c.hebrewForm, 'hebrew');
      expect(
        fromHe.some((m) => m.arabicRoot === c.arabicRoot && m.hebrewRoot === c.hebrewRoot),
        `Hebrew form "${c.hebrewForm}" should match ${c.arabicRoot} <-> ${c.hebrewRoot}`
      ).toBe(true);
    }
  });

  it('handles Arabic diacritics and Hebrew niqqud cleanly', () => {
    const ar = findSemiticCognates('سَلَامٌ', 'arabic');
    expect(ar.some((c) => c.hebrewRoot === 'ש-ל-ם')).toBe(true);

    const he = findSemiticCognates('שְׁמַע', 'hebrew');
    expect(he.some((c) => c.arabicRoot === 'س-م-ع')).toBe(true);

    const arRepent = findSemiticCognates('تَوْبَة', 'arabic');
    expect(arRepent.some((c) => c.hebrewRoot === 'ש-ו-ב')).toBe(true);
  });

  it('enforces exact match for 2-letter stems so unrelated longer words do not false-match', () => {
    // Exact 2-letter words match
    expect(findSemiticCognates('دم', 'arabic').some((c) => c.arabicRoot === 'د-م')).toBe(true);
    expect(findSemiticCognates('דם', 'hebrew').some((c) => c.hebrewRoot === 'ד-ם')).toBe(true);
    expect(findSemiticCognates('حي', 'arabic').some((c) => c.arabicRoot === 'ح-ي-ي')).toBe(true);
    expect(findSemiticCognates('חי', 'hebrew').some((c) => c.hebrewRoot === 'ח-י-ה')).toBe(true);

    // Unrelated words containing 'دم' / 'דם' as a 2-letter substring must NOT match 'د-م'
    expect(findSemiticCognates('آدم', 'arabic').some((c) => c.arabicRoot === 'د-م')).toBe(false);
    expect(findSemiticCognates('قدم', 'arabic').some((c) => c.arabicRoot === 'د-م')).toBe(false);
    expect(findSemiticCognates('אדם', 'hebrew').some((c) => c.hebrewRoot === 'ד-ם')).toBe(false);
  });
});
