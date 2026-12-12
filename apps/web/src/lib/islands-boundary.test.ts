import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = join(__dirname, '..', '..');
const REPO_ROOT = join(WEB_ROOT, '..', '..');

describe('Islands architecture & bundle boundaries', () => {
  it('keeps high-traffic route entrypoints as Server Component shells (no "use client")', () => {
    const serverShells = [
      'src/app/[locale]/page.tsx',
      'src/app/[locale]/settings/page.tsx',
      'src/app/[locale]/verify/page.tsx',
      'src/app/[locale]/savant/page.tsx',
    ];

    for (const rel of serverShells) {
      const src = readFileSync(join(WEB_ROOT, rel), 'utf8').trimStart();
      expect(src.startsWith("'use client'") || src.startsWith('"use client"'), `${rel} must be a Server Component shell`).toBe(false);
      expect(src).toContain('generateStaticParams');
      expect(src).toContain('setRequestLocale');
    }
  });

  it('lazy-loads QuickJumpModal in Shell.tsx and avoids static quick-jump parser import', () => {
    const shell = readFileSync(join(WEB_ROOT, 'src/components/Shell.tsx'), 'utf8');
    expect(shell).toContain("import dynamic from 'next/dynamic'");
    expect(shell).toContain("import('./QuickJumpModal')");
    expect(shell).toContain('ssr: false');
    expect(shell).not.toContain("from '@/lib/quick-jump'");
    expect(shell).toContain("from '@/lib/shortcut'");
  });

  it('ships the per-route performance budget CI script', () => {
    const scriptPath = join(REPO_ROOT, 'scripts/check-bundle-budgets.mjs');
    expect(existsSync(scriptPath)).toBe(true);
    const src = readFileSync(scriptPath, 'utf8');
    expect(src).toContain('ROUTE_BUDGET_KB = 80');
    expect(src).toContain('TOTAL_BUDGET_KB = 200');
  });
});
