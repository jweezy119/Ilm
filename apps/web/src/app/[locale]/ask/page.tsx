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
      title: 'Cross-Examine All 9 Traditions',
      description:
        'Ask one question across the Quran, Torah, Talmud, Old Testament, New Testament, 1 Enoch, Bhagavad Gita, Dhammapada, and Tao Te Ching — with per-corpus verdicts and primary-source citations.',
    };
  }

  const ogUrl = `/og/ask?q=${encodeURIComponent(query)}`;
  return {
    title: `Cross-Examine: ${query}`,
    description: `Compare how all 9 sacred traditions address "${query}" — scored primary-source passages and corpus-level verdicts, with zero generated prose.`,
    openGraph: {
      title: `Cross-Examine: "${query}" · Ilm`,
      description: `Per-corpus verdicts and primary-source passages addressing "${query}" across 9 traditions.`,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: `Cross-Examine: ${query}` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Cross-Examine: "${query}" · Ilm`,
      description: `9-tradition primary-source verdicts for "${query}". Zero generated prose.`,
      images: [ogUrl],
    },
  };
}

export default function AskPage() {
  return <AskClient />;
}
