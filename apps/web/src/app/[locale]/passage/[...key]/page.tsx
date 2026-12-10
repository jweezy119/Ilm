import type { Metadata } from 'next';
import { fetchPassageForMeta } from '@/lib/server-api';
import { buildPassageJsonLd, getSiteOrigin, serializeJsonLd } from '@/lib/json-ld';
import { getTextLabel } from '@/lib/utils';
import { routing } from '@/i18n/routing';
import PassageClient from './PassageClient';

function decodeKey(key: string[]): string {
  return (key ?? []).map(decodeURIComponent).join(':');
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; key: string[] }>;
}): Promise<Metadata> {
  const { locale, key } = await params;
  const passageKey = decodeKey(key);
  const passage = await fetchPassageForMeta(passageKey);
  const passagePath = `/passage/${passageKey.split(':').map(encodeURIComponent).join('/')}`;

  if (!passage) {
    return {
      title: passageKey || 'Passage',
      description: 'Read primary-source scripture with cross-references, scored themes, and original-language lookup.',
      alternates: {
        canonical: `/${locale}${passagePath}`,
        languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}${passagePath}`])),
      },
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
    alternates: {
      canonical: `/${locale}${passagePath}`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}${passagePath}`])),
    },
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

export default async function PassagePage({
  params,
}: {
  params: Promise<{ locale: string; key: string[] }>;
}) {
  const { locale, key } = await params;
  const passageKey = decodeKey(key);
  const passage = await fetchPassageForMeta(passageKey);

  return (
    <>
      {passage ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(buildPassageJsonLd(getSiteOrigin(), locale, passage)),
          }}
        />
      ) : null}
      <PassageClient initialPassage={passage} />
    </>
  );
}
