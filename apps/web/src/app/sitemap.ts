import type { MetadataRoute } from 'next';
import { THEME_TAXONOMY } from '@ilm/shared';
import { CURATED_WORLD_JOURNEYS } from '@/lib/curated-journeys';

/**
 * Public, indexable pages only. Noindex routes (/privacy, /terms, /contact,
 * /support, /offline, /admin, /embed) are intentionally omitted so Search
 * Console never flags submitted URLs as noindex. Locales are listed explicitly
 * with hreflang alternates because localePrefix is 'always'.
 */
const ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || 'https://ilm.pabandi.com').replace(/\/+$/, '');
const LOCALES = ['en', 'ar', 'he'] as const;

const TOPIC_SLUGS = [
  'marriage',
  'children',
  'family',
  'neighbour',
  'the_vulnerable',
  'giving',
  'truth',
  'anger',
  'prayer',
  'creation',
  'law',
  'death',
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

/**
 * Flagship passages across all 9 traditions plus every verified stop from the
 * curated journeys so crawlers enter the passage graph immediately.
 */
const FLAGSHIP_PASSAGE_KEYS = [
  'quran:1:1:1',
  'quran:2:1:255',
  'quran:2:1:256',
  'quran:112:1:1',
  'torah:Genesis:1:1',
  'torah:Exodus:20:2',
  'torah:Deuteronomy:6:4',
  'ot:Psalms:23:1',
  'ot:Proverbs:3:5',
  'nt:Matthew:5:3',
  'nt:John:1:1',
  'nt:John:3:16',
  'nt:1 Corinthians:13:4',
  'enoch:1-enoch:1:1',
  'gita:bhagavad-gita:2:47',
  'dhammapada:dhammapada:1:1',
  'tao:tao-te-ching:1:1',
  ...CURATED_WORLD_JOURNEYS.flatMap((j) => j.passageKeys),
];

const UNIQUE_PASSAGE_KEYS = [...new Set(FLAGSHIP_PASSAGE_KEYS)];

function passagePath(passageKey: string): string {
  return `/passage/${passageKey.split(':').map(encodeURIComponent).join('/')}`;
}

const PAGES: Array<{ path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'] }> = [
  { path: '', priority: 1, changeFrequency: 'weekly' },
  { path: '/read', priority: 0.9, changeFrequency: 'weekly' },
  { path: '/ask', priority: 0.9, changeFrequency: 'weekly' },
  { path: '/weigh', priority: 0.9, changeFrequency: 'weekly' },
  { path: '/verify', priority: 0.9, changeFrequency: 'weekly' },
  { path: '/savant', priority: 0.9, changeFrequency: 'weekly' },
  { path: '/topics', priority: 0.8, changeFrequency: 'weekly' },
  { path: '/figures', priority: 0.8, changeFrequency: 'weekly' },
  { path: '/figures/compare', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/journeys', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/library', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/compare', priority: 0.7, changeFrequency: 'monthly' },
  { path: '/pricing', priority: 0.8, changeFrequency: 'monthly' },
  { path: '/developers', priority: 0.8, changeFrequency: 'monthly' },
  ...TOPIC_SLUGS.map((slug) => ({
    path: `/topics/${slug}`,
    priority: 0.75,
    changeFrequency: 'weekly' as const,
  })),
  ...THEME_TAXONOMY.map((theme) => ({
    path: `/compare-theme/${encodeURIComponent(theme)}`,
    priority: 0.7,
    changeFrequency: 'weekly' as const,
  })),
  ...FIGURE_SLUGS.map((slug) => ({
    path: `/figure/${slug}`,
    priority: 0.75,
    changeFrequency: 'monthly' as const,
  })),
  ...UNIQUE_PASSAGE_KEYS.map((key) => ({
    path: passagePath(key),
    priority: 0.7,
    changeFrequency: 'monthly' as const,
  })),
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return LOCALES.flatMap((locale) =>
    PAGES.map(({ path, priority, changeFrequency }) => ({
      url: `${ORIGIN}/${locale}${path}`,
      lastModified,
      changeFrequency,
      priority,
      alternates: {
        languages: Object.fromEntries(LOCALES.map((l) => [l, `${ORIGIN}/${l}${path}`])),
      },
    }))
  );
}
