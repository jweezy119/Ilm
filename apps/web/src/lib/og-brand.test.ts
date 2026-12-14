import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ILM_LOGO_DATA_URL,
  OG_CACHE_CONTROL,
  OG_FONT_URLS,
  loadOgFonts,
  logOgRender,
  resetOgFontsCacheForTests,
} from './og-brand';

const WEB_ROOT = join(__dirname, '../..');

describe('Signature Ilm OG branding & font loader (PR 2: R2, R4)', () => {
  beforeEach(() => {
    resetOgFontsCacheForTests();
    vi.restoreAllMocks();
  });

  it('encodes the official Ilm emerald open-book SVG as a Satori-safe base64 data URL (R2)', () => {
    expect(ILM_LOGO_DATA_URL.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const decoded = Buffer.from(ILM_LOGO_DATA_URL.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
    expect(decoded).toContain('fill="#065f46"');
    expect(decoded).toContain('stroke="#ecfdf5"');
    expect(decoded).toContain('stroke="#a7f3d0"');
  });

  it('fetches Latin, Arabic, and Hebrew TTF ArrayBuffers in loadOgFonts (R2)', async () => {
    const fakeBuf = new Uint8Array([0, 1, 0, 0]).buffer;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => fakeBuf,
    } as Response);

    const fonts = await loadOgFonts();
    expect(fetchSpy).toHaveBeenCalledWith(OG_FONT_URLS.latinRegular);
    expect(fetchSpy).toHaveBeenCalledWith(OG_FONT_URLS.latinBold);
    expect(fetchSpy).toHaveBeenCalledWith(OG_FONT_URLS.arabicRegular);
    expect(fetchSpy).toHaveBeenCalledWith(OG_FONT_URLS.hebrewRegular);
    expect(fonts.map((f) => f.name)).toEqual([
      'Noto Sans',
      'Noto Sans',
      'Tajawal',
      'Noto Sans Hebrew',
    ]);
  });

  it('wires IlmOgHeader, IlmOgFooter, loadOgFonts, and OG_CACHE_CONTROL across all 6 /og/* routes', () => {
    const routes = ['weigh', 'passage', 'ask', 'compare', 'shared', 'story'];
    for (const r of routes) {
      const src = readFileSync(join(WEB_ROOT, `src/app/og/${r}/route.tsx`), 'utf8');
      expect(src, `/og/${r} IlmOgHeader`).toContain('IlmOgHeader');
      expect(src, `/og/${r} IlmOgFooter`).toContain('IlmOgFooter');
      expect(src, `/og/${r} loadOgFonts`).toContain('loadOgFonts');
      expect(src, `/og/${r} OG_CACHE_CONTROL`).toContain('OG_CACHE_CONTROL');
      expect(src, `/og/${r} logOgRender`).toContain('logOgRender');
    }
    expect(OG_CACHE_CONTROL).toBe('public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
  });

  it('emits structured single-line JSON telemetry in logOgRender with zero PII', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    logOgRender({ route: 'weigh', locale: 'ar', durationMs: 42.6, fontsLoaded: 4, hasData: true });
    expect(infoSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(infoSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(parsed.event).toBe('og.render');
    expect(parsed.route).toBe('weigh');
    expect(parsed.locale).toBe('ar');
    expect(parsed.durationMs).toBe(43);
    expect(parsed.fontsLoaded).toBe(4);
    expect(parsed.hasData).toBe(true);
    expect(typeof parsed.ts).toBe('string');
  });

  it('renders live card preview in ShareCardButton and localizes preview keys in EN/AR/HE', () => {
    const src = readFileSync(join(WEB_ROOT, 'src/components/ShareCardButton.tsx'), 'utf8');
    expect(src).toContain('cardPreviewTitle');
    expect(src).toContain('src={cardUrl}');

    for (const loc of ['en', 'ar', 'he']) {
      const json = JSON.parse(readFileSync(join(WEB_ROOT, `messages/${loc}.json`), 'utf8')) as {
        share: Record<string, string>;
      };
      expect(json.share.cardPreviewTitle?.trim().length, `${loc}.share.cardPreviewTitle`).toBeGreaterThan(0);
      expect(json.share.cardPreviewAlt?.trim().length, `${loc}.share.cardPreviewAlt`).toBeGreaterThan(0);
    }
  });
});
