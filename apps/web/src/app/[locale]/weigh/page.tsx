import type { Metadata } from 'next';
import { WeighClient } from './WeighClient';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ input?: string; texts?: string }>;
}): Promise<Metadata> {
  const { input, texts } = await searchParams;
  const value = (input ?? '').trim();

  if (!value) {
    return {
      title: 'Weigh a Claim Against the Scriptures',
      description:
        'Type a statement or question and see, tradition by tradition, which passages support it, which oppose it, and where the texts are silent. Passage keys and calibrated scores only, no generated commentary.',
    };
  }

  const ogUrl = `/og/weigh?input=${encodeURIComponent(value)}${texts ? `&texts=${encodeURIComponent(texts)}` : ''}`;
  const description = `Weigh “${value}” against the sacred texts: per-passage stance and strength, with a per-tradition rollup. Zero generated prose.`;

  return {
    title: `Weigh: ${value}`,
    description,
    openGraph: {
      title: `Weigh: “${value}” · Ilm`,
      description,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: `Weigh: ${value}` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Weigh: “${value}” · Ilm`,
      description,
      images: [ogUrl],
    },
  };
}

export default function WeighPage() {
  return <WeighClient />;
}
