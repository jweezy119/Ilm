import { test, expect } from '@playwright/test';

const MOCK_LICENSES = {
  success: true,
  data: {
    licenses: [
      {
        id: 'lic-e2e-1',
        keyPrefix: 'ilm_dev_e2e',
        tier: 'developer',
        email: 'operator@example.test',
        status: 'active',
        requestsUsed: 42,
        dailyQuota: 10000,
        rateLimitPerMin: 1200,
        createdAt: '2026-12-01T00:00:00.000Z',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
    ],
  },
};

const MOCK_USAGE = {
  success: true,
  data: {
    days: 7,
    rows: [
      {
        day: '2026-12-13',
        tool: 'ilm_search_passages',
        calls: 19,
        errors: 0,
        keyPrefix: 'ilm_dev_e2e',
        tier: 'developer',
        email: 'operator@example.test',
        dailyQuota: 10000,
      },
    ],
  },
};

const MOCK_OBSERVABILITY = {
  success: true,
  data: {
    uptimeSeconds: 7325,
    savant: {
      totalCalls: 10,
      totalCostUsd: 0.0425,
      overallCacheHitRatio: 0.62,
      fallbacks: {
        none: 9,
        rate_limit: 0,
        budget: 1,
        timeout: 0,
        circuit_open: 0,
        unavailable: 0,
        error: 0,
      },
      byScope: [
        {
          scope: 'eastern-enoch',
          calls: 10,
          savantCalls: 9,
          derivedCalls: 1,
          cachedResponses: 4,
          inputTokens: 50000,
          cachedInputTokens: 31000,
          cacheHitRatio: 0.62,
          lastCacheHitRatio: 0.65,
          totalCostUsd: 0.0425,
          avgCostUsd: 0.00425,
          p50Ms: 420,
          p95Ms: 1120,
          fallbacks: {
            none: 9,
            rate_limit: 0,
            budget: 1,
            timeout: 0,
            circuit_open: 0,
            unavailable: 0,
            error: 0,
          },
        },
      ],
    },
    rateLimits: {
      totalHits: 2,
      byRoute: [{ route: '/api/search', hits: 2 }],
    },
    endpoints: [
      { route: '/api/search', calls: 120, errors: 1, errorRate: 0.0083, p50Ms: 45, p95Ms: 180 },
      { route: '/api/weigh', calls: 25, errors: 2, errorRate: 0.08, p50Ms: 650, p95Ms: 2450 },
    ],
  },
};

test.describe('Admin Operator Console — Licensing & Observability', () => {
  test('unlocks with token, switches to Observability tab, displays alerts, sorts endpoints, and toggles auto-refresh', async ({
    page,
  }) => {
    let unlocked = false;
    await page.route('**/api/admin/login', (route) => {
      unlocked = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });
    await page.route('**/api/admin/licenses', (route) => {
      if (!unlocked) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Admin authentication required' },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_LICENSES) });
    });
    await page.route('**/api/admin/mcp-usage*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_USAGE) })
    );
    await page.route('**/api/admin/observability', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_OBSERVABILITY) })
    );

    await page.goto('/en/admin');
    await expect(page.getByRole('heading', { name: /Operator console/i })).toBeVisible();

    await page.getByLabel('Admin token').fill('e2e-test-token');
    await page.getByRole('button', { name: /Unlock/i }).click();

    // Licensing tab is active by default
    await expect(page.getByText('ilm_dev_e2e…').first()).toBeVisible();
    const obsTab = page.getByRole('tab', { name: /Observability/i });
    await expect(obsTab).toBeVisible();

    // Switch to Observability tab
    await obsTab.click();
    await expect(obsTab).toHaveAttribute('aria-selected', 'true');

    // Verify KPI cards & threshold alerts
    await expect(page.getByText('2h 2m')).toBeVisible();
    await expect(page.getByText('Savant cache hit < 70%')).toBeVisible();
    await expect(page.getByText('429 rate limits active')).toBeVisible();
    await expect(page.getByText('eastern-enoch')).toBeVisible();

    // Verify endpoint sorting (default: calls -> /api/search first; p95 -> /api/weigh first)
    const firstRouteBefore = page.locator('table').last().locator('tbody tr').first().locator('td').first();
    await expect(firstRouteBefore).toHaveText('/api/search');

    await page.getByRole('button', { name: 'p95', exact: true }).click();
    await expect(firstRouteBefore).toHaveText('/api/weigh');

    // Toggle auto-refresh
    const autoRefreshBtn = page.getByRole('button', { name: /Auto-refresh/i });
    await expect(autoRefreshBtn).toHaveAttribute('aria-pressed', 'false');
    await autoRefreshBtn.click();
    await expect(autoRefreshBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(autoRefreshBtn).toContainText('15s');
  });

  test('/ar/admin renders in RTL', async ({ page }) => {
    await page.goto('/ar/admin');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});
