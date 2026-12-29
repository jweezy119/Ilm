import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CORPUS_MANIFEST } from '@ilm/shared';
import { AskClient } from './AskClient';

const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const { q } = await searchParams;
  const t = await getTranslations({ locale, namespace: 'ask' });
  const query = (q ?? '').trim();
  if (!query) {
    return {
      title: t('metaTitle'),
      description: t('metaDescription'),
    };
  }

  const ogUrl = `/og/ask?q=${encodeURIComponent(query)}`;
  const title = t('metaTitleWithQuery', { query });
  const description = t('metaDescriptionWithQuery', { query, texts, traditions });
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogUrl],
    },
  };
}

export default function AskPage() {
  return <AskClient />;
}
