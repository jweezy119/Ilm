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

test('landing copy distinguishes 11 texts from 6 traditions', async ({ page }) => {
  const response = await page.goto('/en');
  expect(response?.status()).toBe(200);

  const html = await page.content();
  expect(html).toContain('11 texts in 6 traditions');
  expect(html).not.toContain('eleven traditions');
  expect(html).not.toContain('11 traditions');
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
