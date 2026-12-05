import { describe, it, expect } from 'vitest';
import type { CrossExaminationResponse, Passage } from '@ilm/shared';
import type { ComparisonResult } from '@/lib/api';
import {
  pickTopCrossExamineKeys,
  crossExamineToMarkdown,
  comparisonToMarkdown,
  passagesToBibtex,
  weighToMarkdown,
} from './share-export';

function mockPassage(overrides: Partial<Passage> & { passageKey: string; textId: Passage['textId'] }): Passage {
  return {
    id: `id-${overrides.passageKey}`,
    book: 'Genesis',
    chapter: 1,
    verse: 1,
    originalText: '',
    translation: 'In the beginning God created the heaven and the earth.',
    alternativeTranslations: [],
    embeddings: [],
    metadata: { language: 'english', writingSystem: 'latin', canonicalOrder: 1, verseOrder: 1 },
    themes: [],
    crossReferences: [],
    ...overrides,
  };
}

describe('share-export', () => {
  const sampleCrossExamine: CrossExaminationResponse = {
    query: 'creation of light',
    source: 'jev',
    resultsByCorpus: {
      talmud: {
        verdict: 'unaddressed',
        passages: [
          {
            passage: mockPassage({ passageKey: 'talmud:Berakhot:1:1', textId: 'talmud', book: 'Berakhot' }),
            score: 0.2,
            matchedFields: [],
            highlights: {},
          },
        ],
      },
      torah: {
        verdict: 'addressed',
        passages: [
          {
            passage: mockPassage({
              passageKey: 'torah:Genesis:1:3',
              textId: 'torah',
              book: 'Genesis',
              chapter: 1,
              verse: 3,
              translation: 'And God said, Let there be light: and there was light.',
            }),
            score: 0.94,
            matchedFields: [],
            highlights: {},
          },
        ],
      },
      quran: {
        verdict: 'addressed',
        passages: [
          {
            passage: mockPassage({
              passageKey: 'quran:24:1:35',
              textId: 'quran',
              book: 'An-Nur',
              chapter: 24,
              verse: 35,
              translation: 'Allah is the Light of the heavens and the earth.',
            }),
            score: 0.91,
            matchedFields: [],
            highlights: {},
          },
        ],
      },
      nt: {
        verdict: 'partial',
        passages: [
          {
            passage: mockPassage({
              passageKey: 'nt:John:1:4',
              textId: 'nt',
              book: 'John',
              chapter: 1,
              verse: 4,
              translation: 'In him was life; and the life was the light of men.',
            }),
            score: 0.72,
            matchedFields: [],
            highlights: {},
          },
        ],
      },
    },
  };

  it('prioritises addressed corpora before partial and unaddressed', () => {
    const keys = pickTopCrossExamineKeys(sampleCrossExamine, 8);
    expect(keys).toEqual([
      'torah:Genesis:1:3',
      'quran:24:1:35',
      'nt:John:1:4',
      'talmud:Berakhot:1:1',
    ]);
  });

  it('exports Cross-Examine to primary-source Markdown with provenance', () => {
    const md = crossExamineToMarkdown(sampleCrossExamine, 'https://ilm.pabandi.com/en/ask?q=creation');
    expect(md).toContain('# Cross-Examine: "creation of light"');
    expect(md).toContain('**Source:** `jev`');
    expect(md).toContain('torah:Genesis:1:3');
    expect(md).toContain('Allah is the Light of the heavens and the earth.');
  });

  it('exports Comparison to Markdown with citations and alignments', () => {
    const p1 = mockPassage({ passageKey: 'torah:Genesis:1:3', textId: 'torah', book: 'Genesis', chapter: 1, verse: 3 });
    const p2 = mockPassage({ passageKey: 'nt:John:1:4', textId: 'nt', book: 'John', chapter: 1, verse: 4 });
    const comparison: ComparisonResult = {
      passages: [p1, p2],
      alignments: [
        {
          passageAId: p1.id,
          passageBId: p2.id,
          type: 'thematic_parallel',
          strength: 0.85,
          matchedSegments: [],
          notes: '',
          source: 'jev',
        },
      ],
      sharedThemes: [{ theme: 'light', passages: { torah: [p1.id], nt: [p2.id] }, avgScore: 0.85 }],
      crossReferences: [],
      shareUrl: 'https://ilm.pabandi.com/en/compare?keys=a,b',
      metadata: {
        textCount: 2,
        totalVerses: 2,
        totalPairs: 1,
        jevConfigured: true,
        cachedPairs: 0,
        generatedAt: '2026-12-02T00:00:00.000Z',
      },
    };
    const md = comparisonToMarkdown(comparison, 'https://ilm.pabandi.com/en/compare?keys=a,b');
    expect(md).toContain('Genesis 1:3 · John 1:4');
    expect(md).toContain('thematic parallel');
    expect(md).toContain('85%');
  });

  it('exports passages to valid BibTeX entries', () => {
    const p1 = mockPassage({
      passageKey: 'quran:2:1:255',
      textId: 'quran',
      book: 'Al-Baqarah',
      chapter: 2,
      verse: 255,
      translation: 'Allah — there is no deity except Him, the Ever-Living.',
    });
    const bib = passagesToBibtex([p1]);
    expect(bib).toContain('@misc{ilm_quran_2_1_255,');
    expect(bib).toContain('title = {Quran: Al-Baqarah 2:255}');
    expect(bib).toContain('https://ilm.pabandi.com/en/passage/quran/2/1/255');
  });

  it('exports a weighing with stance, strength and verbatim text', () => {
    const md = weighToMarkdown(
      {
        input: 'Forgiving others is required',
        inputKind: 'statement',
        overall: 'supported',
        source: 'jev',
        tookMs: 12,
        traditions: [
          {
            textId: 'nt',
            verdict: 'addressed',
            addressed: 0.96,
            counts: { supports: 1 },
            evidence: [
              {
                passageKey: 'nt:Ephesians:4:32',
                textId: 'nt',
                reference: 'Ephesians 4:32',
                translation: 'And be ye kind one to another, forgiving one another.',
                originalText: '',
                stance: 'supports',
                strength: 0.84,
                source: 'jev',
              },
            ],
          },
        ],
      },
      'https://ilm.pabandi.com/en/weigh?input=x'
    );

    expect(md).toContain('# Weigh: "Forgiving others is required"');
    expect(md).toContain('| Ephesians 4:32 (`nt:Ephesians:4:32`) | supports | 84% |');
    expect(md).toContain('> And be ye kind one to another, forgiving one another.');
    expect(md).toContain('**Link:** https://ilm.pabandi.com/en/weigh?input=x');
  });
});
