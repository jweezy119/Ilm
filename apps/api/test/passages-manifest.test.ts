import { describe, expect, it } from 'vitest';
import { manifestFingerprint, type ManifestFingerprintInput } from '../src/routes/passages';

const input: ManifestFingerprintInput = {
  totals: { passages: 62154, books: 380, crossReferences: 0 },
  texts: [
    {
      textId: 'quran',
      passageCount: 6236,
      bookCount: 114,
      themeCount: 78,
      crossRefCount: 0,
      alignmentCount: 0,
    },
  ],
  traditionsCount: 1,
  traditionIds: ['islam'],
};

const coverage = {
  indexedPassages: 62154,
  allTexts: ['quran'],
  indexedTexts: ['quran'],
};

describe('manifest fingerprint', () => {
  it('is stable for unchanged content and changes when content changes', () => {
    const first = manifestFingerprint(input, coverage);
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    expect(manifestFingerprint(input, coverage)).toBe(first);

    expect(
      manifestFingerprint({ ...input, totals: { ...input.totals, passages: input.totals.passages + 1 } }, coverage),
    ).not.toBe(first);

    expect(manifestFingerprint(input, { ...coverage, indexedPassages: coverage.indexedPassages - 1 })).not.toBe(first);
  });
});
