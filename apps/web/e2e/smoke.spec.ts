import { test, expect } from '@playwright/test';

test.describe('Ilm Browser E2E Smoke Suite', () => {
  test('opens Command Palette via Ctrl+K, parses En 10:134 and > deep-read, and respects RTL on /ar & /he', async ({
    page,
  }) => {
    await page.goto('/en', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const input = dialog.getByRole('combobox');
    await input.fill('En 10:134');
    await expect(dialog).toContainText(/Enoch/i);

    await input.fill('> deep-read eastern-enoch "silence"');
    await expect(dialog).toContainText(/silence/i);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // RTL verification on Arabic & Hebrew
    await page.goto('/ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.goto('/he');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('/en/weigh renders categorized presets, Moses preset, and Standard (3) / Deep (5) depth toggle', async ({
    page,
  }) => {
    await page.goto('/en/weigh');
    await expect(page.getByRole('tab', { name: /Figures & Alternate Names/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Moses/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Standard \(3\)/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Deep \(5\)/i })).toBeVisible();
  });

  test('/en/figures/compare renders figure selectors cleanly', async ({ page }) => {
    const stubFigure = (slug: string, name: string) => ({
      slug,
      name,
      basis: { passageKeys: [] },
      corpora: [
        {
          textId: 'quran',
          name: 'Quran',
          direction: 'rtl',
          unit: 'verse',
          mentions: 1,
          forms: [],
          stance: 'attesting',
          sample: [],
        },
      ],
      absent: [],
      totalMentions: 1,
    });
    await page.route('**/api/figures/moses', (route) =>
      route.fulfill({ json: { data: stubFigure('moses', 'Moses') } }),
    );
    await page.route('**/api/figures/abraham', (route) =>
      route.fulfill({ json: { data: stubFigure('abraham', 'Abraham') } }),
    );
    await page.route('**/api/figures', (route) =>
      route.fulfill({ json: { data: { figures: [] } } }),
    );

    await page.goto('/en/figures/compare?a=moses&b=abraham');
    await expect(page.getByLabel(/First figure/i)).toBeVisible();
    await expect(page.getByLabel(/Second figure/i)).toBeVisible();
  });

  test('/en/offline renders Offline Scope Discovery UI cleanly', async ({ page }) => {
    await page.goto('/en/offline');
    await expect(page.getByText(/Available on this device/i)).toBeVisible();
  });

  test('/embed/search serves without Cross-Origin-Embedder-Policy so teacher iframes remain intact', async ({
    request,
  }) => {
    const res = await request.get('/embed/search');
    expect(res.status()).toBe(200);
    expect(res.headers()['cross-origin-embedder-policy']).toBeUndefined();
  });
});
