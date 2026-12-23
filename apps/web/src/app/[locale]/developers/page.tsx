import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CORPUS_MANIFEST } from '@ilm/shared';
import { DevelopersClient } from './DevelopersClient';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'developers' });
  return {
    title: t('metaTitle'),
    description: t('metaDescription', { passages, texts, traditions }),
  };
}

export default function DevelopersPage() {
  return <DevelopersClient />;
}
