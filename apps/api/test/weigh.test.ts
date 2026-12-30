import { describe, expect, it } from 'vitest';
import type { CorpusVerdict, WeighPassageStance, WeighTradition } from '@ilm/shared';
import { buildScoringBreakdown, localInputKind, overallOf, selectWeighCandidates, stanceFromChoice, weighResponseContract } from '../src/services/weigh';
import { judgeMethodForSource } from '@ilm/shared';
import type { Passage } from '@ilm/shared';

const passage = (translation: string, textId: 'quran' | 'nt' = 'quran'): Passage =>
  ({ translation, originalText: '', textId, book: 'Test', chapter: 1, verse: 1, themes: [], embeddings: [] }) as unknown as Passage;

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

describe('stanceFromChoice', () => {
  it('keeps the chosen label and its probability as strength', () => {
    expect(stanceFromChoice({ choice: 'supports', probabilities: { supports: 0.8, unrelated: 0.2 } })).toEqual({
      stance: 'supports',
      strength: 0.8,
    });
    expect(stanceFromChoice({ choice: 'contradicts', probabilities: { contradicts: 0.55 } }).stance).toBe('contradicts');
  });

  it('falls back to confidence, then to zero', () => {
    expect(stanceFromChoice({ choice: 'answers', confidence: 0.4 }).strength).toBe(0.4);
    expect(stanceFromChoice({}).strength).toBe(0);
  });

  it('treats an unknown label as unrelated rather than guessing', () => {
    // The label is not trusted, so neither is its probability.
    expect(stanceFromChoice({ choice: 'maybe', probabilities: { maybe: 0.9 } })).toEqual({
      stance: 'unrelated',
      strength: 0,
    });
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

describe('provenance contract', () => {
  it('derives top-level method and provenance from the source, for jev/laya/derived', () => {
    for (const source of ['jev', 'laya', 'derived'] as const) {
      const scoring = buildScoringBreakdown('open_question', [tradition('addressed', [['answers', 0.9]])], source);
      const contract = weighResponseContract(source, scoring);
      expect(contract.method).toBe(scoring.method);
      expect(contract.provenance).toBe(source);
      expect(contract.method).toBe(judgeMethodForSource(source));
    }
  });

  it('does not let a stale scoring method override a derived top-level source', () => {
    const stale = {
      ...buildScoringBreakdown('open_question', [tradition('unaddressed')], 'jev'),
      method: 'jev_choice_noul' as const,
    };
    expect(weighResponseContract('derived', stale)).toEqual({
      method: 'derived_lexical_overlap',
      provenance: 'derived',
    });
  });

  it('keeps silent unaddressed entries on the derived method', () => {
    const silent = tradition('unaddressed', [['mentions', 0.1]]);
    silent.evidence[0].source = 'derived';
    const scoring = buildScoringBreakdown('open_question', [silent], 'derived');
    expect(scoring.method).toBe('derived_lexical_overlap');
    expect(weighResponseContract('derived', scoring)).toEqual({
      method: 'derived_lexical_overlap',
      provenance: 'derived',
    });
    expect(silent.evidence.every((entry) => entry.source === 'derived')).toBe(true);
  });
});

describe('selectWeighCandidates', () => {
  it('drops an off-topic full-query hit before the gate', () => {
    const candidate = passage('One may not set a price with a buyer for the future delivery of produce until the market rate is publicized.');
    const selected = selectWeighCandidates(
      'What are the Ohio tax rates?',
      [],
      [{ passage: candidate, retrievalScore: 8, semantic: false }],
      'quran'
    );
    expect(selected).toEqual([]);
  });

  it('drops a stock-market claim on the full query', () => {
    const candidate = passage('A stock moves with demand, supply, and investor sentiment.');
    const selected = selectWeighCandidates(
      'What is the stock market price?',
      [],
      [{ passage: candidate, retrievalScore: 8, semantic: false }],
      'quran'
    );
    expect(selected).toEqual([]);
  });

  it('keeps a real scriptural claim', () => {
    const candidate = passage('God is merciful to those who repent.');
    const selected = selectWeighCandidates(
      'Is God merciful?',
      [],
      [{ passage: candidate, retrievalScore: 12, semantic: false }],
      'quran'
    );
    expect(selected).toEqual([candidate]);
  });

  it('uses full-query semantic expansion to keep a paraphrase', () => {
    const candidate = passage('The fast is a voluntary abstention from food for a set period.');
    const selected = selectWeighCandidates(
      'abstain from food',
      [],
      [{ passage: candidate, retrievalScore: 12, semantic: true }],
      'quran'
    );
    expect(selected).toEqual([candidate]);
  });
});

describe('weigh response contract', () => {
  it('exposes top-level method and provenance from the scoring result', () => {
    const scoring = buildScoringBreakdown('statement', [tradition('addressed', [['supports', 0.8]])], 'jev');
    expect(scoring.method).toBe('jev_choice_noul');
    expect(weighResponseContract('jev', scoring)).toEqual({
      method: 'jev_choice_noul',
      provenance: 'jev',
    });
  });
});

describe('judge method mapping', () => {
  it('maps every public source to a non-null method', () => {
    expect(judgeMethodForSource('jev')).toBe('jev_choice_noul');
    expect(judgeMethodForSource('laya')).toBe('laya_choice_noul');
    expect(judgeMethodForSource('derived')).toBe('derived_lexical_overlap');
    expect(judgeMethodForSource('local')).toBe('derived_lexical_overlap');
  });
});

describe('localInputKind', () => {
  it('separates statements from yes/no and open questions', () => {
    expect(localInputKind('The soul is eternal')).toBe('statement');
    expect(localInputKind('Is fasting required?')).toBe('yes_no_question');
    expect(localInputKind('What happens after death?')).toBe('open_question');
  });
});
