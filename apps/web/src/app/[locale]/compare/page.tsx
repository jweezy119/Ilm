import type { Metadata } from 'next';
import { fetchPassagesBatchForMeta } from '@/lib/server-api';
import CompareClient from './CompareClient';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ keys?: string }>;
}): Promise<Metadata> {
  const { keys: rawKeys } = await searchParams;
  const keys = (rawKeys ?? '').split(',').map((k) => k.trim()).filter(Boolean);

  if (keys.length < 2) {
    return {
      title: 'Side-by-Side Comparison',
      description:
        'Compare 2–8 passages across sacred corpora side by side with weighted alignments, phrase highlights, and primary-source citations.',
    };
  }

  const passages = await fetchPassagesBatchForMeta(keys);
  const labels =
    passages.length > 0
      ? passages.map((p) => `${p.book} ${p.chapter}:${p.verse}`)
      : keys.slice(0, 4);
  const summary = labels.slice(0, 4).join(' · ') + (labels.length > 4 ? ` +${labels.length - 4}` : '');

  return {
    title: `Compare ${summary}`,
    description: `Side-by-side comparison of ${labels.join(', ')} with weighted alignments and zero generated commentary.`,
    openGraph: {
      title: `Compare ${summary} · Ilm`,
      description: `Side-by-side sacred text comparison: ${labels.join(', ')}.`,
    },
  };
}

export default function ComparePage() {
  return <CompareClient />;
}
