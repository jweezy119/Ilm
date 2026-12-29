import { describe, it, expect } from 'vitest';
import type { CrossExaminationResponse, Passage } from '@ilm/shared';
import type { ComparisonResult } from '@/lib/api';
import {
  pickTopCrossExamineKeys,
  crossExamineToMarkdown,
  briefToMarkdown,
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
    const md = crossExamineToMarkdown(sampleCrossExamine, 'https://yadailm.org/en/ask?q=creation');
    expect(md).toContain('# Cross-Examine: "creation of light"');
    expect(md).toContain('**Source:** `jev`');
    expect(md).toContain('torah:Genesis:1:3');
    expect(md).toContain('Allah is the Light of the heavens and the earth.');
  });

  it('exports a brief with every corpus and explicit not-assessed gaps', () => {
    const md = briefToMarkdown(
      sampleCrossExamine,
      'https://yadailm.org/en/brief?q=creation',
    );
    expect(md).toContain('# Research brief: "creation of light"');
    expect(md).toContain('| Torah (Pentateuch) | addressed | judge_decisive | jev | 1 | Genesis 1:3 | 94% |');
    expect(md).toContain('| Talmud (Babylonian) | unknown | judge_non_decisive | jev | 1 | Berakhot 1:1 | 20% |');
    expect(md).toContain('## Silent or not assessed');
    expect(md).toContain('not_assessed (policy_skipped)');
    expect(md).toContain('not a model-judged silence unless the reason is no_passages_returned.');
    expect((md.match(/^\| /gm) ?? []).length).toBeGreaterThanOrEqual(11);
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
      shareUrl: 'https://yadailm.org/en/compare?keys=a,b',
      metadata: {
        textCount: 2,
        totalVerses: 2,
        totalPairs: 1,
        jevConfigured: true,
        cachedPairs: 0,
        generatedAt: '2026-12-02T00:00:00.000Z',
      },
    };
    const md = comparisonToMarkdown(comparison, 'https://yadailm.org/en/compare?keys=a,b');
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
    // The origin is passed explicitly so the test pins the formatting rather
    // than whatever NEXT_PUBLIC_SITE_URL happens to be in the environment.
    const bib = passagesToBibtex([p1], 'https://example.test');
    expect(bib).toContain('@misc{ilm_quran_2_1_255,');
    expect(bib).toContain('title = {Quran: Al-Baqarah 2:255}');
    expect(bib).toContain('https://example.test/en/passage/quran/2/1/255');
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
      'https://yadailm.org/en/weigh?input=x'
    );

    expect(md).toContain('# Weigh: "Forgiving others is required"');
    expect(md).toContain('| Ephesians 4:32 (`nt:Ephesians:4:32`) | supports | 84% |');
    expect(md).toContain('> And be ye kind one to another, forgiving one another.');
    expect(md).toContain('**Link:** https://yadailm.org/en/weigh?input=x');
  });

  it('quotes scripture verbatim in every Markdown exporter', () => {
    const sources: string[] = [];
    const collect = (passage: Passage) => sources.push(passage.translation, passage.originalText ?? '');

    for (const corpus of Object.values(sampleCrossExamine.resultsByCorpus)) {
      for (const hit of corpus?.passages ?? []) collect(hit.passage);
    }

    const p1 = mockPassage({
      passageKey: 'torah:Genesis:1:1',
      textId: 'torah',
      originalText: 'בְּרֵאשִׁית בָּרָא אֱלֹהִים',
      translation: 'In the beginning God created the heaven and the earth.',
    });
    const p2 = mockPassage({
      passageKey: 'nt:John:1:1',
      textId: 'nt',
      book: 'John',
      translation: 'In the beginning was the Word, and the Word was with God.',
    });
    collect(p1);
    collect(p2);

    const weigh = weighToMarkdown({
      input: 'The Word was with God',
      inputKind: 'statement',
      overall: 'supported',
      source: 'jev',
      tookMs: 1,
      traditions: [
        {
          textId: 'nt',
          verdict: 'addressed',
          addressed: 0.9,
          counts: { supports: 1 },
          evidence: [
            {
              passageKey: p2.passageKey,
              textId: 'nt',
              reference: 'John 1:1',
              translation: p2.translation,
              originalText: '',
              stance: 'supports',
              strength: 0.8,
              source: 'jev',
            },
          ],
        },
      ],
    });

    const comparison: ComparisonResult = {
      passages: [p1, p2],
      alignments: [],
      sharedThemes: [],
      crossReferences: [],
      shareUrl: '',
      metadata: {
        textCount: 2,
        totalVerses: 2,
        totalPairs: 1,
        jevConfigured: false,
        cachedPairs: 0,
        generatedAt: '2026-12-05T00:00:00.000Z',
      },
    };

    const quoted = (md: string) =>
      md
        .split('\n')
        .filter((line) => line.startsWith('> '))
        .map((line) => line.slice(2).trim())
        .filter(Boolean);

    const documents = [
      crossExamineToMarkdown(sampleCrossExamine),
      comparisonToMarkdown(comparison),
      weigh,
    ];

    for (const md of documents) {
      for (const quote of quoted(md)) {
        expect(
          sources.some((source) => source.includes(quote)),
          `not verbatim scripture: ${quote}`
        ).toBe(true);
      }
    }
  });

  it('keeps BibTeX notes a faithful prefix of the stored text', () => {
    const passage = mockPassage({
      passageKey: 'quran:2:1:255',
      textId: 'quran',
      translation: 'Allah — there is no deity except Him, the Ever-Living, the Sustainer of existence.',
    });

    const bib = passagesToBibtex([passage]);
    const note = /note = \{(.*)\},/.exec(bib)?.[1] ?? '';
    const normalized = passage.translation.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();

    expect(note.length).toBeGreaterThan(0);
    // Shorter notes are truncated, never paraphrased: the stored text must start
    // with exactly what the citation claims to quote.
    expect(normalized.startsWith(note)).toBe(true);
  });
});
