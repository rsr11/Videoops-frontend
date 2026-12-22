import { expect, test, type Page } from '@playwright/test';

const toggle = (page: Page, to: 'light' | 'dark') =>
  page.getByRole('button', { name: `Switch to ${to} theme` });
const paper = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
const saved = (page: Page) => page.evaluate(() => localStorage.getItem('videoops.theme'));
const LIGHT = 'rgb(252, 249, 245)';
const DARK = 'rgb(19, 19, 18)';

test('the theme follows the device until the visitor switches', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect.poll(() => paper(page)).toBe(DARK);
  await expect(toggle(page, 'light')).toBeVisible();
  expect(await saved(page)).toBeNull();

  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => paper(page)).toBe(LIGHT);
  await expect(toggle(page, 'dark')).toBeVisible();
});

test('a chosen theme survives reloads and reaches every page and tab', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'light' });
  await other.goto('/contact');

  await toggle(page, 'dark').click();
  await expect.poll(() => paper(page)).toBe(DARK);
  await expect.poll(() => paper(other)).toBe(DARK);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#131312');

  await page.goto('/privacy');
  await expect.poll(() => paper(page)).toBe(DARK);

  // Back to the device's own theme: the saved choice is dropped.
  await toggle(page, 'light').click();
  await expect.poll(() => paper(page)).toBe(LIGHT);
  expect(await saved(page)).toBeNull();
});

test('a saved theme is applied before the app starts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('videoops.theme', 'dark'));
  await page.route('**/main*.js', (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('vo-root > *')).toHaveCount(0); // The app really didn't start.
});

test('the header stays on top and never covers what a link jumps to', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const header = page.locator('header').first();
  const top = (selector: string) =>
    page.locator(selector).evaluate((node) => node.getBoundingClientRect().top);

  await page.goto('/privacy');
  await page.getByRole('link', { name: 'How long we keep it' }).click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500);
  await expect(header).toBeInViewport({ ratio: 1 });
  const height = (await header.boundingBox())!.height;
  await expect.poll(() => top('#keep')).toBeGreaterThanOrEqual(height);
  await expect.poll(() => top('#keep')).toBeLessThan(200);

  await page.goto('/');
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect.poll(() => top('#how')).toBeLessThan(200);
  await expect.poll(() => top('#how')).toBeGreaterThanOrEqual(height);
  await page.locator('header .brand').click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('the phone menu opens fully below the sticky header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => scrollTo(0, 900));
  await page.getByRole('button', { name: 'Menu' }).click();
  for (const name of ['How it works', 'Formats', 'Studio', 'FAQ']) {
    const link = page.locator('nav').getByRole('link', { name });
    await expect(link).toBeInViewport({ ratio: 1 });
    // A trial click fails if something covers or clips the link.
    await link.click({ trial: true });
  }
});
