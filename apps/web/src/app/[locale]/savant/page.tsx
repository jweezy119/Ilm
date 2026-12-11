import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { buildCollectionJsonLd, getSiteOrigin, serializeJsonLd } from '@/lib/json-ld';
import SavantClient from './SavantClient';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'savant' });
  const title = t('title');
  const description = t('description');

  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/savant`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}/savant`])),
    },
    openGraph: {
      title: `${title} · #BuiltWithSavant · Ilm`,
      description,
    },
  };
}

export default async function SavantPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'savant' });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            buildCollectionJsonLd(
              getSiteOrigin(),
              locale,
              t('title'),
              t('description'),
              '/savant',
              'Ilm',
              ''
            )
          ),
        }}
      />
      <SavantClient />
    </>
  );
}
