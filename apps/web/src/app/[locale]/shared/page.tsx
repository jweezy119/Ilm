import type { Metadata } from 'next';
import { decodeJourneyShare } from '@/lib/journey-export';
import { SharedClient } from './SharedClient';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ data?: string; import?: string; kind?: string }>;
}): Promise<Metadata> {
  const { data, import: legacy, kind } = await searchParams;
  const payload = decodeJourneyShare(data ?? legacy);

  if (!payload) {
    return { title: 'Shared Study Set', description: 'A read-only set of sacred-text passages shared through Ilm.' };
  }

  const description =
    payload.description ??
    `A shared ${kind === 'collection' ? 'collection' : 'journey'} of ${payload.keys.length} passages. Read-only, no account required.`;

  return {
    title: `${payload.name} · Shared`,
    description,
    openGraph: { title: `${payload.name} · Ilm`, description },
    twitter: { card: 'summary', title: `${payload.name} · Ilm`, description },
  };
}

export default function SharedPage() {
  return <SharedClient />;
}
