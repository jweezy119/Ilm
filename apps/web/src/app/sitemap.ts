import type { MetadataRoute } from 'next';

/**
 * Public, indexable pages only. The offline notice is robots-noindex and
 * arbitrary query results are user-driven, so neither belongs here. Locales are
 * listed explicitly because localePrefix is 'always' — Google should find /he
 * and /ar directly rather than through a redirect from /.
 */
const ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || 'https://ilm.pabandi.com').replace(/\/+$/, '');

const TOPIC_SLUGS = [
  { slug: 'marriage', theme: 'marriage' },
  { slug: 'children', theme: 'parenthood' },
  { slug: 'family', theme: 'family' },
  { slug: 'neighbour', theme: 'neighbor' },
  { slug: 'the_vulnerable', theme: 'poor' },
  { slug: 'giving', theme: 'charity' },
  { slug: 'truth', theme: 'honesty' },
  { slug: 'anger', theme: 'patience' },
  { slug: 'prayer', theme: 'prayer' },
  { slug: 'creation', theme: 'creation' },
  { slug: 'law', theme: 'commandment' },
  { slug: 'death', theme: 'afterlife' },
] as const;

const FIGURE_SLUGS = [
  'abraham',
  'moses',
  'jesus',
  'mary',
  'noah',
  'adam',
  'david',
  'joseph',
  'solomon',
  'gabriel',
  'enoch',
] as const;

const PAGES = [
  { path: '', priority: 1, changeFrequency: 'weekly' as const },
  { path: '/read', priority: 0.9, changeFrequency: 'weekly' as const },
  { path: '/ask', priority: 0.9, changeFrequency: 'weekly' as const },
  { path: '/weigh', priority: 0.9, changeFrequency: 'weekly' as const },
  { path: '/topics', priority: 0.8, changeFrequency: 'weekly' as const },
  { path: '/figures', priority: 0.8, changeFrequency: 'weekly' as const },
  { path: '/journeys', priority: 0.7, changeFrequency: 'monthly' as const },
  { path: '/library', priority: 0.7, changeFrequency: 'monthly' as const },
  { path: '/compare', priority: 0.7, changeFrequency: 'monthly' as const },
  { path: '/pricing', priority: 0.8, changeFrequency: 'monthly' as const },
  { path: '/developers', priority: 0.8, changeFrequency: 'monthly' as const },
  ...TOPIC_SLUGS.map(({ slug }) => ({
    path: `/topics/${slug}`,
    priority: 0.75,
    changeFrequency: 'weekly' as const,
  })),
  ...TOPIC_SLUGS.map(({ theme }) => ({
    path: `/compare-theme/${theme}`,
    priority: 0.7,
    changeFrequency: 'weekly' as const,
  })),
  ...FIGURE_SLUGS.map((slug) => ({
    path: `/figure/${slug}`,
    priority: 0.75,
    changeFrequency: 'monthly' as const,
  })),
  { path: '/privacy', priority: 0.3, changeFrequency: 'yearly' as const },
  { path: '/terms', priority: 0.3, changeFrequency: 'yearly' as const },
  { path: '/contact', priority: 0.3, changeFrequency: 'yearly' as const },
  { path: '/support', priority: 0.3, changeFrequency: 'yearly' as const },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return ['en', 'ar', 'he'].flatMap((locale) =>
    PAGES.map(({ path, priority, changeFrequency }) => ({
      url: `${ORIGIN}/${locale}${path}`,
      lastModified,
      changeFrequency,
      priority,
    }))
  );
}
