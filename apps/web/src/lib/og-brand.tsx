import type { CSSProperties } from 'react';
import { getSiteHost } from './site';

/**
 * Shared Satori (`next/og`) branding primitives for all 6 Ilm share cards.
 *
 * - R2: Loads Noto Sans (Latin 400/700), Noto Sans Arabic, and Noto Sans Hebrew
 *   TTF subsets as ArrayBuffers so `علم` and `דַּעַת` (and Arabic/Hebrew queries)
 *   render cleanly without tofu.
 * - R2: Renders the official Ilm emerald open-book mark from `src/app/icon.svg`
 *   as a Satori-safe base64 `data:image/svg+xml` image.
 * - R4: Exports a shared deterministic `OG_CACHE_CONTROL` header for every OG route.
 */

export const OG_CACHE_CONTROL =
  'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';

export const ILM_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">' +
  '<rect width="32" height="32" rx="7" fill="#065f46"/>' +
  '<path d="M6 8.5c3.2-1 6.3-1 9.2.2v15c-2.9-1.2-6-1.2-9.2-.2z" fill="none" stroke="#ecfdf5" stroke-width="1.7" stroke-linejoin="round"/>' +
  '<path d="M26 8.5c-3.2-1-6.3-1-9.2.2v15c2.9-1.2 6-1.2 9.2-.2z" fill="none" stroke="#ecfdf5" stroke-width="1.7" stroke-linejoin="round"/>' +
  '<path d="M16.2 8.7v15" stroke="#a7f3d0" stroke-width="1.4" stroke-linecap="round"/>' +
  '</svg>';

export const ILM_LOGO_DATA_URL = `data:image/svg+xml;base64,${Buffer.from(ILM_LOGO_SVG, 'utf8').toString('base64')}`;

export const OG_FONT_URLS = {
  latinRegular: 'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans@latest/latin-400-normal.ttf',
  latinBold: 'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans@latest/latin-700-normal.ttf',
  // Tajawal (27.8 KB) uses Satori/opentype.js-compatible Arabic GSUB tables
  // (Noto Sans Arabic uses GSUB lookupType 5 substFormat 3 which crashes @vercel/og).
  arabicRegular: 'https://cdn.jsdelivr.net/fontsource/fonts/tajawal@latest/arabic-400-normal.ttf',
  hebrewRegular: 'https://cdn.jsdelivr.net/fontsource/fonts/noto-sans-hebrew@latest/hebrew-400-normal.ttf',
} as const;

export interface OgFontDescriptor {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: 'normal';
}

let cachedFontsPromise: Promise<OgFontDescriptor[]> | null = null;

async function fetchFontBuffer(url: string): Promise<ArrayBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

export function resetOgFontsCacheForTests(): void {
  cachedFontsPromise = null;
}

/**
 * Fetches and caches Latin, Arabic, and Hebrew TTF subsets for Satori.
 * Returns an empty array only if all fetches fail (so ImageResponse falls back
 * to its built-in default font rather than throwing).
 */
export async function loadOgFonts(): Promise<OgFontDescriptor[]> {
  if (!cachedFontsPromise) {
    cachedFontsPromise = (async () => {
      const [latin400, latin700, arabic400, hebrew400] = await Promise.all([
        fetchFontBuffer(OG_FONT_URLS.latinRegular),
        fetchFontBuffer(OG_FONT_URLS.latinBold),
        fetchFontBuffer(OG_FONT_URLS.arabicRegular),
        fetchFontBuffer(OG_FONT_URLS.hebrewRegular),
      ]);

      const fonts: OgFontDescriptor[] = [];
      if (latin400) fonts.push({ name: 'Noto Sans', data: latin400, weight: 400, style: 'normal' });
      if (latin700) fonts.push({ name: 'Noto Sans', data: latin700, weight: 700, style: 'normal' });
      if (arabic400) fonts.push({ name: 'Tajawal', data: arabic400, weight: 400, style: 'normal' });
      if (hebrew400) fonts.push({ name: 'Noto Sans Hebrew', data: hebrew400, weight: 400, style: 'normal' });

      // Never cache an empty failure forever so transient network blips recover.
      if (fonts.length === 0) cachedFontsPromise = null;
      return fonts;
    })();
  }
  return cachedFontsPromise;
}

