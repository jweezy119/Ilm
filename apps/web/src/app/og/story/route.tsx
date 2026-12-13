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

/**
 * Vertical 1080x1920 card, sized for an Instagram Story or a Short's cover.
 */
export async function GET(request: Request) {
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const passageKey = (searchParams.get('key') ?? '').trim();
  const [passage, fonts] = await Promise.all([
    fetchPassageForMeta(passageKey),
    loadOgFonts(),
  ]);

  const corpusLabel = passage ? getTextLabel(passage.textId) : 'ILM';
  const refLabel = passage
    ? `${passage.book} ${passage.chapter}:${passage.verse}`
    : passageKey || 'Sacred Text Comparison';
  const full = passage?.translation ?? 'Read the texts. Draw your own conclusion.';
  const isExcerpt = full.length > 480;
  const excerpt = isExcerpt ? `${full.slice(0, 480).trim()}…` : full;

  const fontSize = excerpt.length > 380 ? 40 : excerpt.length > 260 ? 46 : excerpt.length > 150 ? 54 : 64;

  logOgRender({
    route: 'story',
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
          padding: '84px 76px',
        }}
      >
        <IlmOgHeader sectionLabel="PRIMARY SOURCE" badgeText={corpusLabel} logoSize={56} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 38, color: '#a8a29e', letterSpacing: 2 }}>
            <span>{refLabel}</span>
            {isExcerpt ? (
              <span
                style={{
                  display: 'flex',
                  fontSize: 22,
                  letterSpacing: 2,
                  color: '#fcd34d',
                  border: '1px solid #d97706',
                  borderRadius: 999,
                  padding: '4px 14px',
                }}
              >
                EXCERPT
              </span>
            ) : null}
          </div>
          <div style={{ display: 'flex', fontSize, fontWeight: 700, lineHeight: 1.3, color: '#fafaf9' }}>
            “{excerpt}”
          </div>
        </div>

        <IlmOgFooter leftText="Primary source · no generated commentary" fontSize={26} />
      </div>
    ),
    {
      width: 1080,
      height: 1920,
      ...(fonts.length > 0 ? { fonts } : {}),
      headers: {
        'Cache-Control': OG_CACHE_CONTROL,
      },
    }
  );
}
