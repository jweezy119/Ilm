import { describe, expect, it } from 'vitest';
import type { CorpusVerdict, WeighPassageStance, WeighTradition } from '@ilm/shared';
import { localInputKind, overallOf, stanceFromScore } from '../src/services/weigh';

function tradition(
  verdict: CorpusVerdict,
  items: Array<[WeighPassageStance, number]> = []
): WeighTradition {
  return {
    textId: 'nt',
    verdict,
    addressed: verdict === 'addressed' ? 0.9 : verdict === 'partial' ? 0.5 : 0.1,
    counts: {},
    evidence: items.map(([stance, strength], i) => ({
      passageKey: `nt:Test:1:${i + 1}`,
      textId: 'nt',
      reference: `Test 1:${i + 1}`,
      translation: 'verbatim',
      originalText: '',
      stance,
      strength,
      source: 'jev',
    })),
  };
}

describe('stanceFromScore', () => {
  it('reads a statement rubric as support, qualification, silence or contradiction', () => {
    expect(stanceFromScore('statement', 0).stance).toBe('contradicts');
    expect(stanceFromScore('statement', 1).stance).toBe('unrelated');
    expect(stanceFromScore('statement', 2).stance).toBe('mentions');
    expect(stanceFromScore('statement', 3).stance).toBe('qualifies');
    expect(stanceFromScore('statement', 4).stance).toBe('supports');
  });

  it('reads a yes/no rubric as denial, silence or affirmation', () => {
    expect(stanceFromScore('yes_no_question', 0).stance).toBe('denies');
    expect(stanceFromScore('yes_no_question', 1).stance).toBe('unrelated');
    expect(stanceFromScore('yes_no_question', 3).stance).toBe('affirms');
  });

  it('reads an open-question rubric as unrelated, partial or answering', () => {
    expect(stanceFromScore('open_question', 0).stance).toBe('unrelated');
    expect(stanceFromScore('open_question', 1.5).stance).toBe('partial');
    expect(stanceFromScore('open_question', 3).stance).toBe('answers');
  });

  it('keeps strength inside 0..1 for every kind and position', () => {
    for (const kind of ['statement', 'yes_no_question', 'open_question'] as const) {
      for (let value = 0; value <= 4; value += 0.25) {
        const { strength } = stanceFromScore(kind, value);
        expect(strength).toBeGreaterThanOrEqual(0);
        expect(strength).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('overallOf', () => {
  it('reports support, contradiction and the mixed case', () => {
    expect(overallOf('statement', [tradition('addressed', [['supports', 0.8]])])).toBe('supported');
    expect(overallOf('statement', [tradition('addressed', [['contradicts', 0.9]])])).toBe('contradicted');
    expect(
      overallOf('statement', [tradition('addressed', [['supports', 0.8], ['contradicts', 0.7]])])
    ).toBe('mixed');
  });

  it('answers questions as addressed rather than supported', () => {
    expect(overallOf('open_question', [tradition('addressed', [['answers', 0.9]])])).toBe('addressed');
  });

  it('reserves unaddressed for a real corpus-level verdict', () => {
    expect(overallOf('statement', [tradition('unaddressed')])).toBe('unaddressed');
    // An undecided verdict with no stance is not evidence of silence.
    expect(overallOf('statement', [tradition('unknown')])).toBe('unknown');
  });
});

describe('localInputKind', () => {
  it('separates statements from yes/no and open questions', () => {
    expect(localInputKind('The soul is eternal')).toBe('statement');
    expect(localInputKind('Is fasting required?')).toBe('yes_no_question');
    expect(localInputKind('What happens after death?')).toBe('open_question');
  });
});
