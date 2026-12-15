import type { Figure, Passage } from '@ilm/shared';
import { getTextLabel } from '@/lib/utils';
import { getSiteOrigin } from './site';

// Kept as a re-export so existing callers of the JSON-LD module do not have to
// move, while the origin itself has one definition.
export { getSiteOrigin };

/**
 * Serialize JSON-LD safely for embedding inside `<script type="application/ld+json">`.
 * Escapes `<` so embedded text from scripture or user params can never close the tag.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildWebsiteJsonLd(origin: string, locale: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Ilm',
    alternateName: 'علم',
    url: `${origin}/${locale}`,
    inLanguage: locale,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/${locale}/ask?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** ISO 8601 year: four digits, leading minus for BCE. There is no year zero. */
function isoYear(year: number): string {
  return year < 0 ? `-${String(Math.abs(year)).padStart(4, '0')}` : String(year).padStart(4, '0');
}

/**
 * Composition dates as ISO 8601 intervals, for search engines.
 *
 * Composition only, not manuscript witnesses: temporalCoverage describes when
 * the work was made. Every claim is kept, because for a layered text the
 * disagreement between the traditional and critical datings is the honest
 * answer, not something to average away.
 */
function temporalCoverage(passage: Passage): string | string[] | undefined {
  const claims = (passage.historical?.claims ?? []).filter((claim) => claim.kind === 'composition');
  if (claims.length === 0) return undefined;
  const intervals = [...new Set(claims.map((claim) => `${isoYear(claim.startYear)}/${isoYear(claim.endYear)}`))];
  return intervals.length === 1 ? intervals[0] : intervals;
}

export function buildPassageJsonLd(origin: string, locale: string, passage: Passage) {
  const corpus = getTextLabel(passage.textId);
  const reference = `${passage.book} ${passage.chapter}:${passage.verse}`;
  const path = `/${locale}/passage/${passage.passageKey.split(':').map(encodeURIComponent).join('/')}`;
  const url = `${origin}${path}`;
  const coverage = temporalCoverage(passage);

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      name: `${reference} (${corpus})`,
      identifier: passage.passageKey,
      url,
      inLanguage: [locale, passage.metadata.language].filter(Boolean),
      text: passage.translation,
      ...(coverage ? { temporalCoverage: coverage } : {}),
      isPartOf: {
        '@type': 'Book',
        name: corpus,
      },
      publisher: {
        '@type': 'Organization',
        name: 'Ilm',
        url: origin,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Ilm', item: `${origin}/${locale}` },
        { '@type': 'ListItem', position: 2, name: corpus, item: `${origin}/${locale}/read` },
        { '@type': 'ListItem', position: 3, name: reference, item: url },
      ],
    },
  ] as const;
}

export function buildFigureJsonLd(origin: string, locale: string, figure: Figure) {
  const url = `${origin}/${locale}/figure/${encodeURIComponent(figure.slug)}`;
  const alternateNames = [...new Set(figure.corpora.flatMap((c) => c.forms).filter(Boolean))];

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: figure.name,
      ...(alternateNames.length > 0 ? { alternateName: alternateNames } : {}),
      url,
      description: `${figure.name} across ${figure.corpora.length} sacred traditions on Ilm.`,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Ilm', item: `${origin}/${locale}` },
        { '@type': 'ListItem', position: 2, name: 'Figures', item: `${origin}/${locale}/figures` },
        { '@type': 'ListItem', position: 3, name: figure.name, item: url },
      ],
    },
  ] as const;
}

export function buildCollectionJsonLd(
  origin: string,
  locale: string,
  title: string,
  description: string,
  path: string,
  sectionName: string,
  sectionPath: string
) {
  const url = `${origin}/${locale}${path}`;
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url,
      inLanguage: locale,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Ilm', item: `${origin}/${locale}` },
        { '@type': 'ListItem', position: 2, name: sectionName, item: `${origin}/${locale}${sectionPath}` },
        { '@type': 'ListItem', position: 3, name: title, item: url },
      ],
    },
  ] as const;
}
