import { ImageResponse } from 'next/og';
import type { CorpusVerdict, TextId } from '@ilm/shared';
import { fetchCrossExamineForMeta } from '@/lib/server-api';
import {
  IlmOgFooter,
  IlmOgHeader,
  OG_CACHE_CONTROL,
  OG_CANVAS_STYLE,
  loadOgFonts,
  logOgRender,
} from '@/lib/og-brand';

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
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const rawQuery = (searchParams.get('q') ?? '').trim();
  const displayQuery = rawQuery
    ? rawQuery.length > 76
      ? `${rawQuery.slice(0, 76).trim()}…`
      : rawQuery
    : 'What do the texts actually say?';

  const [data, fonts] = await Promise.all([
    rawQuery ? fetchCrossExamineForMeta(rawQuery) : Promise.resolve(null),
    loadOgFonts(),
  ]);

  const cards = NINE_TRADITIONS.map((trad) => {
    const entry = data?.resultsByCorpus?.[trad.id];
    const badge = verdictBadgeStyle(entry?.verdict);
    return {
      ...trad,
      ...badge,
      count: entry?.passages?.length ?? 0,
    };
  });

  logOgRender({
    route: 'ask',
    locale: (searchParams.get('locale') ?? 'en').trim().toLowerCase() || 'en',
    durationMs: performance.now() - started,
    fontsLoaded: fonts.length,
    hasData: Boolean(data),
  });

  return new ImageResponse(
    (
      <div
        style={{
          ...OG_CANVAS_STYLE,
          padding: '44px 56px',
        }}
      >
        <IlmOgHeader
          sectionLabel="9-TRADITION CROSS-EXAMINATION"
          badgeText="Zero generated prose"
          logoSize={40}
          compact
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, lineHeight: 1.15, color: '#fafaf9' }}>
            “{displayQuery}”
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
          {cards.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: 350,
                padding: '12px 16px',
                borderRadius: 12,
                backgroundColor: '#151917',
                border: `1px solid ${c.border}`,
              }}
            >
              <div style={{ display: 'flex', fontSize: 18, fontWeight: 700, color: '#f5f5f4' }}>
                {c.label}
              </div>
              <div
                style={{
                  display: 'flex',
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: 1.2,
                  color: c.fg,
                  backgroundColor: c.bg,
                  border: `1px solid ${c.border}`,
                  padding: '4px 10px',
                  borderRadius: 999,
                }}
              >
                {c.verdictLabel}
              </div>
            </div>
          ))}
        </div>

        <IlmOgFooter fontSize={16} />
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
