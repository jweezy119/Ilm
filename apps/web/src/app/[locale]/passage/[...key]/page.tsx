import type { Metadata } from 'next';
import { fetchPassageForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';
import PassageClient from './PassageClient';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; key: string[] }>;
}): Promise<Metadata> {
  const { key } = await params;
  const passageKey = (key ?? []).map(decodeURIComponent).join(':');
  const passage = await fetchPassageForMeta(passageKey);

  if (!passage) {
    return {
      title: passageKey || 'Passage',
      description: 'Read primary-source scripture with cross-references, scored themes, and original-language lookup.',
    };
  }

  const corpus = getTextLabel(passage.textId);
  const title = `${passage.book} ${passage.chapter}:${passage.verse} (${corpus})`;
  const description =
    passage.translation.length > 180
      ? `${passage.translation.slice(0, 180).trim()}…`
      : passage.translation;

  return {
    title,
    description,
    openGraph: {
      title: `${title} · Ilm`,
      description,
      images: [
        {
          url: `/og/passage?key=${encodeURIComponent(passageKey)}`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
  };
}

export default function PassagePage() {
  return <PassageClient />;
}
