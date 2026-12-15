import { describe, expect, it } from 'vitest';
import type { Figure, Passage } from '@ilm/shared';
import {
  buildCollectionJsonLd,
  buildFigureJsonLd,
  buildPassageJsonLd,
  buildWebsiteJsonLd,
  serializeJsonLd,
} from './json-ld';

const ORIGIN = 'https://ilm.pabandi.com';

describe('JSON-LD builders', () => {
  it('builds WebSite + SearchAction pointing to localized /ask', () => {
    const ld = buildWebsiteJsonLd(ORIGIN, 'ar');
    expect(ld['@type']).toBe('WebSite');
    expect(ld.url).toBe('https://ilm.pabandi.com/ar');
    expect(ld.potentialAction.target.urlTemplate).toBe(
      'https://ilm.pabandi.com/ar/ask?q={search_term_string}'
    );
  });

  it('builds CreativeWork + BreadcrumbList for a passage', () => {
    const passage = {
      id: 'p1',
      passageKey: 'quran:2:1:255',
      textId: 'quran',
      book: 'Al-Baqarah',
      chapter: 2,
      verse: 255,
      originalText: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ',
      translation: 'Allah - there is no deity except Him.',
      metadata: { language: 'arabic', writingSystem: 'arabic', canonicalOrder: 1 },
      historical: {
        textId: 'quran',
        claims: [
          { kind: 'composition', startYear: 610, endYear: 632, basis: 'traditional', label: 'x', source: 'y' },
          { kind: 'manuscript', startYear: 650, endYear: 800, basis: 'extant_witness', label: 'm', source: 'z' },
        ],
      },
      themes: [],
      crossReferences: [],
    } as unknown as Passage;

    const [work, crumbs] = buildPassageJsonLd(ORIGIN, 'en', passage);
    expect(work['@type']).toBe('CreativeWork');
    expect(work.identifier).toBe('quran:2:1:255');
    expect(work.url).toBe('https://ilm.pabandi.com/en/passage/quran/2/1/255');
    // Composition only, as an ISO 8601 interval; the manuscript claim is not
    // the date of the work.
    expect(work.temporalCoverage).toBe('0610/0632');
    expect(crumbs['@type']).toBe('BreadcrumbList');
    expect(crumbs.itemListElement).toHaveLength(3);
  });

  it('formats BCE ranges for temporalCoverage and keeps competing datings', () => {
    const passage = {
      passageKey: 'torah:Genesis:1:1',
      textId: 'torah',
      book: 'Genesis',
      chapter: 1,
      verse: 1,
      translation: 'In the beginning',
      metadata: { language: 'hebrew', writingSystem: 'hebrew', canonicalOrder: 1 },
      historical: {
        textId: 'torah',
        claims: [
          { kind: 'composition', startYear: -1000, endYear: -400, basis: 'disputed', label: 'critical', source: 'a' },
          { kind: 'composition', startYear: -1400, endYear: -1200, basis: 'traditional', label: 'traditional', source: 'b' },
        ],
      },
      themes: [],
      crossReferences: [],
    } as unknown as Passage;

    const [work] = buildPassageJsonLd(ORIGIN, 'en', passage);
    expect(work.temporalCoverage).toEqual(['-1000/-0400', '-1400/-1200']);
  });

  it('builds Person + BreadcrumbList with deduplicated alternateName forms for a figure', () => {
    const figure = {
      slug: 'abraham',
      name: 'Abraham',
      corpora: [
        { textId: 'quran', name: 'Quran', mentions: 25, unit: 'surahs', forms: ['إبراهيم'], sample: [] },
        { textId: 'torah', name: 'Torah', mentions: 175, unit: 'verses', forms: ['אַבְרָהָם', 'إبراهيم'], sample: [] },
      ],
    } as unknown as Figure;

    const [person, crumbs] = buildFigureJsonLd(ORIGIN, 'en', figure);
    expect(person['@type']).toBe('Person');
    expect(person.alternateName).toEqual(['إبراهيم', 'אַבְרָהָם']);
    expect(crumbs.itemListElement[2]?.item).toBe('https://ilm.pabandi.com/en/figure/abraham');
  });

  it('builds CollectionPage + BreadcrumbList and escapes closing script tags', () => {
    const [page] = buildCollectionJsonLd(
      ORIGIN,
      'en',
      'Mercy',
      'Compare </script><script>alert(1)</script>',
      '/compare-theme/mercy',
      'Topics',
      '/topics'
    );
    const raw = serializeJsonLd(page);
    expect(raw).not.toContain('</script>');
    expect(raw).toContain('\\u003c/script>');
  });
});
