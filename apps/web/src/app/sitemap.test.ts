import { describe, expect, it } from 'vitest';
import sitemap from './sitemap';

describe('sitemap()', () => {
  it('includes /figures/compare across en, ar, and he with symmetric hreflang alternates', () => {
    const entries = sitemap();
    const compareEntries = entries.filter((e) => e.url.endsWith('/figures/compare'));
    expect(compareEntries.map((e) => new URL(e.url).pathname).sort()).toEqual([
      '/ar/figures/compare',
      '/en/figures/compare',
      '/he/figures/compare',
    ]);

    for (const entry of compareEntries) {
      const langs = entry.alternates?.languages as Record<string, string> | undefined;
      expect(langs?.en).toMatch(/\/en\/figures\/compare$/);
      expect(langs?.ar).toMatch(/\/ar\/figures\/compare$/);
      expect(langs?.he).toMatch(/\/he\/figures\/compare$/);
    }
  });

  it('never emits noindex or internal routes', () => {
    const entries = sitemap();
    const forbidden = ['/admin', '/offline', '/settings', '/embed', '/privacy', '/terms', '/contact', '/support'];
    for (const entry of entries) {
      const pathname = new URL(entry.url).pathname;
      for (const bad of forbidden) {
        expect(pathname, `Sitemap must not include noindex route ${bad}`).not.toContain(bad);
      }
    }
  });
});
