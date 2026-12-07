import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { WeighClient } from './WeighClient';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ input?: string; texts?: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const { input, texts } = await searchParams;
  const t = await getTranslations({ locale, namespace: 'weigh' });
  const value = (input ?? '').trim();

  if (!value) {
    return { title: t('metaTitle'), description: t('metaDescription') };
  }

  const ogUrl = `/og/weigh?input=${encodeURIComponent(value)}${texts ? `&texts=${encodeURIComponent(texts)}` : ''}`;
  const title = t('metaShareTitle', { input: value });
  const description = t('metaShareDescription', { input: value });

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: value }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [ogUrl] },
  };
}

export default function WeighPage() {
  return <WeighClient />;
}
