import { ImageResponse } from 'next/og';
import { fetchPassageForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const passageKey = (searchParams.get('key') ?? '').trim();
  const passage = await fetchPassageForMeta(passageKey);

  const corpusLabel = passage ? getTextLabel(passage.textId) : 'ILM';
  const refLabel = passage
    ? `${passage.book} ${passage.chapter}:${passage.verse}`
    : passageKey || 'Sacred Text Comparison';
  const excerpt = passage?.translation
    ? passage.translation.length > 220
      ? `${passage.translation.slice(0, 220).trim()}…`
      : passage.translation
    : 'Read the texts. Draw your own conclusion.';

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#fdfcfa',
          padding: 72,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontSize: 24, color: '#065f46', letterSpacing: 4, fontWeight: 700 }}>
            ILM
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 20,
              color: '#065f46',
              backgroundColor: '#ecfdf5',
              padding: '8px 18px',
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            {corpusLabel}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', fontSize: 48, fontWeight: 700, color: '#1c1917', lineHeight: 1.15 }}>
            {refLabel}
          </div>
          <div style={{ display: 'flex', fontSize: 30, color: '#44403c', lineHeight: 1.4 }}>
            “{excerpt}”
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, color: '#78716c' }}>
          <span>Primary-source citation · Zero generated commentary</span>
          <span>ilm.pabandi.com</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    }
  );
}
