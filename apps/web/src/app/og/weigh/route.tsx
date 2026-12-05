import { ImageResponse } from 'next/og';
import type { TextId, WeighPassageStance, WeighTradition } from '@ilm/shared';
import { fetchWeighForMeta } from '@/lib/server-api';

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
  const { searchParams } = new URL(request.url);
  const rawInput = (searchParams.get('input') ?? searchParams.get('q') ?? '').trim();
  const texts = (searchParams.get('texts') ?? '')
    .split(',')
    .map((text) => text.trim())
    .filter(Boolean);

  const displayInput = rawInput
    ? rawInput.length > 78
      ? `${rawInput.slice(0, 78).trim()}…`
      : rawInput
    : 'Weigh a claim against the sacred texts';

  const data = rawInput ? await fetchWeighForMeta(rawInput, texts) : null;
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
          padding: '48px 56px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ display: 'flex', fontSize: 22, fontWeight: 700, letterSpacing: 4, color: '#34d399' }}>ILM</div>
            <div style={{ display: 'flex', fontSize: 18, color: '#78716c' }}>·</div>
            <div style={{ display: 'flex', fontSize: 18, color: '#d6d3d1', letterSpacing: 1.5 }}>WEIGHING A CLAIM</div>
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

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          <div style={{ display: 'flex', fontSize: 42, fontWeight: 700, lineHeight: 1.15, color: '#fafaf9' }}>
            “{displayInput}”
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                display: 'flex',
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: 1.4,
                color: overallBadge.fg,
                backgroundColor: overallBadge.bg,
                border: `1px solid ${overallBadge.border}`,
                padding: '5px 12px',
                borderRadius: 999,
              }}
            >
              {data ? overallBadge.label : 'NINE TRADITIONS'}
            </div>
            {data ? (
              <div style={{ display: 'flex', fontSize: 16, color: '#a8a29e' }}>
                {data.traditions.reduce((sum, tradition) => sum + tradition.evidence.length, 0)} passages weighed
              </div>
            ) : null}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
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
                  width: 350,
                  padding: '12px 16px',
                  borderRadius: 14,
                  backgroundColor: '#1c1917',
                  border: `1px solid ${entry ? colors.border : '#292524'}`,
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <div style={{ display: 'flex', fontSize: 18, fontWeight: 600, color: '#f5f5f4' }}>{tradition.label}</div>
                  {stance ? <div style={{ display: 'flex', fontSize: 13, color: '#a8a29e' }}>{stance}</div> : null}
                </div>
                <div
                  style={{
                    display: 'flex',
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: 1.1,
                    color: colors.fg,
                    backgroundColor: colors.bg,
                    padding: '5px 10px',
                    borderRadius: 999,
                  }}
                >
                  {entry ? colors.label : '9 TEXTS'}
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 17, color: '#a8a29e' }}>
          <div style={{ display: 'flex' }}>Passage keys, stances and calibrated scores · no commentary</div>
          <div style={{ display: 'flex', color: '#34d399', fontWeight: 600 }}>ilm.pabandi.com</div>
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
