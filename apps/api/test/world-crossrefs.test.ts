import { describe, expect, it } from 'vitest';
import {
  computeThematicEdgeScore,
  extractConceptTokens,
  selectWorldCrossRefCandidates,
  type LinkablePassage,
} from '../src/services/world-crossrefs';

describe('world-crossrefs', () => {
  it('extracts meaningful concept tokens and filters stopwords', () => {
    const tokens = extractConceptTokens('Conquer anger with patience and forgiveness, not with hatred.');
    expect(tokens.has('conquer')).toBe(true);
    expect(tokens.has('anger')).toBe(true);
    expect(tokens.has('patience')).toBe(true);
    expect(tokens.has('forgiveness')).toBe(true);
    expect(tokens.has('hatred')).toBe(true);
    expect(tokens.has('with')).toBe(false);
    expect(tokens.has('not')).toBe(false);
  });

  it('scores shared themes and shared terms deterministically', () => {
    const res = computeThematicEdgeScore(
      new Map([['forgiveness', 0.85], ['patience', 0.8]]),
      new Map([['forgiveness', 0.9], ['patience', 0.75]]),
      extractConceptTokens('Conquer anger with patience and forgiveness'),
      extractConceptTokens('Repel anger through patience and forgiveness')
    );
    expect(res.sharedThemes).toEqual(['forgiveness', 'patience']);
    expect(res.sharedTerms).toEqual(['anger', 'forgiveness', 'patience']);
    expect(res.score).toBeGreaterThan(0.75);
    expect(res.score).toBeLessThanOrEqual(0.95);
  });

  it('enforces cross-corpus diversity cap (at most 1 edge per target tradition per world passage)', () => {
    const gita: LinkablePassage = {
      id: 'w1',
      passageKey: 'gita:bhagavad-gita:16:2',
      textId: 'gita',
      translation: 'Nonviolence, truth, absence of anger, renunciation, compassion and forgiveness.',
      themes: [
        { themeId: 'forgiveness', score: 0.9 },
        { themeId: 'compassion', score: 0.85 },
      ],
    };

    const anchors: LinkablePassage[] = [
      {
        id: 'q1',
        passageKey: 'quran:42:1:40',
        textId: 'quran',
        translation: 'Whoever pardons with compassion and forgiveness, his reward is with God.',
        themes: [
          { themeId: 'forgiveness', score: 0.9 },
          { themeId: 'compassion', score: 0.85 },
        ],
      },
      {
        id: 'q2',
        passageKey: 'quran:3:1:134',
        textId: 'quran',
        translation: 'Those who restrain anger and show forgiveness and compassion to people.',
        themes: [
          { themeId: 'forgiveness', score: 0.88 },
          { themeId: 'compassion', score: 0.84 },
        ],
      },
      {
        id: 'dhp1',
        passageKey: 'dhammapada:dhammapada:1:5',
        textId: 'dhammapada',
        translation: 'Hatred never ceases by hatred; absence of anger and compassion brings forgiveness.',
        themes: [
          { themeId: 'forgiveness', score: 0.85 },
          { themeId: 'compassion', score: 0.9 },
        ],
      },
    ];

    const edges = selectWorldCrossRefCandidates([gita], anchors, { maxPerWorldPassage: 4, minScore: 0.45 });
    expect(edges).toHaveLength(2);
    const targets = edges.map((e) => e.targetPassageId);
    expect(targets).toContain('dhp1');
    // Only 1 Quran edge picked despite 2 strong Quran anchors
    expect(targets.filter((id) => id === 'q1' || id === 'q2')).toHaveLength(1);
    expect(edges[0].detectedBy).toBe('derived');
    expect(edges[0].notes).toContain('Shared themes:');
  });
});
