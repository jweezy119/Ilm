import { test, expect } from '@playwright/test';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

test.describe('Signature OG Share Card Routes', () => {
  const ogRoutes = [
    '/og/ask?q=forgiveness',
    '/og/weigh?q=forgiveness',
    '/og/passage?key=quran:2:1:255',
  ];

  for (const route of ogRoutes) {
    test(`${route} returns 200 image/png with valid PNG signature and Cache-Control`, async ({ request }) => {
      const res = await request.get(route);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
      expect(res.headers()['cache-control']).toBeTruthy();

      const body = await res.body();
      expect(body.length).toBeGreaterThan(500);
      expect(body.subarray(0, 4).equals(PNG_MAGIC)).toBe(true);
    });
  }
});
