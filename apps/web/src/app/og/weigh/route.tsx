import { ImageResponse } from 'next/og';
import type { TextId, WeighPassageStance, WeighTradition } from '@ilm/shared';
import { fetchWeighForMeta } from '@/lib/server-api';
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

const VERDICT_COLORS: Record<string, { bg: string; fg: string; border: string; label: string }> = {
  addressed: { bg: '#064e3b', fg: '#6ee7b7', border: '#059669', label: 'ADDRESSED' },
  partial: { bg: '#451a03', fg: '#fcd34d', border: '#d97706', label: 'PARTIAL' },
  unaddressed: { bg: '#450a0a', fg: '#fca5a5', border: '#dc2626', label: 'SILENT' },
  unknown: { bg: '#1c1917', fg: '#a8a29e', border: '#44403c', label: 'UNDECIDED' },
};

/** The strongest non-neutral stance in a tradition, for one compact line. */
export function topStance(tradition: WeighTradition | undefined): string | null {
  if (!tradition) return null;
  const entries = Object.entries(tradition.counts).filter(
    ([stance]) => stance !== 'unrelated' && stance !== 'mentions'
  ) as Array<[WeighPassageStance, number]>;
  if (entries.length === 0) return null;
  const [stance, count] = entries.sort((a, b) => b[1] - a[1])[0];
  return `${stance} ×${count}`;
}

