import { ImageResponse } from 'next/og';
import type { CorpusVerdict, TextId } from '@ilm/shared';
import { fetchCrossExamineForMeta } from '@/lib/server-api';

const NINE_TRADITIONS: ReadonlyArray<{ id: TextId; label: string }> = [
  { id: 'quran', label: 'Quran' },
  { id: 'torah', label: 'Torah' },
  { id: 'talmud', label: 'Talmud' },
  { id: 'ot', label: 'Old Testament' },
  { id: 'nt', label: 'New Testament' },
  { id: 'enoch', label: '1 Enoch' },
  { id: 'gita', label: 'Bhagavad Gita' },
  { id: 'dhammapada', label: 'Dhammapada' },
  { id: 'tao', label: 'Tao Te Ching' },
];

export function verdictBadgeStyle(verdict: CorpusVerdict | undefined): {
  verdictLabel: string;
  bg: string;
  fg: string;
  border: string;
} {
  if (verdict === 'addressed') {
    return { verdictLabel: 'ADDRESSED', bg: '#064e3b', fg: '#6ee7b7', border: '#059669' };
  }
  if (verdict === 'partial') {
    return { verdictLabel: 'PARTIAL', bg: '#451a03', fg: '#fcd34d', border: '#d97706' };
  }
  return { verdictLabel: 'SILENT', bg: '#1c1917', fg: '#a8a29e', border: '#44403c' };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get('q') ?? '').trim();
  const displayQuery = rawQuery
    ? rawQuery.length > 76
      ? `${rawQuery.slice(0, 76).trim()}…`
      : rawQuery
    : 'What do the texts actually say?';

  const data = rawQuery ? await fetchCrossExamineForMeta(rawQuery) : null;

  const cards = NINE_TRADITIONS.map((trad) => {
    const entry = data?.resultsByCorpus?.[trad.id];
    const badge = verdictBadgeStyle(entry?.verdict);
    return {
      ...trad,
      ...badge,
      count: entry?.passages?.length ?? 0,
    };
  });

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
        {/* Top bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, letterSpacing: 4, color: '#34d399' }}>
              ILM
            </div>
            <div style={{ display: 'flex', fontSize: 18, color: '#78716c' }}>·</div>
            <div style={{ display: 'flex', fontSize: 18, color: '#d6d3d1', letterSpacing: 1.5 }}>
              9-TRADITION CROSS-EXAMINATION
            </div>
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
            Zero generated prose
          </div>
        </div>

        {/* Question */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
          <div style={{ display: 'flex', fontSize: 44, fontWeight: 700, lineHeight: 1.15, color: '#fafaf9' }}>
            “{displayQuery}”
          </div>
        </div>

        {/* 3x3 Tradition Verdict Grid */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 14 }}>
          {cards.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: 348,
                padding: '14px 18px',
                borderRadius: 14,
                backgroundColor: '#1c1917',
                border: `1px solid ${c.border}`,
              }}
            >
              <div style={{ display: 'flex', fontSize: 19, fontWeight: 600, color: '#f5f5f4' }}>
                {c.label}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 13,
                  fontWeight: 700,
                  letterSpacing: 1.2,
                  color: c.fg,
                  backgroundColor: c.bg,
                  padding: '5px 11px',
                  borderRadius: 999,
                }}
              >
                {!data ? '9 TEXTS' : c.verdictLabel}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 18, color: '#a8a29e' }}>
          <div style={{ display: 'flex' }}>Primary sources side by side · Silence reported honestly</div>
          <div style={{ display: 'flex', color: '#34d399', fontWeight: 600 }}>ilm.pabandi.com</div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    }
  );
}
