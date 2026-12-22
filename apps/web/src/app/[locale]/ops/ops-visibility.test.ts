import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(join(process.cwd(), '..', '..', relative), 'utf8');

describe('/ops visibility and privacy', () => {
  it('is noindex, no-store, excluded from sitemap/robots, and rewritten from /ops', () => {
    const nextConfig = read('apps/web/next.config.js');
    expect(nextConfig).toContain("source: '/ops'");
    expect(nextConfig).toContain("source: '/en/ops'");
    expect(nextConfig).toContain("source: '/ar/ops'");
    expect(nextConfig).toContain("source: '/he/ops'");
    expect(nextConfig).toContain("X-Robots-Tag");
    expect(nextConfig).toContain('no-store, max-age=0');

    const robots = read('apps/web/src/app/robots.ts');
    expect(robots).toContain("'/ops'");
    expect(robots).toContain("'/en/ops'");

    const sitemap = read('apps/web/src/app/sitemap.ts');
    expect(sitemap).not.toContain("path: '/ops'");

    const middleware = read('apps/web/src/middleware.ts');
    expect(middleware).toContain("request.nextUrl.pathname === '/ops'");
    expect(middleware).toContain("url.pathname = '/en/ops'");

    const page = read('apps/web/src/app/[locale]/ops/page.tsx');
    expect(page).toContain('robots: { index: false, follow: false }');
    expect(page).toContain("locale !== 'en'");
  });

  it('does not bake ADMIN_TOKEN or read it in the browser bundle', () => {
    const client = read('apps/web/src/app/[locale]/ops/OpsClient.tsx');
    expect(client).not.toContain('ADMIN_TOKEN');
    expect(client).not.toContain('process.env.EDGE_AUTH_SECRET');
  });
});