import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WeighTradition } from '@ilm/shared';
import {
  DEFAULT_MIXED_THRESHOLD,
  DEFAULT_QUALIFY_WEIGHT,
  recomputeWeighSensitivity,
} from './weigh-sensitivity';

const WEB_ROOT = join(__dirname, '../..');

describe('Classroom Weigh sensitivity simulator & printable handouts (PR 1)', () => {
  const sampleTraditions: WeighTradition[] = [
    {
      textId: 'quran',
      verdict: 'addressed',
      addressed: 0.9,
      counts: { supports: 1, qualifies: 1 },
      evidence: [
        {
          passageKey: 'quran:2:1:255',
          textId: 'quran',
          reference: '2 1:255',
          translation: 'Sample support',
          originalText: '',
          stance: 'supports',
          strength: 0.75,
          source: 'jev',
        },
        {
          passageKey: 'quran:3:1:1',
          textId: 'quran',
          reference: '3 1:1',
          translation: 'Sample qualify',
          originalText: '',
          stance: 'qualifies',
          strength: 0.6,
          source: 'jev',
        },
      ],
    },
    {
      textId: 'nt',
      verdict: 'addressed',
      addressed: 0.85,
      counts: { contradicts: 1 },
      evidence: [
        {
          passageKey: 'nt:matthew:5:1',
          textId: 'nt',
          reference: 'Matthew 5:1',
          translation: 'Sample contradict',
          originalText: '',
          stance: 'contradicts',
          strength: 0.45,
          source: 'jev',
        },
      ],
    },
  ];

  it('matches official verdict at default parameters and flips cleanly when threshold rises', () => {
    const atDefault = recomputeWeighSensitivity('statement', sampleTraditions, 'mixed', {
      mixedThreshold: DEFAULT_MIXED_THRESHOLD,
      qualifyWeight: DEFAULT_QUALIFY_WEIGHT,
    });
    expect(atDefault.simulatedOverall).toBe('mixed');
    expect(atDefault.changedFromOfficial).toBe(false);

    // Raising mixed threshold above 0.45 flips mixed -> supported
    const stricter = recomputeWeighSensitivity('statement', sampleTraditions, 'mixed', {
      mixedThreshold: 0.55,
      qualifyWeight: 0,
    });
    expect(stricter.simulatedOverall).toBe('supported');
    expect(stricter.changedFromOfficial).toBe(true);
  });

  it('adds qualify weight into effectiveSupport accurately', () => {
    const res = recomputeWeighSensitivity('statement', sampleTraditions, 'mixed', {
      mixedThreshold: 0.3,
      qualifyWeight: 0.5,
    });
    expect(res.effectiveSupport).toBe(1.05); // 0.75 + 0.6 * 0.5
  });

  it('ships @media print rules and complete EN/AR/HE localization for print & simulator keys', () => {
    const css = readFileSync(join(WEB_ROOT, 'src/app/globals.css'), 'utf8');
    expect(css).toContain('@media print');
    expect(css).toContain('break-inside: avoid');

    const simKeys = [
      'simTitle',
      'simReset',
      'simThresholdLabel',
      'simQualifyLabel',
      'simSimulatedVerdict',
      'simChangedNote',
      'simUnchangedNote',
    ];
    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        common: Record<string, string>;
        weigh: Record<string, string>;
      };
      expect(json.common.printHandout?.trim().length).toBeGreaterThan(0);
      for (const k of simKeys) {
        expect(json.weigh[k]?.trim().length, `${loc}.weigh.${k}`).toBeGreaterThan(0);
      }
    }
  });
});
