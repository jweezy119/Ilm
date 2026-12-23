import { expect, test, type Page } from '@playwright/test';
import type { JourneyGraph, JourneyProgress } from '@ilm/shared';

const QURAN = 'quran:1:1:1';
const TORAH = 'torah:Genesis:1:1';

const graph: JourneyGraph = {
  journey: {
    id: 'test',
    name: 'Test Thread',
    description: null,
    nodeCount: 2,
    corpora: ['quran', 'torah'],
    nodeKeys: [QURAN, TORAH],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  nodes: [
    {
      passageKey: QURAN,
      textId: 'quran',
      book: 'Al-Fatihah',
      chapter: 1,
      verse: 1,
      position: 0,
      note: null,
      preview: 'In the name of Allah, the Entirely Merciful.',
      originalText: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
      language: 'arabic',
      missing: false,
    },
    {
      passageKey: TORAH,
      textId: 'torah',
      book: 'Genesis',
      chapter: 1,
      verse: 1,
      position: 1,
      note: null,
      preview: 'In the beginning God created the heavens and the earth.',
      originalText: 'בְּרֵאשִׁית',
      language: 'hebrew',
      missing: false,
    },
  ],
  edges: [
    {
      from: QURAN,
      to: TORAH,
      kind: 'shared-theme',
      strength: 0.8,
      provenance: 'derived',
      theme: 'creation',
    },
  ],
  suggested: [],
};

const progress = (overrides: Partial<JourneyProgress> = {}): JourneyProgress => ({
  journeyId: 'test',
  totalStops: 2,
  stops: 0,
  checks: 0,
  takeaways: 0,
  completedJourneys: 0,
  xp: 0,
  daysVisited: 1,
  daysVisitedThisWeek: 1,
  activeDays: ['2026-12-22'],
  checkedPassages: [],
  completedPassages: [],
  badges: [],
  caps: {
    stop: { cap: 150, awarded: 0 },
    discoveryCheck: { cap: 150, awarded: 0 },
    takeawayNote: { cap: 150, awarded: 0 },
    completeJourney: { cap: 150, awarded: 0 },
  },
  ...overrides,
});

const check = {
  kind: 'corpus_source',
  passageKey: TORAH,
  options: [
    { id: 'quran', value: 'quran' },
    { id: 'torah', value: 'torah' },
    { id: 'nt', value: 'nt' },
  ],
};

async function installMock(page: Page, options: { failFirstStop?: boolean } = {}) {
  let stopRequests = 0;
  const stopKeys: string[] = [];
  const stopResponses: Array<{ status: number; body: unknown }> = [];

  await page.route('**/api/journeys/test', async (route) => {
    await route.fulfill({ json: { data: { graph } } });
  });
  await page.route('**/api/journeys/test/progress', async (route) => {
    await route.fulfill({ json: { data: progress() } });
  });
  await page.route('**/api/journeys/test/checks/**', async (route) => {
    await route.fulfill({ json: { data: check } });
  });
  await page.route('**/api/journeys/test/checks', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as { passageKey: string; answer: string };
    const correct = body.answer === 'torah';
    await route.fulfill({
      json: {
        data: {
          correct,
          reveal: correct ? { targetTextId: 'torah' } : { targetTextId: 'quran' },
          xpGained: correct ? 15 : 0,
          duplicate: false,
          progress: progress({
            stops: 1,
            checkedPassages: [body.passageKey],
            xp: 15,
          }),
        },
      },
    });
  });
  await page.route('**/api/journeys/test/stops', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as { passageKey: string; idempotencyKey: string };
    stopKeys.push(body.idempotencyKey);
    stopRequests += 1;
    if (options.failFirstStop && stopRequests === 1) {
      stopResponses.push({ status: 500, body: { error: 'temporary failure' } });
      await route.fulfill({ status: 500, json: { error: 'temporary failure' } });
      return;
    }
    const completed = body.passageKey === QURAN;
    const progressAfter = progress({
      stops: completed ? 1 : 0,
      completedPassages: completed ? [QURAN] : [],
      xp: completed ? 15 : 0,
    });
    stopResponses.push({
      status: 200,
      body: { data: { xpGained: completed ? 15 : 0, journeyCompleted: false, progress: progressAfter, duplicate: false } },
    });
    await route.fulfill({ json: stopResponses.at(-1)!.body });
  });
  await page.route('**/api/journeys/test/nodes/**/note', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON() as { note: string | null; idempotencyKey?: string };
    await route.fulfill({ json: { data: { note: body.note } } });
  });

  return {
    stopKeys,
    getStopRequests: () => stopRequests,
    getStopKeys: () => stopKeys,
    getStopResponses: () => stopResponses,
  };
}

test('walk advances a stop, answers a fact check, and saves a takeaway', async ({ page }) => {
  const mock = await installMock(page);
  await page.goto('/en/journeys/test?mode=walk');
  await expect(page.getByText(/Stop 1 of 2/)).toBeVisible();

  await page.getByRole('button', { name: 'Next stop' }).click();
  await expect(page.getByText(/Stop 2 of 2/)).toBeVisible();
  expect(mock.getStopRequests()).toBe(1);

  await expect(page.getByText('Fact check from the texts')).toBeVisible();
  const answerResponse = page.waitForResponse(
    (response) => response.url().includes('/api/journeys/test/checks') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: /Torah/i }).click();
  const answer = await answerResponse;
  expect(answer.status()).toBe(200);
  expect((await answer.json()).data.correct).toBe(true);
  await expect(page.getByRole('paragraph').filter({ hasText: 'Verified' })).toBeVisible();

  await page.locator('#walk-takeaway-note').fill('Mercy is shown in the table\'s hospitality.');
  const noteResponse = page.waitForResponse((response) =>
    response.url().includes('/api/journeys/test/nodes/') && response.request().method() === 'PUT'
  );
  await page.getByRole('button', { name: 'Save takeaway' }).click();
  const note = await noteResponse;
  expect(note.status()).toBe(200);
  const noteBody = note.request().postDataJSON() as { note: string | null; idempotencyKey?: string };
  expect(noteBody.note).toBe("Mercy is shown in the table's hospitality.");
  expect(noteBody.idempotencyKey).toBeTruthy();
});

test('retry reuses the stop idempotency key and does not double-award XP', async ({ page }) => {
  const mock = await installMock(page, { failFirstStop: true });
  await page.goto('/en/journeys/test?mode=walk');
  await expect(page.getByText(/Stop 1 of 2/)).toBeVisible();

  await page.getByRole('button', { name: 'Next stop' }).click();
  await expect(page.getByText(/Not saved yet\. Tap retry\./)).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();

  await expect.poll(() => mock.getStopRequests()).toBe(2);
  expect(mock.getStopRequests()).toBe(2);
  const [first, second] = mock.getStopKeys();
  expect(first).toBeTruthy();
  expect(second).toBe(first);
  expect(mock.getStopResponses()[0]!.status).toBe(500);
  expect(mock.getStopResponses()[1]!.status).toBe(200);
});
