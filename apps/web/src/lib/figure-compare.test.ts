import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB_ROOT = join(__dirname, '../..');

const REQUIRED_KEYS = [
  'metaTitle',
  'metaDescription',
  'title',
  'description',
  'allFigures',
  'figureALabel',
  'figureBLabel',
  'swap',
  'loadError',
  'corporaCount',
  'sharedCorporaLabel',
  'colTradition',
  'unitSurah',
  'unitVerse',
  'unitHonestyNote',
  'weighFigure',
] as const;

describe('Side-by-Side Figure Comparison (PR 2)', () => {
  it('keeps figures/compare/page.tsx as a Server Component shell', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/app/[locale]/figures/compare/page.tsx'), 'utf8');
    expect(src).not.toMatch(/^\s*['"]use client['"]/m);
    expect(src).toContain('FigureCompareClient');
  });

  it('ships complete EN, AR, and HE localization for figuresCompare', () => {
    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        figuresCompare: Record<string, string>;
      };
      for (const k of REQUIRED_KEYS) {
        expect(json.figuresCompare[k]?.trim().length, `${loc}.figuresCompare.${k}`).toBeGreaterThan(0);
      }
    }
  });
});
