import { ImageResponse } from 'next/og';
import { decodeJourneyShare } from '@/lib/journey-export';
import { fetchPassagesBatchForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';

/**
 * Landscape card for a shared study set.
 *
 * The token carries the name and the passage keys, so the card can render
 * without any stored copy of the collection.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('data') ?? searchParams.get('import');
  const payload = decodeJourneyShare(token);

  const name = payload?.name ?? 'Shared Study Set';
  const description = payload?.description ?? 'A read-only set of sacred-text passages shared through Ilm.';
  const keys = payload?.keys ?? [];
  const passages = keys.length > 0 ? await fetchPassagesBatchForMeta(keys.slice(0, 8)) : [];

  const displayDescription = description.length > 150 ? `${description.slice(0, 150).trim()}…` : description;

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#0c0a09',
          color: '#fafaf9',
          padding: '52px 60px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, letterSpacing: 4, color: '#34d399' }}>ILM</div>
            <div style={{ display: 'flex', fontSize: 18, color: '#78716c' }}>·</div>
            <div style={{ display: 'flex', fontSize: 18, color: '#d6d3d1', letterSpacing: 1.5 }}>SHARED STUDY SET</div>
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 16,
              color: '#a7f3d0',
              backgroundColor: '#064e3b',
              border: '1px solid #059669',
              padding: '6px 16px',
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            Read-only · no account
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', fontSize: 48, fontWeight: 700, lineHeight: 1.1 }}>{name}</div>
          <div style={{ display: 'flex', fontSize: 26, color: '#a8a29e', lineHeight: 1.3 }}>{displayDescription}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {(passages.length > 0 ? passages : keys.slice(0, 3).map((key) => ({ passageKey: key, textId: key.split(':')[0], book: '', chapter: 0, verse: 0 }))).slice(0, 4).map((passage) => (
              <div
                key={passage.passageKey}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 16px',
                  borderRadius: 12,
                  backgroundColor: '#1c1917',
                  border: '1px solid #292524',
                  fontSize: 18,
                  color: '#e7e5e4',
                }}
              >
                <span style={{ color: '#34d399', fontWeight: 600 }}>
                  {getTextLabel(passage.textId as Parameters<typeof getTextLabel>[0])}
                </span>
                {passage.book ? <span>{passage.book} {passage.chapter}:{passage.verse}</span> : null}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 18, color: '#a8a29e' }}>
            <span>{keys.length} passages · encoded in the link</span>
            <span style={{ color: '#34d399', fontWeight: 600 }}>ilm.pabandi.com</span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
    }
  );
}
