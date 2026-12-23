import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Layout checks for signed-in pages on phones. dashboard.spec.ts covers how they work.
const user = {
  email: 'a.fairly.long.address@example.test',
  userId: 'a5b92b13-5911-498b-b529-a8506dd0f970',
  createdAt: '2026-01-01T00:00:00Z',
};
const job = (n: number, status: string) => ({
  jobId: `a5b92b13-0000-4000-8000-00000000000${n}`,
  preset: 'VERTICAL',
  status,
  dispatchStatus: 'SENT',
  processingAttempts: 1,
  createdAt: '2026-12-19T09:30:00Z',
  updatedAt: '2026-12-19T09:31:00Z',
  sourceSizeBytes: 5 * 1024 * 1024,
  outputSizeBytes: status === 'COMPLETED' ? 2 * 1024 * 1024 : null,
  outputReady: status === 'COMPLETED',
  sourceFileName: 'a-long-product-video-name-for-the-summer-sale.mp4',
  failureReason:
    status === 'FAILED'
      ? 'This video couldn’t be read. Check that it’s a valid MP4 file with a video track.'
      : null,
  expiresAt: '2099-12-26T09:31:00Z',
});
const usage = {
  utcDay: '2026-12-19',
  jobsToday: 2,
  jobsThisMonth: 7,
  activeJobs: 0,
  uploadsToday: 2,
  reservedUploadBytesToday: 10 * 1024 * 1024,
  dailyJobLimit: 10,
  monthlyJobLimit: 100,
  activeJobLimit: 3,
  dailyUploadLimit: 10,
  dailyUploadByteLimit: 524288000,
  plan: 'FREE',
  maxVideoSeconds: 120,
  maxUploadBytes: 100 * 1024 * 1024,
  retentionDays: 7,
  paused: false,
};

// Starts signed in: the app sees the session hint and refreshes.
async function signedIn(context: BrowserContext) {
  await context.addInitScript(() => localStorage.setItem('videoops.session.v1', 'active'));
  await context.route('**/api/v1/auth/**', (route) =>
    route.request().url().endsWith('/me')
      ? route.fulfill({ json: user })
      : route.fulfill({
          json: { accessToken: 'token', tokenType: 'Bearer', expiresIn: 900, user },
        }),
  );
  await context.route('**/api/v1/workspace/**', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/usage')
        ? usage
        : {
            items: [job(1, 'COMPLETED'), job(2, 'FAILED'), job(3, 'COMPLETED')],
            page: 0,
            size: 10,
            hasNext: false,
          },
    }),
  );
}
const newVideo = (page: Page) => page.getByRole('button', { name: 'New video' });

test('signed-in pages fit small phones', async ({ page, context }) => {
  await signedIn(context);
  for (const path of ['/', '/dashboard', '/dashboard/jobs', '/dashboard/account', '/privacy']) {
    await page.goto(path);
    await expect(page.getByRole('button', { name: /^Switch to/ })).toBeVisible();
    if (/dashboard$|jobs$/.test(path)) await expect(page.locator('.jobs li')).toHaveCount(3);
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 760 });
      const size = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(size, `${path} at ${width}px`).toBe(width);
    }
  }
});

test('"New video" floats, stays off the footer and opens the form in view', async ({
  page,
  context,
}) => {
  await signedIn(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  await expect(page.locator('.jobs li')).toHaveCount(3);
  await expect(newVideo(page)).toHaveCount(1);
  await expect(newVideo(page)).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const footer = page.locator('vo-site-footer');
  await expect(footer).toBeInViewport();
  const button = (await newVideo(page).boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual((await footer.boundingBox())!.y);

  await newVideo(page).click();
  await expect(page.getByRole('heading', { name: 'New export' })).toBeInViewport({ ratio: 1 });
  await expect(newVideo(page)).toHaveCount(0);
});

test('the workspace tabs stay on screen while scrolling', async ({ page, context }) => {
  await signedIn(context);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/dashboard');
  await expect(page.locator('.jobs li')).toHaveCount(3);
  await page.evaluate(() => scrollTo(0, 500));
  await expect(page.getByRole('link', { name: 'Jobs', exact: true })).toBeInViewport({ ratio: 1 });
});
