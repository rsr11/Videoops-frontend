import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
});

test('breakpoints, preview and FAQ fit without horizontal scrolling', async ({ page }) => {
  for (const width of [320, 360, 390, 430, 600, 730, 731, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.locator('.mobile-formats')).toBeVisible({ visible: width <= 730 });
  }
  const faq = page.locator('details').nth(1);
  await faq.locator('summary').click();
  await expect(faq.locator('p')).toBeVisible();
});

test('formats share one player, track and mute control', async ({ page }) => {
  const v = page.locator('.gallery video');
  await expect.poll(() => v.evaluate((n) => (n as HTMLVideoElement).readyState)).toBeGreaterThan(1);
  const canvas = page.locator('canvas').first();
  const pixels = () =>
    canvas.evaluate((c) =>
      (c as HTMLCanvasElement).getContext('2d')!.getImageData(40, 40, 1, 1).data.join(','),
    );
  await expect.poll(pixels).not.toBe('0,0,0,0');
  const first = await pixels();
  await page.getByRole('button', { name: 'Play demo' }).click();
  await expect
    .poll(() => v.evaluate((n) => (n as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.1);
  await page.getByRole('button', { name: 'Pause demo' }).click();
  await page.getByRole('button', { name: 'Unmute' }).click();
  await expect(v).toHaveJSProperty('muted', false);
  await page.getByRole('slider').evaluate((el: HTMLInputElement) => {
    el.value = '4';
    el.dispatchEvent(new Event('input'));
  });
  await expect.poll(pixels).not.toBe(first);
  await page.locator('.gallery .choice').nth(1).click();
  await expect(page.locator('.gallery .shade')).toHaveAttribute('style', /56.25%/);
  await expect(page.locator('.gallery .choice').nth(1)).toHaveAttribute('aria-pressed', 'true');
});

test('mobile navigation, crop picker and signup alternative', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Formats' }).click();
  await expect(page.locator('nav')).toBeHidden();
  await page.locator('.mobile-formats button').first().click();
  await expect(page.locator('.shade')).toHaveAttribute('style', /100%/);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Try the preview' }).click();
  await expect(page.getByRole('dialog')).toContainText('1280 × 720');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('preview local MP4, reject bad files and release the blob on close', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Try square' }).click();
  const file = page.locator('input[type=file]');
  await file.setInputFiles({ name: 'empty.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('alert')).toContainText('non-empty');
  await file.setInputFiles({
    name: 'bad.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('bad video'),
  });
  await expect(page.getByRole('alert')).toContainText('couldn’t play');
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith('http')) sent.push(r.url());
  });
  await file.setInputFiles('public/media/demo.mp4');
  const video = page.locator('dialog video');
  await expect(video).toHaveJSProperty('videoWidth', 1280);
  // How wide the crop box is, compared with the whole frame.
  const share = () =>
    page
      .locator('dialog .box')
      .evaluate(
        (el) => el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width,
      );
  await expect.poll(share).toBeCloseTo(0.5625, 2);
  await page.locator('.local-buttons button').last().click();
  await expect.poll(share).toBeCloseTo(81 / 256, 2);
  const url = await video.getAttribute('src');
  expect(url).toMatch(/^blob:/);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(video).toHaveCount(0);
  expect(
    await page.evaluate(
      async (u) =>
        fetch(u!)
          .then(() => true)
          .catch(() => false),
      url,
    ),
  ).toBe(false);
  expect(sent).toEqual([]);
});

test('laptop player controls are above the fold', async ({ page }) => {
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    const bottom = await page
      .locator('.player')
      .evaluate((el) => el.getBoundingClientRect().bottom);
    expect(bottom, width.toString()).toBeLessThanOrEqual(height);
  }
});

test('visitors can move the crop in the preview without signing in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Try square' }).click();
  const dialog = page.getByRole('dialog');
  const file = page.locator('input[type=file]');
  await file.setInputFiles('public/media/demo.mp4');
  const box = dialog.locator('.box');
  const slider = dialog.getByRole('slider', { name: 'Crop position, left to right' });
  await expect(slider).toHaveValue('50');

  // Drag the square crop all the way to the left.
  await box.scrollIntoViewIfNeeded();
  const at = (await box.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(0, at.y + at.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(slider).toHaveValue('0');
  const offset = () =>
    box.evaluate(
      (el) => el.getBoundingClientRect().left - el.parentElement!.getBoundingClientRect().left,
    );
  await expect.poll(offset).toBeCloseTo(0, 0);

  // Each format keeps its own position.
  await dialog.getByRole('button', { name: 'Vertical' }).click();
  await expect(slider).toHaveValue('50');
  await slider.press('End');
  await expect(slider).toHaveValue('100');
  await dialog.getByRole('button', { name: 'Square' }).click();
  await expect(slider).toHaveValue('0');

  // A landscape video in the landscape format has nothing to crop.
  await dialog.getByRole('button', { name: 'Landscape' }).click();
  await expect(dialog).toContainText('nothing is cropped');
  await expect(box).toHaveCount(0);

  // The dialog doesn't scroll sideways on a phone, and a new video starts at the center.
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Square' }).click();
  await file.setInputFiles('public/media/demo.mp4');
  await expect(slider).toHaveValue('50');
});
