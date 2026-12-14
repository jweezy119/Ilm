import { ImageResponse } from 'next/og';
import { decodeJourneyShare } from '@/lib/journey-export';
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
 * Landscape card for a shared study set.
 */
export async function GET(request: Request) {
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('data') ?? searchParams.get('import');
  const payload = decodeJourneyShare(token);

  const name = payload?.name ?? 'Shared Study Set';
  const description = payload?.description ?? 'A read-only set of sacred-text passages shared through Ilm.';
  const keys = payload?.keys ?? [];
  const [passages, fonts] = await Promise.all([
    keys.length > 0 ? fetchPassagesBatchForMeta(keys.slice(0, 8)) : Promise.resolve([]),
    loadOgFonts(),
  ]);

  const displayDescription = description.length > 150 ? `${description.slice(0, 150).trim()}…` : description;

  logOgRender({
    route: 'shared',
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
          sectionLabel="SHARED STUDY SET"
          badgeText="Read-only · no account"
          logoSize={44}
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, lineHeight: 1.1 }}>{name}</div>
          <div style={{ display: 'flex', fontSize: 24, color: '#a8a29e', lineHeight: 1.35 }}>{displayDescription}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {(passages.length > 0
              ? passages
              : keys.slice(0, 3).map((key) => ({ passageKey: key, textId: key.split(':')[0], book: '', chapter: 0, verse: 0 }))
            )
              .slice(0, 4)
              .map((passage) => (
                <div
                  key={passage.passageKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 16px',
                    borderRadius: 12,
                    backgroundColor: '#151917',
                    border: '1px solid #242926',
                    fontSize: 18,
                    color: '#e7e5e4',
                  }}
                >
                  <span style={{ color: '#34d399', fontWeight: 700 }}>
                    {getTextLabel(passage.textId as Parameters<typeof getTextLabel>[0])}
                  </span>
                  {passage.book ? <span>{passage.book} {passage.chapter}:{passage.verse}</span> : null}
                </div>
              ))}
          </div>

          <IlmOgFooter leftText={`${keys.length} passages · encoded in the link`} />
        </div>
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
