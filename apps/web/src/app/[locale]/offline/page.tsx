import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { Page, PageHeader } from '@/components/Shell';
import { OfflineClient } from './OfflineClient';

/**
 * The one page the service worker is allowed to serve without a network.
 *
 * Keeps the static shell zero-prose and honest about what is unavailable,
 * while hydrating `<OfflineClient />` to discover any locally cached passages
 * (`ilm-corpus-v1`) or opt-in OPFS compact canon (`ilm-compact-v1.bin`).
 */
export default async function OfflinePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('offline');

  return (
    <Page>
      <PageHeader title={t('title')} description={t('description')} />
      <section className="card max-w-2xl p-5">
        <h2 className="text-sm font-medium">{t('emptyTitle')}</h2>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t('emptyBody')}</p>
      </section>
      <OfflineClient />
    </Page>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations('offline');
  return { title: t('title'), robots: { index: false, follow: false } };
}
