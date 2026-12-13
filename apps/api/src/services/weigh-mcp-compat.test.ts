import { describe, it, expect } from 'vitest';
import { WeighResponseSchema } from '@ilm/shared';
import { buildWeighReasoning } from './weigh-reasoning';
import { buildScoringBreakdown } from './weigh';

/**
 * R7 Schema-Superset Test:
 * Ensures `ilm_weigh` output remains a strict backward-compatible superset of
 * the MCP v2.2.0 response shape and enforces the R1 `traditionAlignmentScore`
 * rename (never `consensusScore`).
 */
describe('weigh MCP v2.2.0 schema-superset compatibility (R1, R7)', () => {
  const V2_2_0_REQUIRED_TOP_LEVEL_KEYS = [
    'input',
    'inputKind',
    'overall',
    'traditions',
    'source',
    'tookMs',
  ] as const;

  const V2_2_0_REQUIRED_TRADITION_KEYS = [
    'textId',
    'verdict',
    'addressed',
    'counts',
    'evidence',
  ] as const;

  it('accepts a strict v2.2.0 payload without optional additive fields', () => {
    const v220Payload = {
      input: 'Forgiving others is required',
      inputKind: 'statement',
      overall: 'supported',
      traditions: [
        {
          textId: 'nt',
          verdict: 'addressed',
          addressed: 0.9,
          counts: { supports: 1 },
          evidence: [
            {
              passageKey: 'nt:matthew:6:14',
              textId: 'nt',
              reference: 'Matthew 6:14',
              translation: 'For if you forgive others their trespasses...',
              originalText: '',
              stance: 'supports',
              strength: 0.91,
              source: 'jev',
            },
          ],
        },
      ],
      source: 'jev',
      tookMs: 120,
    };

    const parsed = WeighResponseSchema.safeParse(v220Payload);
    expect(parsed.success).toBe(true);
  });

  it('produces an enriched payload that is a strict superset of v2.2.0 and uses traditionAlignmentScore (not consensusScore)', () => {
    const traditions = [
      {
        textId: 'nt' as const,
        verdict: 'addressed' as const,
        addressed: 0.9,
        counts: { supports: 1 },
        evidence: [
          {
            passageKey: 'nt:matthew:6:14',
            textId: 'nt' as const,
            reference: 'Matthew 6:14',
            translation: 'For if you forgive others their trespasses...',
            originalText: '',
            stance: 'supports' as const,
            strength: 0.91,
            source: 'jev' as const,
          },
        ],
      },
    ];

    const reasoning = buildWeighReasoning({
      input: 'Forgiving others is required',
      requestedTexts: ['nt'],
      traditions,
      hasFigure: false,
      counterSearchTerms: ['vengeance', 'retribution'],
    });

    const enriched = {
      input: 'Forgiving others is required',
      inputKind: 'statement' as const,
      overall: 'supported' as const,
      traditions,
      source: 'jev' as const,
      tookMs: 145,
      scoring: buildScoringBreakdown('statement', traditions, 'jev'),
      reasoning,
    };

    const parsed = WeighResponseSchema.safeParse(enriched);
    expect(parsed.success).toBe(true);

    // Every v2.2.0 required key is still present
    for (const key of V2_2_0_REQUIRED_TOP_LEVEL_KEYS) {
      expect(enriched).toHaveProperty(key);
    }
    for (const key of V2_2_0_REQUIRED_TRADITION_KEYS) {
      expect(enriched.traditions[0]).toHaveProperty(key);
    }

    // R1: `traditionAlignmentScore` is present and `consensusScore` does NOT exist
    expect(enriched.reasoning).toHaveProperty('traditionAlignmentScore');
    expect(enriched.reasoning).not.toHaveProperty('consensusScore');
  });
});
