import type { Metadata } from 'next';
import { fetchFigureForMeta } from '@/lib/server-api';
import { buildFigureJsonLd, getSiteOrigin, serializeJsonLd } from '@/lib/json-ld';
import { routing } from '@/i18n/routing';
import FigureClient from './FigureClient';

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
  const figure = await fetchFigureForMeta(decoded);
  const path = `/figure/${encodeURIComponent(decoded)}`;
  const name = figure?.name ?? formatSlug(decoded);
  const forms = figure
    ? [...new Set(figure.corpora.flatMap((c) => c.forms).filter(Boolean))].slice(0, 6).join(' · ')
    : '';
  const description = figure
    ? `${name}${forms ? ` (${forms})` : ''} across ${figure.corpora.length} sacred traditions — ${figure.totalMentions.toLocaleString()} primary-source mentions with zero generated commentary.`
    : `Compare how ${name} appears across sacred traditions with verbatim primary texts and original-script forms.`;

  return {
    title: `${name} across traditions`,
    description,
    alternates: {
      canonical: `/${locale}${path}`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}${path}`])),
    },
    openGraph: {
      title: `${name} across traditions · Ilm`,
      description,
    },
  };
}

export default async function FigurePage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const figure = await fetchFigureForMeta(decodeURIComponent(slug));

  return (
    <>
      {figure ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(buildFigureJsonLd(getSiteOrigin(), locale, figure)),
          }}
        />
      ) : null}
      <FigureClient initialData={figure} />
    </>
  );
}
