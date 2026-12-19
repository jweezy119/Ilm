import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatCostUsd, formatCount, formatPercent } from './format';

const WEB_ROOT = join(__dirname, '..', '..');
const REPO_ROOT = join(WEB_ROOT, '..', '..');

function parseRgbTokens(cssBlock: string): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  const re = /(--[a-z0-9-]+)\s*:\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*;/g;
  for (const m of cssBlock.matchAll(re)) {
    out[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
  }
  return out;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const globalsCss = readFileSync(join(WEB_ROOT, 'src/app/globals.css'), 'utf8');
const lightBlock = /:root\s*\{([\s\S]*?)\n\s*\}/.exec(globalsCss)?.[1] ?? '';
const darkBlock = /\.dark\s*\{([\s\S]*?)\n\s*\}/.exec(globalsCss)?.[1] ?? '';
const reducedMotionBlock =
  /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/.exec(globalsCss)?.[1] ?? '';

const CONTRAST_PAIRS: Array<[string, string]> = [
  ['--fg', '--bg'],
  ['--fg', '--panel'],
  ['--fg-muted', '--bg'],
  ['--fg-muted', '--panel'],
  ['--accent-fg', '--accent'],
  ['--status-ok-fg', '--status-ok-bg'],
  ['--status-info-fg', '--status-info-bg'],
  ['--status-warn-fg', '--status-warn-bg'],
  ['--status-danger-fg', '--status-danger-bg'],
  ['--status-neutral-fg', '--status-neutral-bg'],
  ['--status-violet-fg', '--status-violet-bg'],
  ['--status-rose-fg', '--status-rose-bg'],
];

describe('Ilm Design System tokens & a11y contracts', () => {
  it('documents token → consumer mappings in DESIGN.md', () => {
    const designPath = join(REPO_ROOT, 'DESIGN.md');
    expect(existsSync(designPath)).toBe(true);
    const md = readFileSync(designPath, 'utf8');
    expect(md).toContain('Token → Consumer Mapping');
    expect(md).toContain('--status-ok-bg');
    expect(md).toContain('aria-live');
  });

  it('(i) passes WCAG 2.2 AA (>= 4.5:1) for all semantic contrast pairs in light and dark modes', () => {
    const light = parseRgbTokens(lightBlock);
    const dark = parseRgbTokens(darkBlock);

    for (const [fgKey, bgKey] of CONTRAST_PAIRS) {
      expect(light[fgKey], `missing light ${fgKey}`).toBeDefined();
      expect(light[bgKey], `missing light ${bgKey}`).toBeDefined();
      const lightRatio = contrastRatio(light[fgKey], light[bgKey]);
      expect(lightRatio, `light contrast ${fgKey} on ${bgKey} = ${lightRatio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);

      expect(dark[fgKey], `missing dark ${fgKey}`).toBeDefined();
      expect(dark[bgKey], `missing dark ${bgKey}`).toBeDefined();
      const darkRatio = contrastRatio(dark[fgKey], dark[bgKey]);
      expect(darkRatio, `dark contrast ${fgKey} on ${bgKey} = ${darkRatio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('(ii) caps motion tokens <= 200ms and collapses every motion token to 0ms under prefers-reduced-motion', () => {
    const fastMatch = /--dur-fast:\s*(\d+)ms/.exec(lightBlock);
    const baseMatch = /--dur-base:\s*(\d+)ms/.exec(lightBlock);
    expect(Number(fastMatch?.[1])).toBeLessThanOrEqual(200);
    expect(Number(baseMatch?.[1])).toBeLessThanOrEqual(200);

    expect(reducedMotionBlock).toContain('--dur-fast: 0ms;');
    expect(reducedMotionBlock).toContain('--dur-base: 0ms;');
    expect(reducedMotionBlock).toContain('.skeleton-shimmer');
    expect(reducedMotionBlock).toContain('animation: none;');
  });

  it('(iii) enforces zero raw hex/px and zero physical directional classes in governed components', () => {
    const governedFiles = [
      'src/app/[locale]/savant/SavantClient.tsx',
      'src/app/[locale]/verify/VerifyClient.tsx',
      'src/components/Skeletons.tsx',
      'src/components/QuickJumpModal.tsx',
      'src/components/FirstRunInvitation.tsx',
    ];
    const rawHexOrPx = /className=\{?[^}\n]*(?:#[0-9a-fA-F]{3,8}\b|\[[^\]]*\d+px[^\]]*\])/;
    const physicalDir =
      /className=\{?[^}\n]*(?:^|[\s:'"`])(?:[a-z-]+:)*(?:ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|text-left|text-right)(?:-|\b)/;

    for (const rel of governedFiles) {
      const src = readFileSync(join(WEB_ROOT, rel), 'utf8');
      expect(rawHexOrPx.test(src), `${rel} must not contain raw hex or [..px]`).toBe(false);
      expect(physicalDir.test(src), `${rel} must use logical CSS classes instead of physical directions`).toBe(false);
    }
  });

  it('(iv) preserves LTR/RTL locale parity, honest fallback copy, and locale-correct currency/number formatting', () => {
    const en = JSON.parse(readFileSync(join(WEB_ROOT, 'messages/en.json'), 'utf8'));
    const ar = JSON.parse(readFileSync(join(WEB_ROOT, 'messages/ar.json'), 'utf8'));
    const he = JSON.parse(readFileSync(join(WEB_ROOT, 'messages/he.json'), 'utf8'));

    for (const ns of ['savant', 'verify', 'palette', 'onboarding'] as const) {
      const enKeys = Object.keys(en[ns]).sort();
      expect(Object.keys(ar[ns]).sort()).toEqual(enKeys);
      expect(Object.keys(he[ns]).sort()).toEqual(enKeys);
      for (const k of enKeys) {
        for (const [loc, obj] of [
          ['en', en],
          ['ar', ar],
          ['he', he],
        ] as const) {
          const val = String(obj[ns][k]);
          expect(val.trim().length, `${loc}.${ns}.${k} must be non-empty`).toBeGreaterThan(0);
          expect(val, `${loc}.${ns}.${k} must not contain TODO`).not.toMatch(/TODO/i);
        }
      }
    }

    // Honest fallback and provenance strings present in all three locales
    expect(en.savant.coolingDownBanner).toContain('deterministic search active');
    expect(ar.savant.coolingDownBanner.length).toBeGreaterThan(20);
    expect(he.savant.coolingDownBanner.length).toBeGreaterThan(20);

    // Locale-aware formatting produces valid strings across EN, AR, HE
    for (const loc of ['en', 'ar', 'he']) {
      expect(formatCount(2216, loc)).toBeTruthy();
      expect(formatPercent(0.9988, loc, 1)).toBeTruthy();
      expect(formatCostUsd(0.0029, loc)).toBeTruthy();
    }
  });

  it('respects the aria-live budget (polite and assertive never stacked on the same element)', () => {
    for (const rel of [
      'src/app/[locale]/savant/SavantClient.tsx',
      'src/app/[locale]/verify/VerifyClient.tsx',
    ]) {
      const src = readFileSync(join(WEB_ROOT, rel), 'utf8');
      expect(src).toContain('aria-live="polite"');
      expect(src).toContain('aria-live="assertive"');
      // Never stack both on one JSX tag
      expect(/<[^>]*aria-live="polite"[^>]*aria-live="assertive"|<[^>]*aria-live="assertive"[^>]*aria-live="polite"/.test(src)).toBe(false);
    }
  });
});

describe('No emerald brand token left in the UI', () => {
  const UI_DIRS = ['src/app', 'src/components'];

  function uiSources(): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
      }
    };
    for (const dir of UI_DIRS) walk(join(WEB_ROOT, dir));
    return out;
  }

  function accentRgb(block: string): [number, number, number] | undefined {
    const m = /--accent:\s*(\d+)\s+(\d+)\s+(\d+)/.exec(block);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
  }

  it('does not define the removed --brand tokens', () => {
    expect(globalsCss).not.toMatch(/--brand/);
    const tailwind = readFileSync(join(WEB_ROOT, 'tailwind.config.ts'), 'utf8');
    for (const key of ["brand:", "'brand-fg'", "'brand-text'", "'brand-soft'"]) {
      expect(tailwind).not.toContain(key);
    }
  });

  it('does not use brand colour utilities in components or pages', () => {
    const files = uiSources();
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/\b(bg|text|border|ring|from|via|to)-brand/);
      expect(src, file).not.toMatch(/\bbrand-(fg|soft|text)\b/);
    }
  });

  it('keeps the light accent on blue and the dark accent on emerald', () => {
    expect(accentRgb(lightBlock)).toEqual([26, 115, 232]);
    expect(accentRgb(darkBlock)).toEqual([52, 211, 153]);
  });
});
