import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HistoricalContextSchema } from '@ilm/shared';
import { getHistoricalContext } from '../src/services/historical-context';

describe('historical context', () => {
  it('the curated file validates against the shared schema', () => {
    const raw = JSON.parse(readFileSync(join(__dirname, '../data/historical-context.json'), 'utf8'));
    expect(() => HistoricalContextSchema.array().parse(raw)).not.toThrow();
  });

  it('returns the Quran corpus entry with dating, manuscripts and origin', () => {
    const context = getHistoricalContext('quran', '2');
    expect(context).toBeDefined();
    expect(context!.claims.some((claim) => claim.kind === 'composition')).toBe(true);
    expect(context!.claims.some((claim) => claim.kind === 'manuscript')).toBe(true);
    expect(context!.origin?.place).toContain('Mecca');
  });

  it('merges a book entry with its corpus entry, book claims first', () => {
    const context = getHistoricalContext('nt', 'John');
    expect(context).toBeDefined();
    expect(context!.claims[0].kind).toBe('composition');
    // The manuscript claim is stated once on the corpus entry.
    expect(context!.claims.some((claim) => claim.kind === 'manuscript')).toBe(true);
    expect(context!.origin?.place).toContain('Mediterranean');
  });

  it('matches book ids regardless of case, spaces or punctuation', () => {
    expect(getHistoricalContext('nt', '1 corinthians')).toEqual(getHistoricalContext('nt', '1Corinthians'));
  });

  it('returns a book entry that has no corpus entry', () => {
    const context = getHistoricalContext('torah', 'Genesis');
    expect(context?.claims.some((claim) => claim.basis === 'traditional')).toBe(true);
    expect(context?.claims.some((claim) => claim.basis === 'disputed')).toBe(true);
  });

  it('returns undefined when nothing is recorded', () => {
    expect(getHistoricalContext('tao')).toBeUndefined();
  });

  it('carries a source on every claim it serves', () => {
    for (const [textId, book] of [['quran', '2'], ['torah', 'Deuteronomy'], ['nt', 'Revelation']] as const) {
      const context = getHistoricalContext(textId, book);
      expect(context?.claims.length).toBeGreaterThan(0);
      for (const claim of context!.claims) expect(claim.source.length).toBeGreaterThan(0);
    }
  });

  it('defaults every claim to unreviewed until a specialist signs off', () => {
    const context = getHistoricalContext('nt', 'John');
    expect(context?.claims.length).toBeGreaterThan(0);
    expect(context?.claims.every((claim) => claim.review.status === 'unreviewed')).toBe(true);
  });

  it('rejects a reviewed claim with no reviewer or date', () => {
    const result = HistoricalContextSchema.safeParse({
      textId: 'nt',
      claims: [
        {
          kind: 'composition',
          startYear: 90,
          endYear: 110,
          basis: 'scholarly_consensus',
          label: 'x',
          source: 'y',
          review: { status: 'reviewed' },
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('accepts a reviewed claim that names a reviewer and a date', () => {
    const result = HistoricalContextSchema.safeParse({
      textId: 'nt',
      claims: [
        {
          kind: 'composition',
          startYear: 90,
          endYear: 110,
          basis: 'scholarly_consensus',
          label: 'x',
          source: 'y',
          review: { status: 'reviewed', reviewer: 'A Scholar', reviewedAt: '2026-01-31' },
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a reversed year range at the schema', () => {
    const result = HistoricalContextSchema.safeParse({
      textId: 'nt',
      claims: [
        {
          kind: 'composition',
          startYear: 100,
          endYear: 50,
          basis: 'disputed',
          label: 'reversed',
          source: 'test',
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});
