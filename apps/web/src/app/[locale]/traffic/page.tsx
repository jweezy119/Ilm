import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TrafficClient } from './TrafficClient';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'traffic' });
  return { title: t('metaTitle'), description: t('metaDescription') };
}

export default function TrafficPage() {
  return <TrafficClient />;
}
