import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OG_CACHE_CONTROL, resetOgFontsCacheForTests } from './og-brand';

// Mock server-api helpers so OG routes render deterministically offline without a live API.
vi.mock('@/lib/server-api', () => ({
  fetchWeighForMeta: vi.fn().mockResolvedValue(null),
  fetchPassageForMeta: vi.fn().mockResolvedValue(null),
  fetchCrossExamineForMeta: vi.fn().mockResolvedValue(null),
  fetchPassagesBatchForMeta: vi.fn().mockResolvedValue([]),
}));

import { GET as getWeighOg } from '@/app/og/weigh/route';
import { GET as getPassageOg } from '@/app/og/passage/route';
import { GET as getAskOg } from '@/app/og/ask/route';
import { GET as getCompareOg } from '@/app/og/compare/route';
import { GET as getSharedOg } from '@/app/og/shared/route';
import { GET as getStoryOg } from '@/app/og/story/route';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPngDimensions(buf: Uint8Array): { width: number; height: number } {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // IHDR chunk starts at byte 12 ("IHDR"), width at byte 16, height at byte 20 (big-endian uint32).
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

async function assertValidPngResponse(
  res: Response,
  expectedWidth: number,
  expectedHeight: number
): Promise<Uint8Array> {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('image/png');
  expect(res.headers.get('cache-control')).toBe(OG_CACHE_CONTROL);

  const buf = new Uint8Array(await res.arrayBuffer());
  expect(buf.byteLength).toBeGreaterThan(1000);
  expect(Array.from(buf.slice(0, 8))).toEqual(PNG_MAGIC);

  const dims = readPngDimensions(buf);
  expect(dims.width).toBe(expectedWidth);
  expect(dims.height).toBe(expectedHeight);
  return buf;
}

describe('OG route real PNG rendering, dimensions, RTL & Cache-Control (PR 2: R2, R4)', () => {
  beforeEach(() => {
    resetOgFontsCacheForTests();
  });

  it('renders valid 1200x630 PNGs with R4 Cache-Control for all 5 landscape /og/* routes', async () => {
    await assertValidPngResponse(await getWeighOg(new Request('https://ilm.test/og/weigh')), 1200, 630);
    await assertValidPngResponse(await getPassageOg(new Request('https://ilm.test/og/passage')), 1200, 630);
    await assertValidPngResponse(await getAskOg(new Request('https://ilm.test/og/ask')), 1200, 630);
    await assertValidPngResponse(await getCompareOg(new Request('https://ilm.test/og/compare')), 1200, 630);
    await assertValidPngResponse(await getSharedOg(new Request('https://ilm.test/og/shared')), 1200, 630);
  }, 30_000);

  it('renders a valid 1080x1920 vertical PNG with R4 Cache-Control for /og/story', async () => {
    await assertValidPngResponse(await getStoryOg(new Request('https://ilm.test/og/story')), 1080, 1920);
  }, 30_000);

  it('renders valid 1200x630 RTL PNGs for /og/weigh?locale=ar and ?locale=he', async () => {
    await assertValidPngResponse(
      await getWeighOg(new Request('https://ilm.test/og/weigh?locale=ar')),
      1200,
      630
    );
    await assertValidPngResponse(
      await getWeighOg(new Request('https://ilm.test/og/weigh?locale=he')),
      1200,
      630
    );
  }, 30_000);
});