export async function GET(request: Request) {
  const started = performance.now();
  const { searchParams } = new URL(request.url);
  const rawInput = (searchParams.get('input') ?? searchParams.get('q') ?? '').trim();
  const locale = (searchParams.get('locale') ?? 'en').trim().toLowerCase();
  const isRtl = locale === 'ar' || locale === 'he';
  const texts = (searchParams.get('texts') ?? '')
    .split(',')
    .map((text) => text.trim())
    .filter(Boolean);

  const displayInput = rawInput
    ? rawInput.length > 74
      ? `${rawInput.slice(0, 74).trim()}…`
      : rawInput
    : locale === 'ar'
      ? 'زِن قولاً مقابل النصوص المقدسة'
      : locale === 'he'
        ? 'שקילת טענה מול כתבי הקודש'
        : 'Weigh a claim against the sacred texts';

  const [data, fonts] = await Promise.all([
    rawInput ? fetchWeighForMeta(rawInput, texts) : Promise.resolve(null),
    loadOgFonts(),
  ]);
  const byText = new Map((data?.traditions ?? []).map((tradition) => [tradition.textId, tradition]));

  const overall = data?.overall ?? 'unknown';
  const overallBadge =
    overall === 'supported' || overall === 'addressed'
      ? { label: overall === 'addressed' ? 'ADDRESSED' : 'SUPPORTED', fg: '#6ee7b7', bg: '#064e3b', border: '#059669' }
      : overall === 'contradicted'
        ? { label: 'CONTRADICTED', fg: '#fca5a5', bg: '#450a0a', border: '#dc2626' }
        : overall === 'mixed'
          ? { label: 'MIXED', fg: '#fcd34d', bg: '#451a03', border: '#d97706' }
          : overall === 'unaddressed'
            ? { label: 'NOT ADDRESSED', fg: '#a8a29e', bg: '#1c1917', border: '#44403c' }
            : { label: 'UNDECIDED', fg: '#a8a29e', bg: '#1c1917', border: '#44403c' };

  const scoring = data?.scoring;
  const totalWeight = scoring
    ? scoring.supportTotal + scoring.qualifyTotal + scoring.mentionTotal + scoring.contradictTotal
    : 0;
  const weightPct = (v: number) => (totalWeight > 0 ? Math.max(4, Math.round((v / totalWeight) * 100)) : 0);

  const figure = data?.figureBreakdown;
  const figureForms = figure
    ? [...new Set(figure.corpora.flatMap((c) => c.forms))].slice(0, 4)
    : [];

  logOgRender({
    route: 'weigh',
    locale: locale || 'en',
    durationMs: performance.now() - started,
    fontsLoaded: fonts.length,
    hasData: Boolean(data),
  });

  return new ImageResponse(
    (
      <div
        style={{
          ...OG_CANVAS_STYLE,
          padding: '40px 52px',
        }}
      >
        <IlmOgHeader
          sectionLabel="WEIGHING A CLAIM"
          badgeText="Zero generated prose"
          logoSize={40}
          compact
        />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6 }}>
          <div
            style={{
              display: 'flex',
              fontSize: 38,
              fontWeight: 700,
              lineHeight: 1.15,
              color: '#fafaf9',
              justifyContent: isRtl ? 'flex-end' : 'flex-start',
            }}
          >
            “{displayInput}”
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: 1.4,
                color: overallBadge.fg,
                backgroundColor: overallBadge.bg,
                border: `1px solid ${overallBadge.border}`,
                padding: '4px 12px',
                borderRadius: 999,
              }}
            >
              {data ? overallBadge.label : 'NINE TRADITIONS'}
            </div>
            {data ? (
              <div style={{ display: 'flex', fontSize: 15, color: '#a8a29e' }}>
                {data.traditions.reduce((sum, tradition) => sum + tradition.evidence.length, 0)} passages weighed
              </div>
            ) : null}
            {figure ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 14,
                  color: '#a7f3d0',
                  backgroundColor: '#0a1f18',
                  border: '1px solid #164e3b',
                  padding: '4px 12px',
                  borderRadius: 999,
                }}
              >
                <span>
                  {figure.name} · {figure.totalMentions.toLocaleString()} mentions
                </span>
                {figureForms.length > 0 ? <span>({figureForms.join(' · ')})</span> : null}
              </div>
            ) : null}
          </div>

          {/* Support / Qualify / Contradict visual weight bar */}
          {scoring && totalWeight > 0 ? (
            <div style={{ display: 'flex', height: 8, width: '100%', borderRadius: 999, overflow: 'hidden', backgroundColor: '#1c1917' }}>
              {scoring.supportTotal > 0 ? (
                <div style={{ display: 'flex', width: `${weightPct(scoring.supportTotal)}%`, backgroundColor: '#10b981' }} />
              ) : null}
              {scoring.qualifyTotal > 0 ? (
                <div style={{ display: 'flex', width: `${weightPct(scoring.qualifyTotal)}%`, backgroundColor: '#f59e0b' }} />
              ) : null}
              {scoring.mentionTotal > 0 ? (
                <div style={{ display: 'flex', width: `${weightPct(scoring.mentionTotal)}%`, backgroundColor: '#38bdf8' }} />
              ) : null}
              {scoring.contradictTotal > 0 ? (
                <div style={{ display: 'flex', width: `${weightPct(scoring.contradictTotal)}%`, backgroundColor: '#ef4444' }} />
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 9-Tradition Alignment Grid */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
          {NINE_TRADITIONS.map((tradition) => {
            const entry = byText.get(tradition.id);
            const colors = VERDICT_COLORS[entry?.verdict ?? 'unknown'] ?? VERDICT_COLORS.unknown;
            const stance = topStance(entry);
            return (
              <div
                key={tradition.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: 356,
                  padding: '10px 14px',
                  borderRadius: 12,
                  backgroundColor: '#151917',
                  border: `1px solid ${entry ? colors.border : '#242926'}`,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', fontSize: 17, fontWeight: 700, color: '#f5f5f4' }}>{tradition.label}</div>
                  {stance ? <div style={{ display: 'flex', fontSize: 12, color: '#a8a29e' }}>{stance}</div> : null}
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: 1.1,
                    color: colors.fg,
                    backgroundColor: colors.bg,
                    border: `1px solid ${colors.border}`,
                    padding: '4px 10px',
                    borderRadius: 999,
                  }}
                >
                  {colors.label}
                </div>
              </div>
            );
          })}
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
