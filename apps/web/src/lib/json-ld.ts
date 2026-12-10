import type { Figure, Passage } from '@ilm/shared';
import { getTextLabel } from '@/lib/utils';

export function getSiteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://ilm.pabandi.com').replace(/\/+$/, '');
}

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

export function buildPassageJsonLd(origin: string, locale: string, passage: Passage) {
  const corpus = getTextLabel(passage.textId);
  const reference = `${passage.book} ${passage.chapter}:${passage.verse}`;
  const path = `/${locale}/passage/${passage.passageKey.split(':').map(encodeURIComponent).join('/')}`;
  const url = `${origin}${path}`;

  return [
    {
      '@context': 'https://schema.org',
      '@type': 'CreativeWork',
      name: `${reference} (${corpus})`,
      identifier: passage.passageKey,
      url,
      inLanguage: [locale, passage.metadata.language].filter(Boolean),
      text: passage.translation,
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
