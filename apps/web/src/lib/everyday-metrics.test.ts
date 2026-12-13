import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  WEIGHT_DIMENSIONS,
  WEIGHT_PRESETS,
  WEIGHT_PRESET_SLUGS,
  detectActiveWeightPreset,
  largestRemainderPercentages,
  normalizeWeightShares,
} from './weight-presets';
import { bandLabelKey, scoreBandOf } from './score-explainer';

const WEB_ROOT = join(__dirname, '../..');

describe('Everyday-friendly weights, presets & score bands (PR 1: R1, R3, R4, R5, R6, R9)', () => {
  it('defines five semantic presets that each sum to exactly 1.00 with all dimensions in [0, 1]', () => {
    expect([...WEIGHT_PRESET_SLUGS]).toEqual([
      'balanced',
      'linguistic',
      'narrative',
      'thematic',
      'historical',
    ]);

    for (const slug of WEIGHT_PRESET_SLUGS) {
      const preset = WEIGHT_PRESETS[slug];
      let sum = 0;
      for (const dim of WEIGHT_DIMENSIONS) {
        expect(preset[dim], `${slug}.${dim}`).toBeGreaterThanOrEqual(0);
        expect(preset[dim], `${slug}.${dim}`).toBeLessThanOrEqual(1);
        sum += preset[dim];
      }
      expect(Math.round(sum * 1000) / 1000, `${slug} sum`).toBe(1);
    }
  });

  it('detects exact & normalized presets, rejects slider drift outside 0.015, and returns custom when touched', () => {
    expect(detectActiveWeightPreset(WEIGHT_PRESETS.linguistic, false)).toBe('linguistic');
    // Non-unit-sum proportional scaling still identifies the preset
    expect(
      detectActiveWeightPreset(
        { thematic: 0.5, linguistic: 0.4, narrative: 0.4, historical: 0.3, theological: 0.4 },
        false
      )
    ).toBe('balanced');

    // Single slider nudge outside 0.015 -> custom
    expect(
      detectActiveWeightPreset({ ...WEIGHT_PRESETS.balanced, thematic: 0.35 }, false)
    ).toBe('custom');

    // Even an exact match returns 'custom' when touched === true (prevents flicker while dragging)
    expect(detectActiveWeightPreset(WEIGHT_PRESETS.balanced, true)).toBe('custom');
  });

  it('rounds shares via largest-remainder so integer percentages always sum to 100 (R4)', () => {
    expect(largestRemainderPercentages([0.333, 0.333, 0.334])).toEqual([33, 33, 34]);
    expect(largestRemainderPercentages([0.25, 0.25, 0.25, 0.25])).toEqual([25, 25, 25, 25]);
    expect(largestRemainderPercentages([0.999, 0.001, 0, 0, 0])).toEqual([100, 0, 0, 0, 0]);

    for (const slug of WEIGHT_PRESET_SLUGS) {
      const shares = normalizeWeightShares(WEIGHT_PRESETS[slug]);
      const sum = WEIGHT_DIMENSIONS.reduce((acc, dim) => acc + shares[dim], 0);
      expect(sum, `${slug} normalized sum`).toBe(100);
    }
  });

  it('maps boundary, out-of-range, and NaN scores to clear match bands (R1, R9)', () => {
    expect(scoreBandOf(0)).toBe('faint');
    expect(scoreBandOf(0.14)).toBe('faint');
    expect(scoreBandOf(0.15)).toBe('partial');
    expect(scoreBandOf(0.44)).toBe('partial');
    expect(scoreBandOf(0.45)).toBe('good');
    expect(scoreBandOf(0.74)).toBe('good');
    expect(scoreBandOf(0.75)).toBe('strong');
    expect(scoreBandOf(1)).toBe('strong');

    // Clamping & NaN resilience
    expect(scoreBandOf(-0.1)).toBe('faint');
    expect(scoreBandOf(1.1)).toBe('strong');
    expect(scoreBandOf(Number.NaN)).toBe('faint');

    expect(bandLabelKey('strong')).toBe('bands.strong');
    expect(bandLabelKey('faint')).toBe('bands.faint');
  });

  it('ships complete EN, AR, and HE localization with parameterized threshold & R5 compliance', () => {
    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        settings: { lenses: Record<string, unknown> };
        weigh: {
          bands: Record<string, string>;
          source: Record<string, string>;
          plainMath: Record<string, string>;
          legend: Record<string, string>;
        };
      };

      // Settings lenses (R3 semantic slugs + R5 no unverified Arabic/Hebrew claim pairs)
      for (const slug of WEIGHT_PRESET_SLUGS) {
        const entry = json.settings.lenses[slug] as { label?: string; description?: string };
        expect(entry?.label?.trim().length, `${loc}.settings.lenses.${slug}.label`).toBeGreaterThan(0);
        expect(entry?.description?.trim().length, `${loc}.settings.lenses.${slug}.description`).toBeGreaterThan(0);
      }

      // Bands & disclaimer (R1, R9)
      for (const k of ['strong', 'good', 'partial', 'faint', 'matchReadout', 'disclaimer']) {
        expect(json.weigh.bands[k]?.trim().length, `${loc}.weigh.bands.${k}`).toBeGreaterThan(0);
      }

      // Source explanations (R2: only schema-confirmed sources)
      for (const k of ['jev', 'laya', 'local', 'derived', 'manual']) {
        expect(json.weigh.source[k]?.trim().length, `${loc}.weigh.source.${k}`).toBeGreaterThan(0);
        expect(json.weigh.source[k]).toContain(`(${k})`);
      }

      // Parameterized threshold & counts (R6)
      expect(json.weigh.plainMath.mixedThreshold).toContain('{threshold}');
      expect(json.weigh.plainMath.mixedThreshold.replace('{threshold}', '0.30')).toContain('0.30');
      expect(json.weigh.plainMath.termsMatched).toContain('{matched}');
      expect(json.weigh.plainMath.termsMatched).toContain('{total}');

      // Legend keys
      for (const k of ['trigger', 'close', 'bandsTitle', 'bandsBody', 'sourcesTitle', 'sourcesBody', 'alignmentTitle', 'alignmentBody']) {
        expect(json.weigh.legend[k]?.trim().length, `${loc}.weigh.legend.${k}`).toBeGreaterThan(0);
      }
    }
  });
});
