import { ImageResponse } from 'next/og';
import { fetchPassageForMeta } from '@/lib/server-api';
import { getTextLabel } from '@/lib/utils';

/**
 * Vertical 1080x1920 card, sized for an Instagram Story or a Short's cover.
 *
 * Same content rules as the landscape cards: the verbatim passage, its
 * citation, and the corpus. No commentary, and no original-script text, because
 * the default font stack has no reliable glyphs for every writing system.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const passageKey = (searchParams.get('key') ?? '').trim();
  const passage = await fetchPassageForMeta(passageKey);

  const corpusLabel = passage ? getTextLabel(passage.textId) : 'ILM';
  const refLabel = passage
    ? `${passage.book} ${passage.chapter}:${passage.verse}`
    : passageKey || 'Sacred Text Comparison';
  const full = passage?.translation ?? 'Read the texts. Draw your own conclusion.';
  const isExcerpt = full.length > 480;
  const excerpt = isExcerpt ? `${full.slice(0, 480).trim()}…` : full;

  const fontSize = excerpt.length > 380 ? 40 : excerpt.length > 260 ? 46 : excerpt.length > 150 ? 54 : 64;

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
          padding: '90px 80px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontSize: 38, color: '#34d399', letterSpacing: 8, fontWeight: 700 }}>ILM</div>
          <div
            style={{
              display: 'flex',
              fontSize: 28,
              color: '#a7f3d0',
              backgroundColor: '#064e3b',
              border: '1px solid #059669',
              padding: '10px 24px',
              borderRadius: 999,
              fontWeight: 600,
            }}
          >
            {corpusLabel}
          </div>
        </div>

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
          <div style={{ display: 'flex', fontSize, fontWeight: 600, lineHeight: 1.3, color: '#fafaf9' }}>
            “{excerpt}”
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              display: 'flex',
              height: 2,
              width: '100%',
              backgroundColor: '#292524',
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 28, color: '#78716c' }}>
            <span>Primary source · no generated commentary</span>
            <span style={{ color: '#34d399', fontWeight: 600 }}>ilm.pabandi.com</span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1920,
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    }
  );
}
