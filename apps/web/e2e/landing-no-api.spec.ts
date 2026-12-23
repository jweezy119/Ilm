import { expect, test } from '@playwright/test';

test('landing makes no per-visitor API requests on the initial render', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) apiRequests.push(request.url());
  });

  await page.goto('/en');
  await page.waitForLoadState('networkidle');

  expect(apiRequests).toEqual([]);
});

for (const locale of ['en', 'ar', 'he'] as const) {
  test(`/${locale} carries a 60-second HTML cache window`, async ({ page }) => {
    const response = await page.request.get(`/${locale}`);
    expect(response.status()).toBe(200);
    const cacheControl = response.headers()['cache-control'] ?? '';
    expect(cacheControl).toContain('s-maxage=60');
    expect(cacheControl).toContain('stale-while-revalidate=60');
    expect(cacheControl).not.toContain('31536000');
  });
}
