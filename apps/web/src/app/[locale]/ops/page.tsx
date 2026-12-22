import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OpsClient } from './OpsClient';

export const metadata: Metadata = {
  title: 'Operations',
  description: 'Plain-language operations status for Ilm.',
  robots: { index: false, follow: false },
  alternates: { canonical: '/ops' },
};

export default async function OpsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== 'en') notFound();
  return <OpsClient />;
}