export const OG_FONT_FAMILY = '"Noto Sans", "Tajawal", "Noto Sans Hebrew", sans-serif';

export const OG_CANVAS_STYLE: CSSProperties = {
  height: '100%',
  width: '100%',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  backgroundColor: '#090d0b',
  backgroundImage: 'linear-gradient(135deg, #071410 0%, #0c0a09 55%, #091310 100%)',
  color: '#fafaf9',
  fontFamily: OG_FONT_FAMILY,
  border: '2px solid #1a2e25',
};

export function IlmOgLogo({ size = 40 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={ILM_LOGO_DATA_URL}
      width={size}
      height={size}
      alt="Ilm"
      style={{ borderRadius: Math.round(size * 0.22) }}
    />
  );
}

export function IlmOgHeader({
  sectionLabel,
  badgeText,
  logoSize = 40,
  compact = false,
}: {
  sectionLabel: string;
  badgeText?: string;
  logoSize?: number;
  compact?: boolean;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 12 : 16 }}>
        <IlmOgLogo size={logoSize} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                display: 'flex',
                fontSize: compact ? 20 : 24,
                fontWeight: 700,
                letterSpacing: 3,
                color: '#34d399',
              }}
            >
              YADA ILM
            </span>
            <span style={{ display: 'flex', fontSize: compact ? 16 : 18, color: '#6ee7b7', opacity: 0.85 }}>
              · ידע · علم
            </span>
          </div>
          <span
            style={{
              display: 'flex',
              fontSize: compact ? 13 : 15,
              color: '#a8a29e',
              letterSpacing: 1.4,
            }}
          >
            {sectionLabel}
          </span>
        </div>
      </div>

      {badgeText ? (
        <div
          style={{
            display: 'flex',
            fontSize: compact ? 14 : 16,
            color: '#a7f3d0',
            backgroundColor: '#064e3b',
            border: '1px solid #059669',
            padding: compact ? '6px 14px' : '8px 18px',
            borderRadius: 999,
            fontWeight: 600,
          }}
        >
          {badgeText}
        </div>
      ) : null}
    </div>
  );
}

export function IlmOgFooter({
  leftText = 'Primary sources & calibrated scores · Zero generated prose',
  rightText = getSiteHost(),
  fontSize = 18,
}: {
  leftText?: string;
  rightText?: string;
  fontSize?: number;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
      <div style={{ display: 'flex', height: 1, width: '100%', backgroundColor: '#1f2e28' }} />
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize,
          color: '#a8a29e',
        }}
      >
        <span style={{ display: 'flex' }}>{leftText}</span>
        <span style={{ display: 'flex', color: '#34d399', fontWeight: 700 }}>{rightText}</span>
      </div>
    </div>
  );
}

export interface OgRenderLogPayload {
  route: 'ask' | 'compare' | 'passage' | 'shared' | 'story' | 'weigh';
  locale?: string;
  durationMs: number;
  fontsLoaded: number;
  hasData: boolean;
}

/**
 * Emit a single-line structured JSON log to Fly web logs on every OG render.
 * Strictly aggregate metadata (route, locale, durationMs, fontsLoaded, hasData)
 * — never logs user queries, passage keys, or IP addresses.
 */
export function logOgRender(payload: OgRenderLogPayload): void {
  const entry = {
    event: 'og.render',
    route: payload.route,
    locale: payload.locale ?? 'en',
    durationMs: Math.max(0, Math.round(payload.durationMs)),
    fontsLoaded: payload.fontsLoaded,
    hasData: payload.hasData,
    ts: new Date().toISOString(),
  };
  console.info(JSON.stringify(entry));
}
