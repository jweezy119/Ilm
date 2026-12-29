import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB_ROOT = join(__dirname, '../..');

const REQUIRED_WEIGH_KEYS = [
  'depthLabel',
  'depthStandard',
  'depthDeep',
  'cat_figures',
  'cat_claims',
  'cat_questions',
  'presetMoses',
  'presetAbraham',
  'presetJesusMary',
  'presetForgiving',
  'presetSoul',
  'presetCharity',
  'presetCreation',
  'presetFasting',
  'presetAfterlife',
  'presetInterest',
  'figureTitle',
  'figureTotal',
  'figureViewFull',
  'unitSurah',
  'unitVerse',
  'figureUnitNote',
  'howCalculated',
  'calcSupportSum',
  'calcContradictSum',
  'calcQualifySum',
  'calcMentionSum',
  'calcMethodLabel',
  'calcMethodJev',
  'calcMethodLaya',
  'calcMethodDerived',
  'calcExaminedLabel',
  'calcExaminedValue',
  'calcFormulaJev',
  'calcFormulaDerived',
  'calcChoice',
  'calcGate',
  'calcTerms',
] as const;

describe('Weigh teaching presets, figure breakdown & score calculation UI', () => {
  it('ships complete EN, AR, and HE localization for all new weigh keys', () => {
    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        weigh: Record<string, string>;
      };
      for (const key of REQUIRED_WEIGH_KEYS) {
        expect(typeof json.weigh[key], `${loc}.weigh.${key}`).toBe('string');
        expect(json.weigh[key].trim().length, `${loc}.weigh.${key} non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it('wires accessible progressive disclosure, figure breakdown card, and 3/5 depth toggle in WeighClient', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/app/[locale]/weigh/WeighClient.tsx'), 'utf8');
    expect(src).toContain('aria-expanded={open}');
    expect(src).toContain('aria-controls="weigh-scoring-breakdown"');
    expect(src).toContain('FigureBreakdownCard');
    expect(src).toContain('ScoreBreakdownPanel');
    expect(src).toContain('DEPTH_OPTIONS');
    expect(src).toContain('presetMoses');
  });
});
