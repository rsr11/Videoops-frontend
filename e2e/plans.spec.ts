import { expect, test, type BrowserContext } from '@playwright/test';

const email = 'rajeshwar.singh45411@gmail.com';

// Starts signed in: the app sees the session hint and refreshes.
async function signedIn(context: BrowserContext) {
  const user = { email: 'demo@example.test', userId: 'u1', createdAt: '2026-01-01T00:00:00Z' };
  await context.addInitScript(() => localStorage.setItem('videoops.session.v1', 'active'));
  await context.route('**/api/v1/workspace/**', (route) => route.fulfill({ status: 503 }));
  await context.route('**/api/v1/auth/**', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/me')
        ? user
        : { accessToken: 'token', tokenType: 'Bearer', expiresIn: 900, user },
    }),
  );
}

test('the landing page says it is a beta and leads to the plans', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header .beta')).toHaveText('Beta');
  await page.getByRole('link', { name: 'Free during the beta.' }).click();
  await expect(page).toHaveURL(/\/plans$/);
  await expect(page).toHaveTitle('Plans — VideoOps');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Free during the beta.');

  const free = page.getByRole('listitem').filter({ hasText: 'Available now' });
  await expect(free).toContainText('5 conversions a day, 30 a month');
  await expect(free.getByRole('link', { name: 'Join the beta' })).toHaveAttribute(
    'href',
    '/?next=dashboard',
  );
  // Planned plans can't be chosen yet.
  for (const name of ['Pro', 'Agency']) {
    const card = page.locator('.plans > li', { has: page.getByRole('heading', { name }) });
    await expect(card).toContainText('Not available yet');
    await expect(card.getByRole('link')).toHaveCount(0);
  }
});

test('feedback opens a Gmail message with the questions filled in', async ({ page }) => {
  await page.goto('/plans#feedback');
  const link = page.getByRole('link', { name: 'Write feedback in Gmail' });
  await expect(link).toBeInViewport();
  const url = new URL((await link.getAttribute('href'))!);
  expect(url.origin + url.pathname).toBe('https://mail.google.com/mail/');
  expect(url.searchParams.get('to')).toBe(email);
  expect(url.searchParams.get('su')).toBe('VideoOps: Beta feedback');
  expect(url.searchParams.get('body')).toContain('Which device and browser did you use?');
  await expect(link).toHaveAttribute('rel', 'noopener');
  await expect(page.getByRole('link', { name: 'Use another email app' })).toHaveAttribute(
    'href',
    new RegExp('^mailto:' + email + '\\?subject=VideoOps%3A%20Beta%20feedback&body=What'),
  );
});

test('the workspace asks testers for feedback', async ({ page, context }) => {
  await signedIn(context);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Tell us what to improve' }).click();
  await expect(page).toHaveURL(/\/plans#feedback$/);
  await expect(page.locator('#feedback')).toBeInViewport();
  await expect(page.locator('.plans').getByRole('link', { name: 'Open dashboard' })).toBeVisible();
});

test('the plans page fits every width', async ({ page }) => {
  await page.goto('/plans');
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
