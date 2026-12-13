import { describe, it, expect } from 'vitest';
import type { TextId, WeighTradition } from '@ilm/shared';
import {
  COUNTER_RELEVANCE_FLOOR,
  POLARITY_VERSION,
  analyzeClaimStructure,
  buildWeighReasoning,
  counterTermsForInput,
  passesCounterRelevanceFloor,
} from './weigh-reasoning';

describe('weigh-reasoning (R1, R3, R6 & adversarial matrix)', () => {
  it('classifies adversarial claim structures accurately', () => {
    // Universal claim
    expect(analyzeClaimStructure('All prophets were married', false)).toBe('universal');
    // Comparative claim
    expect(analyzeClaimStructure('Moses is mentioned more than Jesus', true)).toBe('comparative');
    // Quantitative figure query -> NO counter-retrieval
    const quant = analyzeClaimStructure('How many times does Moses appear?', true);
    expect(quant).toBe('quantitative_figure');
    expect(counterTermsForInput('How many times does Moses appear?', quant)).toEqual([]);
    // Conditional claim -> qualification, not opposition
    expect(analyzeClaimStructure('Unless one is born again, he cannot see the kingdom', false)).toBe('conditional');
    // Simple claim
    expect(analyzeClaimStructure('Charity helps the poor', false)).toBe('simple');
  });

  it('suppresses context-trap phrases in polarities.json (R6)', () => {
    // Eph 6:17: "sword of the Spirit" must NOT auto-trigger peace/war counter-terms
    expect(counterTermsForInput('Take the sword of the Spirit which is the word of God', 'simple')).toEqual([]);
    // Lev 3: "peace offering" must NOT auto-trigger sword/war counter-terms
    expect(counterTermsForInput('Bring a peace offering to the altar', 'simple')).toEqual([]);
    // Genuine uncontested polarity triggers counter-terms
    const forgiveCounters = counterTermsForInput('Forgiving others is required', 'universal');
    expect(forgiveCounters.length).toBeGreaterThan(0);
    expect(forgiveCounters).toContain('vengeance');
  });

  it('enforces the R3 >= 60% counter-evidence relevance floor', () => {
    expect(COUNTER_RELEVANCE_FLOOR).toBe(0.6);
    // Weak lexical match (0.35 vs 0.80 top confirming = 43.75% < 60%) MUST fail
    expect(passesCounterRelevanceFloor(0.35, 0.8)).toBe(false);
    // Zero score MUST fail
    expect(passesCounterRelevanceFloor(0, 0.8)).toBe(false);
    // Strong counter match (0.52 vs 0.80 = 65% >= 60%) passes
    expect(passesCounterRelevanceFloor(0.52, 0.8)).toBe(true);
    // Exact boundary (0.48 vs 0.80 = 60%) passes
    expect(passesCounterRelevanceFloor(0.48, 0.8)).toBe(true);
  });

  it('handles universal claim with silent traditions and empty counter-evidence honestly', () => {
    const requested: TextId[] = ['quran', 'torah', 'tao'];
    const traditions: WeighTradition[] = [
      {
        textId: 'quran',
        verdict: 'addressed',
        addressed: 0.88,
        counts: { supports: 1 },
        evidence: [
          {
            passageKey: 'quran:13:1:38',
            textId: 'quran',
            reference: '13 1:38',
            translation: 'We sent messengers before you and appointed for them wives and descendants.',
            originalText: '',
            stance: 'supports',
            strength: 0.86,
            source: 'jev',
          },
        ],
      },
      {
        textId: 'torah',
        verdict: 'unaddressed',
        addressed: 0.05,
        counts: { unrelated: 2 },
        evidence: [
          {
            passageKey: 'torah:genesis:1:1',
            textId: 'torah',
            reference: 'Genesis 1:1',
            translation: 'In the beginning...',
            originalText: '',
            stance: 'unrelated',
            strength: 0,
            source: 'jev',
          },
        ],
      },
      // 'tao' omitted completely (0 candidates) -> must land in `silent` without throwing
    ];

    const reasoning = buildWeighReasoning({
      input: 'All prophets were married',
      requestedTexts: requested,
      traditions,
      hasFigure: false,
      counterSearchTerms: ['celibate'],
      counterSilentTraditions: ['quran', 'torah', 'tao'],
    });

    expect(reasoning.claimStructure).toBe('universal');
    expect(reasoning.polarityVersion).toBe(POLARITY_VERSION);
    expect(reasoning.traditionAlignment.supporting).toEqual(['quran']);
    expect(reasoning.traditionAlignment.opposing).toEqual([]);
    expect(reasoning.traditionAlignment.silent).toEqual(['torah', 'tao']);
    expect(reasoning.traditionAlignmentScore).toBe(1);
    expect(reasoning.strongestFor?.passageKey).toBe('quran:13:1:38');
    expect(reasoning.strongestAgainst).toBeNull();
    expect(reasoning.counterSilentTraditions).toEqual(['quran', 'torah', 'tao']);
  });

  it('keeps conditional qualification in `qualified` rather than `opposing`', () => {
    const traditions: WeighTradition[] = [
      {
        textId: 'nt',
        verdict: 'addressed',
        addressed: 0.92,
        counts: { qualifies: 1 },
        evidence: [
          {
            passageKey: 'nt:john:3:3',
            textId: 'nt',
            reference: 'John 3:3',
            translation: 'Unless one is born again he cannot see the kingdom of God.',
            originalText: '',
            stance: 'qualifies',
            strength: 0.9,
            source: 'jev',
          },
        ],
      },
    ];

    const reasoning = buildWeighReasoning({
      input: 'Unless one is born again, he cannot enter',
      requestedTexts: ['nt'],
      traditions,
      hasFigure: false,
      counterSearchTerms: [],
    });

    expect(reasoning.claimStructure).toBe('conditional');
    expect(reasoning.traditionAlignment.qualified).toEqual(['nt']);
    expect(reasoning.traditionAlignment.opposing).toEqual([]);
    expect(reasoning.traditionAlignmentScore).toBe(0);
    expect(reasoning.strongestAgainst).toBeNull();
  });

  it('computes traditionAlignmentScore accurately when traditions split supporting vs opposing', () => {
    const traditions: WeighTradition[] = [
      {
        textId: 'quran',
        verdict: 'addressed',
        addressed: 0.9,
        counts: { supports: 1 },
        evidence: [
          {
            passageKey: 'quran:2:1:263',
            textId: 'quran',
            reference: '2 1:263',
            translation: 'Kind speech and forgiveness are better than charity followed by injury.',
            originalText: '',
            stance: 'supports',
            strength: 0.85,
            source: 'jev',
          },
        ],
      },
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
            translation: 'If you forgive others their trespasses...',
            originalText: '',
            stance: 'supports',
            strength: 0.91,
            source: 'jev',
          },
        ],
      },
      {
        textId: 'torah',
        verdict: 'addressed',
        addressed: 0.82,
        counts: { contradicts: 1 },
        evidence: [
          {
            passageKey: 'torah:exodus:21:24',
            textId: 'torah',
            reference: 'Exodus 21:24',
            translation: 'Eye for eye, tooth for tooth...',
            originalText: '',
            stance: 'contradicts',
            strength: 0.78,
            source: 'jev',
          },
        ],
      },
    ];

    const reasoning = buildWeighReasoning({
      input: 'Forgiving others is always required',
      requestedTexts: ['quran', 'nt', 'torah'],
      traditions,
      hasFigure: false,
      counterSearchTerms: ['vengeance', 'retribution'],
    });

    // 2 supporting vs 1 opposing => max(2, 1) / 3 = 0.667
    expect(reasoning.traditionAlignmentScore).toBe(0.667);
    expect(reasoning.strongestFor?.passageKey).toBe('nt:matthew:6:14');
    expect(reasoning.strongestAgainst?.passageKey).toBe('torah:exodus:21:24');
  });
});
