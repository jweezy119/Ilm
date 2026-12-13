import { ImageResponse } from 'next/og';
import { fetchPassageForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';
import {
  IlmOgFooter,
  IlmOgHeader,
  OG_CACHE_CONTROL,
  OG_CANVAS_STYLE,
  loadOgFonts,
  logOgRender,
} from '@/lib/og-brand';

export async function GET(request: Request) {
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const passageKey = (searchParams.get('key') ?? '').trim();
  const [passage, fonts] = await Promise.all([
    fetchPassageForMeta(passageKey),
    loadOgFonts(),
  ]);

  const corpusLabel = passage ? getTextLabel(passage.textId) : 'PRIMARY SOURCE';
  const refLabel = passage
    ? `${passage.book} ${passage.chapter}:${passage.verse}`
    : passageKey || 'Sacred Text Comparison';
  const excerpt = passage?.translation
    ? passage.translation.length > 220
      ? `${passage.translation.slice(0, 220).trim()}…`
      : passage.translation
    : 'Read the texts. Draw your own conclusion.';

  logOgRender({
    route: 'passage',
    locale: (searchParams.get('locale') ?? 'en').trim().toLowerCase() || 'en',
    durationMs: performance.now() - started,
    fontsLoaded: fonts.length,
    hasData: Boolean(passage),
  });

  return new ImageResponse(
    (
      <div
        style={{
          ...OG_CANVAS_STYLE,
          padding: '52px 64px',
        }}
      >
        <IlmOgHeader sectionLabel="PRIMARY-SOURCE PASSAGE" badgeText={corpusLabel} logoSize={44} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, color: '#fafaf9', lineHeight: 1.15 }}>
            {refLabel}
          </div>
          <div style={{ display: 'flex', fontSize: 28, color: '#d6d3d1', lineHeight: 1.4 }}>
            “{excerpt}”
          </div>
        </div>

        <IlmOgFooter leftText="Primary-source citation · Zero generated commentary" />
      </div>
    ),
    {
      width: 1200,
      height: 630,
      ...(fonts.length > 0 ? { fonts } : {}),
      headers: {
        'Cache-Control': OG_CACHE_CONTROL,
      },
    }
  );
}
