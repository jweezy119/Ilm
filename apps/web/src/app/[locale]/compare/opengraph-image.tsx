import { ImageResponse } from 'next/og';
import { getSiteHost } from '@/lib/site';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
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
        <div style={{ display: 'flex', fontSize: 24, color: '#1a73e8', letterSpacing: 4, fontWeight: 700 }}>
          ILM · SIDE-BY-SIDE COMPARISON
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', fontSize: 56, fontWeight: 700, color: '#1c1917', lineHeight: 1.1 }}>
            Compare sacred passages side by side.
          </div>
          <div style={{ display: 'flex', fontSize: 28, color: '#57534e', lineHeight: 1.4 }}>
            Weighted alignments, verbatim phrase highlights, and primary-source citations — never generated commentary.
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 20, color: '#78716c' }}>
          <span>Quran · Torah · Talmud · Testaments · Enoch</span>
          <span>{getSiteHost()}</span>
        </div>
      </div>
    ),
    size
  );
}
