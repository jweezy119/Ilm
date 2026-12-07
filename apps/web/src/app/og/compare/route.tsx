import { ImageResponse } from 'next/og';
import { fetchPassagesBatchForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';

/**
 * Landscape card for a side-by-side comparison.
 *
 * Reads only the passages, not the comparison itself: generating alignments for
 * a crawler would spend a judge call on every shared link. The card says what
 * is being compared, which is what a link preview is for.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const keys = (searchParams.get('keys') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
    .slice(0, 8);

  const passages = keys.length > 0 ? await fetchPassagesBatchForMeta(keys) : [];
  const count = passages.length || keys.length;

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
            <div style={{ display: 'flex', fontSize: 18, color: '#d6d3d1', letterSpacing: 1.5 }}>SIDE-BY-SIDE COMPARISON</div>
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
            {count} passages
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {passages.length > 0 ? (
            passages.slice(0, 4).map((passage) => (
              <div key={passage.passageKey} style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}>
                <div style={{ display: 'flex', fontSize: 18, color: '#34d399', width: 190, fontWeight: 600 }}>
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 18, color: '#a8a29e' }}>
          <span>Weighted alignments · zero generated commentary</span>
          <span style={{ color: '#34d399', fontWeight: 600 }}>ilm.pabandi.com</span>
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
