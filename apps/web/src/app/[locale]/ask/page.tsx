import type { Metadata } from 'next';
import { CORPUS_MANIFEST } from '@ilm/shared';
import { AskClient } from './AskClient';

const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const { q } = await searchParams;
  const query = (q ?? '').trim();
  if (!query) {
    return {
      title: `Cross-Examine ${texts} Texts in ${traditions} Traditions`,
      description:
        `Ask one question across the Quran, Torah, Talmud, Old Testament, New Testament, 1 Enoch, Sahih al-Bukhari, Sahih Muslim, Bhagavad Gita, Dhammapada, and Tao Te Ching — with per-corpus verdicts and primary-source citations.`,
    };
  }

  const ogUrl = `/og/ask?q=${encodeURIComponent(query)}`;
  return {
    title: `Cross-Examine: ${query}`,
    description: `Compare how all ${texts} texts in ${traditions} traditions address "${query}" — scored primary-source passages and corpus-level verdicts, with zero generated prose.`,
    openGraph: {
      title: `Cross-Examine: "${query}" · Ilm`,
      description: `Per-corpus verdicts and primary-source passages addressing "${query}" across ${texts} texts in ${traditions} traditions.`,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: `Cross-Examine: ${query}` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Cross-Examine: "${query}" · Ilm`,
      description: `${texts}-text / ${traditions}-tradition primary-source verdicts for "${query}". Zero generated prose.`,
      images: [ogUrl],
    },
  };
}

export default function AskPage() {
  return <AskClient />;
}
