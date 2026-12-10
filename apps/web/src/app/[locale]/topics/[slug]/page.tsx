import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fetchTopicsForMeta } from '@/lib/server-api';
import { buildCollectionJsonLd, getSiteOrigin, serializeJsonLd } from '@/lib/json-ld';
import { routing } from '@/i18n/routing';
import TopicClient from './TopicClient';

function formatSlug(slug: string): string {
  return slug
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const decoded = decodeURIComponent(slug);
  const path = `/topics/${encodeURIComponent(decoded)}`;

  let label = formatSlug(decoded);
  let blurb = `Explore primary-source scripture passages on ${label.toLowerCase()} across sacred traditions.`;
  try {
    const t = await getTranslations({ locale, namespace: 'topics' });
    if (t.has(`items.${decoded}.label`)) label = t(`items.${decoded}.label`);
    if (t.has(`items.${decoded}.blurb`)) blurb = t(`items.${decoded}.blurb`);
  } catch {
    // Fallback to formatted slug if locale/message lookup fails.
  }

  return {
    title: label,
    description: blurb,
    alternates: {
      canonical: `/${locale}${path}`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}${path}`])),
    },
    openGraph: {
      title: `${label} · Ilm`,
      description: blurb,
    },
  };
}

export default async function TopicPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const decoded = decodeURIComponent(slug);
  const topics = await fetchTopicsForMeta();
  const initialTopic = topics?.find((item) => item.slug === decoded) ?? null;

  let label = formatSlug(decoded);
  let blurb = `Explore primary-source scripture passages on ${label.toLowerCase()} across sacred traditions.`;
  try {
    const t = await getTranslations({ locale, namespace: 'topics' });
    if (t.has(`items.${decoded}.label`)) label = t(`items.${decoded}.label`);
    if (t.has(`items.${decoded}.blurb`)) blurb = t(`items.${decoded}.blurb`);
  } catch {
    // Fallback to formatted slug.
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            buildCollectionJsonLd(
              getSiteOrigin(),
              locale,
              label,
              blurb,
              `/topics/${encodeURIComponent(decoded)}`,
              'Topics',
              '/topics'
            )
          ),
        }}
      />
      <TopicClient initialTopic={initialTopic} />
    </>
  );
}
