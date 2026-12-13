import { ImageResponse } from 'next/og';
import { fetchPassagesBatchForMeta } from '@/lib/server-api';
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
 * Landscape card for a side-by-side comparison.
 */
export async function GET(request: Request) {
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const keys = (searchParams.get('keys') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
    .slice(0, 8);

  const [passages, fonts] = await Promise.all([
    keys.length > 0 ? fetchPassagesBatchForMeta(keys) : Promise.resolve([]),
    loadOgFonts(),
  ]);
  const count = passages.length || keys.length;

  logOgRender({
    route: 'compare',
    locale: (searchParams.get('locale') ?? 'en').trim().toLowerCase() || 'en',
    durationMs: performance.now() - started,
    fontsLoaded: fonts.length,
    hasData: passages.length > 0,
  });

  return new ImageResponse(
    (
      <div
        style={{
          ...OG_CANVAS_STYLE,
          padding: '48px 56px',
        }}
      >
        <IlmOgHeader
          sectionLabel="SIDE-BY-SIDE COMPARISON"
          badgeText={`${count} passages`}
          logoSize={44}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {passages.length > 0 ? (
            passages.slice(0, 4).map((passage) => (
              <div key={passage.passageKey} style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
                <div style={{ display: 'flex', fontSize: 18, color: '#34d399', width: 200, fontWeight: 700 }}>
                  {getTextLabel(passage.textId)}
                </div>
                <div style={{ display: 'flex', fontSize: 26, color: '#e7e5e4' }}>
                  {passage.book} {passage.chapter}:{passage.verse}
                </div>
              </div>
            ))
          ) : (
            <div style={{ display: 'flex', fontSize: 30, color: '#a8a29e' }}>Choose passages to compare</div>
          )}
        </div>

        <IlmOgFooter leftText="Weighted alignments · Zero generated commentary" />
      </div>
    ),
    {
      width: 1200,
      height: 630,
      ...(fonts.length > 0 ? { fonts } : {}),
      headers: { 'Cache-Control': OG_CACHE_CONTROL },
    }
  );
}
