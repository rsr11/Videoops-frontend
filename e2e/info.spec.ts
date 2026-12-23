import { expect, test, type Page } from '@playwright/test';

const email = 'rajeshwar.singh45411@gmail.com';
const footer = (page: Page) => page.locator('vo-site-footer');

test('footer links open Privacy, Terms and Contact pages at the top', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));

  await footer(page).getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page).toHaveTitle('Privacy policy — VideoOps');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy policy.');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(footer(page).getByRole('link', { name: 'Privacy' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await footer(page).getByRole('link', { name: 'Terms' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page).toHaveTitle('Terms of use — VideoOps');

  await footer(page).getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(/\/contact$/);
  await expect(page).toHaveTitle('Contact — VideoOps');

  await page.goBack();
  await expect(page).toHaveURL(/\/terms$/);
  await footer(page).getByRole('link', { name: 'VideoOps' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('One video.');
});

test('the contents list jumps to a section and keeps the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/privacy');
  await page
    .getByRole('navigation', { name: 'On this page' })
    .getByRole('link', { name: 'How long we keep it' })
    .click();
  await expect(page).toHaveURL(/\/privacy#keep$/);
  await expect(page.locator('#keep')).toBeInViewport();
  await expect(page.locator('#keep')).toContainText('5 minutes');
});

test('privacy and terms name the owner and give the contact email', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    await page.goto(path);
    await expect(page.getByText('Rajeshwar Singh').first()).toBeVisible();
    const link = page.getByRole('link', { name: email }).first();
    await expect(link).toHaveAttribute('href', new RegExp('^mailto:' + email + '\\?subject='));
    await expect(page.getByText(/Last updated 23 December 2026/)).toBeVisible();
  }
});

test('contact page: email links per topic and copy address', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/contact');
  await expect(page.getByRole('link', { name: email })).toHaveAttribute(
    'href',
    `mailto:${email}?subject=VideoOps%3A%20Hello`,
  );
  await expect(page.getByRole('link', { name: 'Email us: Privacy and your data' })).toHaveAttribute(
    'href',
    `mailto:${email}?subject=VideoOps%3A%20Privacy%20request`,
  );
  await expect(page.getByRole('link', { name: /^Email us:/ })).toHaveCount(3);
  await page.getByRole('button', { name: 'Copy address' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(email);
});

test('signed-out header links to sign-in, and the pages fit every width', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('link', { name: 'Get started' })).toHaveAttribute(
    'href',
    '/?next=dashboard',
  );
  for (const path of ['/privacy', '/terms', '/contact']) {
    await page.goto(path);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(width);
    }
  }
});

test('the old pop-ups are gone: footer items are links, not buttons', async ({ page }) => {
  await page.goto('/');
  await expect(footer(page).getByRole('button')).toHaveCount(0);
  await expect(footer(page).getByRole('link')).toHaveCount(4);
});
