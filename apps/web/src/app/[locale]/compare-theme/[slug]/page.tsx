import type { Metadata } from 'next';
import { fetchThemeComparisonForMeta } from '@/lib/server-api';
import { buildCollectionJsonLd, getSiteOrigin, serializeJsonLd } from '@/lib/json-ld';
import { routing } from '@/i18n/routing';
import CompareThemeClient from './CompareThemeClient';

function formatTheme(slug: string): string {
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
  const comparison = await fetchThemeComparisonForMeta(decoded, 0.2);
  const path = `/compare-theme/${encodeURIComponent(decoded)}`;
  const label = comparison?.label ?? formatTheme(decoded);
  const title = `Compare "${label}" across sacred traditions`;
  const description = comparison
    ? `Side-by-side primary-source passages on ${label} across ${comparison.columns.length} traditions, with calibrated scores and zero generated commentary.`
    : `Compare primary-source passages on ${label} side by side across sacred traditions with zero generated commentary.`;

  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}${path}`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}${path}`])),
    },
    openGraph: {
      title: `${title} · Ilm`,
      description,
    },
  };
}

export default async function CompareThemePage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const decoded = decodeURIComponent(slug);
  const comparison = await fetchThemeComparisonForMeta(decoded, 0.2);
  const label = comparison?.label ?? formatTheme(decoded);
  const description = `Side-by-side primary-source passages on ${label} across sacred traditions.`;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            buildCollectionJsonLd(
              getSiteOrigin(),
              locale,
              `Compare "${label}" across sacred traditions`,
              description,
              `/compare-theme/${encodeURIComponent(decoded)}`,
              'Topics',
              '/topics'
            )
          ),
        }}
      />
      <CompareThemeClient initialData={comparison} />
    </>
  );
}
