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

const localeCopy = {
  ar: { expected: '62,154 آية عبر 6 تقاليد', forbidden: '11 تقاليد' },
  he: { expected: '62,154 קטעים ב-6 מסורות', forbidden: '11 מסורות' },
} as const;

for (const [locale, copy] of Object.entries(localeCopy)) {
  test(`/${locale} landing copy distinguishes texts from traditions`, async ({ page }) => {
    const response = await page.goto(`/${locale}`);
    expect(response?.status()).toBe(200);

    const html = await page.content();
    expect(html).toContain(copy.expected);
    expect(html).not.toContain(copy.forbidden);
  });
}

const localizedMeta = {
  en: { developers: 'shared figures', ask: 'primary-source citations' },
  ar: { developers: 'مقطعًا مقدسًا', ask: 'مقاطع موزونة' },
  he: { developers: 'פסוקים קדושים', ask: 'מקורות ראשוניים' },
} as const;

for (const locale of ['en', 'ar', 'he'] as const) {
  for (const path of ['developers', 'ask'] as const) {
    test(`/${locale}/${path} metadata is localized`, async ({ page }) => {
      const response = await page.goto(`/${locale}/${path}`);
      expect(response?.status()).toBe(200);

      const html = await page.content();
      expect(html).toContain(localizedMeta[locale][path]);
      if (locale !== 'en') {
        expect(html).not.toContain(
          path === 'developers' ? 'Query 62,154 sacred passages' : 'Compare how all'
        );
      }
    });
  }
}

test('Hebrew verify metadata uses 6 traditions', async ({ page }) => {
  const response = await page.goto('/he/verify');
  expect(response?.status()).toBe(200);

  const html = await page.content();
  expect(html).toContain('ב-6 מסורות');
  expect(html).not.toContain('ב-11 מסורות');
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
