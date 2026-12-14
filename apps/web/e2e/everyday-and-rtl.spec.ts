import { test, expect } from '@playwright/test';

test.describe('Everyday Metrics Reading Lenses & RTL Parity', () => {
  test('/en/settings renders all 5 Reading Lenses and updates active lens state', async ({ page }) => {
    await page.goto('/en/settings');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    const lensGroup = page.getByRole('group', { name: /Reading lenses/i });
    await expect(lensGroup).toBeVisible();

    const expectedLenses = [
      'Balanced',
      'Word & Root Study',
      'Stories & Figures',
      'Themes & Teachings',
      'Historical Context',
    ];
    for (const label of expectedLenses) {
      await expect(lensGroup.getByRole('button', { name: label })).toBeVisible();
    }

    const linguisticBtn = lensGroup.getByRole('button', { name: 'Word & Root Study' });
    await linguisticBtn.click();
    await expect(linguisticBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByText(/See how the same concept appears across languages, roots, and shared vocabulary/i)
    ).toBeVisible();
    await expect(page.getByText(/Current weight balance/i)).toBeVisible();
  });

  const rtlRoutes = [
    '/ar/settings',
    '/he/settings',
    '/ar/weigh',
    '/he/weigh',
    '/ar/figures/compare?a=moses&b=abraham',
    '/he/figures/compare?a=moses&b=abraham',
  ];

  for (const route of rtlRoutes) {
    test(`${route} renders in RTL with zero horizontal overflow`, async ({ page }) => {
      await page.goto(route);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(2);
    });
  }
});
