import { describe, it, expect } from 'vitest';
import { WeighResponseSchema, type WeighTradition } from '@ilm/shared';
import {
  WEIGH_MIXED_THRESHOLD,
  buildScoringBreakdown,
  detectFigureInInput,
  overallOf,
} from './weigh';

describe('weigh figure detection, scoring breakdown & schema compatibility', () => {
  it('detects Moses and other canonical figures across EN, AR, HE, and transliterations on word boundaries', () => {
    expect(detectFigureInInput('How many times does Moses appear across the books?')?.slug).toBe('moses');
    expect(detectFigureInInput('How is Musa described in the Quran?')?.slug).toBe('moses');
    expect(detectFigureInInput('كم مرة يُذكر موسى في الكتب المختلفة؟')?.slug).toBe('moses');
    expect(detectFigureInInput('כמה פעמים מופיע משה בתורה?')?.slug).toBe('moses');
    expect(detectFigureInInput('Abraham (Ibrahim / Avraham) is called a friend of God')?.slug).toBe('abraham');
    expect(detectFigureInInput('What does scripture say about Isa and Maryam?')?.slug).toBe('jesus');

    // Word-boundary protection: partial substrings must not false-positive
    expect(detectFigureInInput('The mosaic tile was ancient')).toBeNull();
    expect(detectFigureInInput('Forgiving others is required')).toBeNull();
  });

  it('computes scoring breakdown in exact mathematical parity with overallOf()', () => {
    const traditions: WeighTradition[] = [
      {
        textId: 'quran',
        verdict: 'addressed',
        addressed: 0.91,
        counts: { supports: 1, qualifies: 1 },
        evidence: [
          {
            passageKey: 'quran:2:1:255',
            textId: 'quran',
            reference: '2 1:255',
            translation: 'Sample support',
            originalText: '',
            stance: 'supports',
            strength: 0.84,
            source: 'jev',
          },
          {
            passageKey: 'quran:3:1:1',
            textId: 'quran',
            reference: '3 1:1',
            translation: 'Sample qualify',
            originalText: '',
            stance: 'qualifies',
            strength: 0.45,
            source: 'jev',
          },
        ],
      },
      {
        textId: 'nt',
        verdict: 'addressed',
        addressed: 0.78,
        counts: { contradicts: 1 },
        evidence: [
          {
            passageKey: 'nt:matthew:5:1',
            textId: 'nt',
            reference: 'Matthew 5:1',
            translation: 'Sample oppose',
            originalText: '',
            stance: 'contradicts',
            strength: 0.62,
            source: 'jev',
          },
        ],
      },
    ];

    expect(overallOf('statement', traditions)).toBe('mixed');
    const breakdown = buildScoringBreakdown('statement', traditions, 'jev');
    expect(breakdown.method).toBe('jev_choice_noul');
    expect(breakdown.formula).toBe('support_vs_contradict_sum');
    expect(breakdown.supportTotal).toBe(0.84);
    expect(breakdown.contradictTotal).toBe(0.62);
    expect(breakdown.qualifyTotal).toBe(0.45);
    expect(breakdown.mentionTotal).toBe(0);
    expect(breakdown.mixedThreshold).toBe(WEIGH_MIXED_THRESHOLD);
    expect(breakdown.passagesExamined).toBe(3);
    expect(breakdown.traditionsAddressed).toBe(2);

    const laya = buildScoringBreakdown('statement', traditions, 'laya');
    expect(laya.method).toBe('laya_choice_noul');
    expect(laya.formula).toBe('support_vs_contradict_sum');

    const derived = buildScoringBreakdown('statement', traditions, 'derived');
    expect(derived.method).toBe('derived_lexical_overlap');
    expect(derived.formula).toBe('literal_term_overlap');
  });

  it('keeps WeighResponseSchema backward-compatible with MCP v2.2.0 (legacy + enriched payloads)', () => {
    const legacyPayload = {
      input: 'Forgiving others is required',
      inputKind: 'statement',
      overall: 'supported',
      traditions: [],
      source: 'derived',
      tookMs: 42,
    };
    expect(WeighResponseSchema.safeParse(legacyPayload).success).toBe(true);

    const enrichedPayload = {
      ...legacyPayload,
      scoring: {
        method: 'derived_lexical_overlap',
        supportTotal: 0,
        contradictTotal: 0,
        qualifyTotal: 0,
        mentionTotal: 1.5,
        mixedThreshold: 0.3,
        passagesExamined: 3,
        traditionsAddressed: 1,
        formula: 'literal_term_overlap',
      },
      figureBreakdown: {
        slug: 'moses',
        name: 'Moses',
        totalMentions: 850,
        corpora: [
          { textId: 'torah', mentions: 615, unit: 'verse', forms: ['משה', 'Moses'] },
          { textId: 'quran', mentions: 34, unit: 'surah', forms: ['موسى', 'Musa'] },
        ],
      },
    };
    expect(WeighResponseSchema.safeParse(enrichedPayload).success).toBe(true);
  });
});
