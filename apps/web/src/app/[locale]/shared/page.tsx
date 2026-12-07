import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { decodeJourneyShare } from '@/lib/journey-export';
import { SharedClient } from './SharedClient';

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ data?: string; import?: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const { data, import: legacy } = await searchParams;
  const t = await getTranslations({ locale, namespace: 'sharedStudy' });
  const payload = decodeJourneyShare(data ?? legacy);

  if (!payload) {
    return { title: t('metaTitle'), description: t('metaDescription') };
  }

  const description = payload.description ?? t('defaultDescription', { count: payload.keys.length });

  return {
    title: payload.name,
    description,
    openGraph: { title: payload.name, description },
    twitter: { card: 'summary', title: payload.name, description },
  };
}

export default function SharedPage() {
  return <SharedClient />;
}
