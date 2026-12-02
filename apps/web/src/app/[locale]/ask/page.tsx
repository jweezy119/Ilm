import type { Metadata } from 'next';
import { AskClient } from './AskClient';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const { q } = await searchParams;
  const query = (q ?? '').trim();
  if (!query) {
    return {
      title: 'Cross-Examine All Corpora',
      description:
        'Ask one question across the Quran, Torah, Talmud, Old Testament, New Testament, and Enoch — with per-corpus verdicts and primary-source citations.',
    };
  }

  return {
    title: `Cross-Examine: ${query}`,
    description: `Compare how every sacred corpus addresses "${query}" — scored primary-source passages and corpus-level verdicts, with zero generated prose.`,
    openGraph: {
      title: `Cross-Examine: "${query}" · Ilm`,
      description: `Per-corpus verdicts and primary-source passages addressing "${query}".`,
    },
  };
}

export default function AskPage() {
  return <AskClient />;
}
