import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

const user = { email: 'demo@example.test', userId: 'u1', createdAt: '2026-01-01T00:00:00Z' };
const usage = {
  jobsToday: 0,
  dailyJobLimit: 10,
  jobsThisMonth: 0,
  monthlyJobLimit: 100,
  activeJobs: 0,
  activeJobLimit: 10,
  uploadsToday: 0,
  dailyUploadLimit: 10,
  reservedUploadBytesToday: 0,
  dailyUploadByteLimit: 524288000,
};

// Signed in, with an API that records the jobs it is asked for.
async function setup(context: BrowserContext) {
  const state = {
    created: [] as { objectKey: string; preset: string; cropPosition?: number }[],
    uploads: 0,
    accept: 99, // Jobs accepted before the daily limit is reached.
  };
  await context.addInitScript(() => {
    localStorage.setItem('videoops.session.v1', 'active');
    // Counts object URLs that haven't been released.
    const live = new Set<string>();
    const { createObjectURL, revokeObjectURL } = URL;
    URL.createObjectURL = (file: Blob) => {
      const url = createObjectURL.call(URL, file);
      live.add(url);
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      live.delete(url);
      revokeObjectURL.call(URL, url);
    };
    Object.assign(window, { liveUrls: () => live.size });
  });
  await context.route('**/api/v1/auth/**', (route) =>
    route.request().url().endsWith('/logout')
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          json: route.request().url().endsWith('/me')
            ? user
            : { accessToken: 'token', tokenType: 'Bearer', expiresIn: 900, user },
        }),
  );
  await context.route('https://videoops-test.s3.amazonaws.com/**', (route) =>
    route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }),
  );
  await context.route('**/api/v1/workspace/**', (route) => {
    const request = route.request();
    if (request.method() === 'GET')
      return route.fulfill({
        json: request.url().endsWith('/usage')
          ? usage
          : { items: [], page: 0, size: 10, hasNext: false },
      });
    if (request.url().endsWith('/uploads')) {
      const objectKey = `uploads/${++state.uploads}.mp4`;
      return route.fulfill({
        status: 201,
        json: {
          objectKey,
          uploadUrl: 'https://videoops-test.s3.amazonaws.com/' + objectKey,
          expiresAt: '2026-12-31T10:05:00Z',
          requiredHeaders: { 'content-type': ['video/mp4'] },
        },
      });
    }
    if (state.created.length >= state.accept)
      return route.fulfill({ status: 429, json: { code: 'DAILY_JOBS', message: 'x' } });
    state.created.push(request.postDataJSON());
    return route.fulfill({
      status: 201,
      json: { id: 'j' + state.created.length, status: 'PENDING' },
    });
  });
  return state;
}

const composer = (page: Page) => page.getByRole('region', { name: 'New export' });
const row = (page: Page, name: string) =>
  composer(page).getByRole('listitem').filter({ hasText: name });
const crop = (scope: Locator, format: string) => scope.getByRole('group', { name: format });
const slider = (scope: Locator, format: string) => crop(scope, format).getByRole('slider');
const start = (page: Page) => composer(page).getByRole('button', { name: 'Upload and convert' });
const format = (page: Page, name: string) => composer(page).getByRole('checkbox', { name });
const liveUrls = (page: Page) =>
  page.evaluate(() => (window as unknown as { liveUrls: () => number }).liveUrls());

// The demo clip is 1280 × 720. `names` adds it several times under different names.
async function open(page: Page, ...names: string[]) {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'New video' }).click();
  await add(page, ...names);
}
async function add(page: Page, ...names: string[]) {
  const buffer = await (await page.request.get('/media/demo.mp4')).body();
  await composer(page)
    .locator('input[type=file]')
    .setInputFiles(names.map((name) => ({ name, mimeType: 'video/mp4', buffer })));
}

// Shows a landscape clip as a tall one, so the crop moves up and down.
const tall = (context: BrowserContext) =>
  context.addInitScript(() => {
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { get: () => 720 });
    Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { get: () => 1280 });
  });

test('crop: the center is kept unless it is moved, and a matching shape has no control', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await open(page, 'one.mp4');
  await format(page, 'Landscape').check({ force: true });
  const one = row(page, 'one.mp4');
  await expect(slider(one, 'Vertical')).toHaveValue('50');
  await expect(crop(one, 'Vertical').getByRole('button', { name: /^Center/ })).toBeDisabled();
  await expect(crop(one, 'Landscape')).toContainText('already has this shape');
  await expect(slider(one, 'Landscape')).toHaveCount(0);
  await expect(one).toContainText('It stays in place for the whole video.');
  // The frame is really drawn, not left black.
  await expect
    .poll(() =>
      crop(one, 'Vertical')
        .locator('canvas')
        .evaluate((canvas: HTMLCanvasElement) =>
          canvas
            .getContext('2d')!
            .getImageData(0, 0, 480, 270)
            .data.some((value, i) => i % 4 < 3 && value > 60),
        ),
    )
    .toBe(true);
  await start(page).click();
  await expect(page.locator('.notice')).toContainText('2 conversions started');
  expect(state.created.map((job) => [job.preset, job.cropPosition])).toEqual([
    ['VERTICAL', 50],
    ['LANDSCAPE', 50],
  ]);
});

test('crop: drag with the mouse, then center again', async ({ page, context }) => {
  await setup(context);
  await open(page, 'one.mp4');
  const vertical = crop(row(page, 'one.mp4'), 'Vertical');
  const box = vertical.locator('.box');
  await box.scrollIntoViewIfNeeded();
  const frame = (await vertical.locator('.frame').boundingBox())!;
  const before = (await box.boundingBox())!;
  const y = before.y + before.height / 2;
  await page.mouse.move(before.x + 20, y);
  await page.mouse.down();
  // A quarter of the room to the right; moving down must change nothing.
  const quarter = (frame.width - before.width) / 4;
  await page.mouse.move(before.x + 20 + quarter, y + 60, { steps: 5 });
  await expect(slider(row(page, 'one.mp4'), 'Vertical')).toHaveValue(/^7[456]$/);
  const after = (await box.boundingBox())!;
  expect(Math.abs(after.x - before.x - quarter)).toBeLessThan(3);
  expect(after.y).toBeCloseTo(before.y, 0);
  // Far past the edge: stops at the edge.
  await page.mouse.move(before.x + 2000, y, { steps: 3 });
  await page.mouse.up();
  await expect(vertical).toContainText('100% from the left');
  // Released: moving the mouse no longer moves the box.
  await page.mouse.move(before.x, y);
  await expect(slider(row(page, 'one.mp4'), 'Vertical')).toHaveValue('100');

  await vertical.getByRole('button', { name: 'Center the Vertical 9:16 crop of one.mp4' }).click();
  await expect(slider(row(page, 'one.mp4'), 'Vertical')).toHaveValue('50');
});

test('crop: arrow keys move it, and up means up for tall videos', async ({ page, context }) => {
  await setup(context);
  await tall(context);
  await open(page, 'one.mp4');
  await format(page, 'Square').check({ force: true });
  const one = row(page, 'one.mp4');
  await expect(crop(one, 'Vertical')).toContainText('already has this shape');
  const square = slider(one, 'Square');
  await expect(square).toHaveAccessibleName('Crop position, top to bottom');
  await expect(square).toHaveAttribute('aria-valuetext', 'Center');
  const top = async () => (await crop(one, 'Square').locator('.box').boundingBox())!.y;
  const before = await top();
  await square.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  await expect(square).toHaveValue('45');
  await expect(square).toHaveAttribute('aria-valuetext', '45% from the top');
  expect(await top()).toBeLessThan(before);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('PageDown');
  await expect(square).toHaveValue('56');
  await page.keyboard.press('Home');
  await expect(square).toHaveValue('0');
  await page.keyboard.press('ArrowUp');
  await expect(square).toHaveValue('0');
});

test('crop: left and right arrows move a wide video’s crop', async ({ page, context }) => {
  await setup(context);
  await open(page, 'one.mp4');
  const vertical = slider(row(page, 'one.mp4'), 'Vertical');
  await expect(vertical).toHaveAccessibleName('Crop position, left to right');
  await vertical.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(vertical).toHaveValue('48');
  await page.keyboard.press('ArrowRight');
  await expect(vertical).toHaveValue('49');
});

test('crop: every video and format sends its own position, also when trying again', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  state.accept = 3;
  await open(page, 'one.mp4', 'two.mp4');
  await format(page, 'Square').check({ force: true });
  const [one, two] = [row(page, 'one.mp4'), row(page, 'two.mp4')];
  await slider(one, 'Vertical').fill('10');
  await slider(one, 'Square').fill('90');
  await slider(two, 'Square').fill('0');
  // Turning a format off and on keeps its position.
  await format(page, 'Square').uncheck({ force: true });
  await expect(crop(one, 'Square')).toHaveCount(0);
  await format(page, 'Square').check({ force: true });
  await expect(slider(one, 'Square')).toHaveValue('90');

  await start(page).click();
  await expect(composer(page)).toContainText('3 of 4 conversions started.');
  // Only the format that is left can still be changed, and it kept its position.
  await expect(row(page, 'one.mp4')).toHaveCount(0);
  await expect(crop(two, 'Vertical')).toHaveCount(0);
  await expect(slider(two, 'Square')).toHaveValue('0');
  state.accept = 99;
  await start(page).click();
  await expect(page.locator('.notice')).toContainText('started');
  expect(state.created.map((job) => [job.objectKey, job.preset, job.cropPosition])).toEqual([
    ['uploads/1.mp4', 'VERTICAL', 10],
    ['uploads/1.mp4', 'SQUARE', 90],
    ['uploads/2.mp4', 'VERTICAL', 50],
    ['uploads/2.mp4', 'SQUARE', 0],
  ]);
});

test('crop: another moment of the video can be checked', async ({ page, context }) => {
  await setup(context);
  await open(page, 'one.mp4');
  const one = row(page, 'one.mp4');
  const pixels = () =>
    crop(one, 'Vertical')
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) =>
        canvas.getContext('2d')!.getImageData(100, 100, 40, 40).data.join(),
      );
  const time = one.getByRole('slider', { name: 'Check another moment' });
  await expect(time).toHaveValue('1');
  await expect.poll(pixels).not.toMatch(/^(0,)+0$/);
  const first = await pixels();
  await time.fill('8');
  await expect(one).toContainText('0:08 / 0:12');
  await expect.poll(pixels).not.toBe(first);
  await expect(slider(one, 'Vertical')).toHaveValue('50');
});

test('crop: a video the browser can’t show still converts, from the center', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await open(page);
  await composer(page)
    .locator('input[type=file]')
    .setInputFiles({ name: 'odd.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(2048, 1) });
  await expect(row(page, 'odd.mp4')).toContainText('We’ll keep the center.');
  await start(page).click();
  await expect(page.locator('.notice')).toContainText('Vertical 9:16 job started');
  expect(state.created[0].cropPosition).toBe(50);
});

test('crop: previews can be hidden, and long lists start hidden', async ({ page, context }) => {
  await setup(context);
  await open(page, '1.mp4', '2.mp4', '3.mp4', '4.mp4', '5.mp4', '6.mp4');
  await expect(composer(page).locator('vo-crop-preview')).toHaveCount(5);
  await composer(page).getByRole('button', { name: 'Choose crop of 6.mp4' }).click();
  await slider(row(page, '6.mp4'), 'Vertical').fill('20');
  await composer(page).getByRole('button', { name: 'Hide crop of 6.mp4' }).click();
  await expect(composer(page).locator('vo-crop-preview')).toHaveCount(5);
  await composer(page).getByRole('button', { name: 'Choose crop of 6.mp4' }).click();
  await expect(slider(row(page, '6.mp4'), 'Vertical')).toHaveValue('20');
});

test('crop: local video links are released on remove, finish and sign-out', async ({
  page,
  context,
}) => {
  await setup(context);
  await open(page, 'one.mp4', 'two.mp4');
  await expect(slider(row(page, 'two.mp4'), 'Vertical')).toBeVisible();
  expect(await liveUrls(page)).toBe(2);
  await composer(page).getByRole('button', { name: 'Remove one.mp4' }).click();
  expect(await liveUrls(page)).toBe(1);
  await start(page).click();
  await expect(page.locator('.notice')).toContainText('started');
  expect(await liveUrls(page)).toBe(0);

  await page.getByRole('button', { name: 'New video' }).click();
  await add(page, 'three.mp4');
  await expect(row(page, 'three.mp4')).toBeVisible();
  expect(await liveUrls(page)).toBe(1);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await liveUrls(page)).toBe(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('crop: a finger drags the box', async ({ page, context }) => {
    await setup(context);
    await open(page, 'one.mp4');
    const vertical = crop(row(page, 'one.mp4'), 'Vertical');
    const box = vertical.locator('.box');
    await box.scrollIntoViewIfNeeded();
    // Sideways moves the box; up and down is left to the page, so it still scrolls.
    await expect(box).toHaveCSS('touch-action', 'pan-y');
    const at = (await box.boundingBox())!;
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dx = 0) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }],
      });
    await touch('touchStart');
    for (const dx of [-10, -40, -90, -400]) await touch('touchMove', dx);
    await touch('touchEnd');
    await expect(slider(row(page, 'one.mp4'), 'Vertical')).toHaveValue('0');
    await expect(vertical).toContainText('0% from the left');
  });
});

test('the upload window with previews fits phones and tablets', async ({ page, context }) => {
  await setup(context);
  await page.goto('/dashboard');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'New video' }).click();
  await add(page, 'a-long-product-video-name-for-the-summer-sale.mp4');
  await format(page, 'Square').check({ force: true });
  await format(page, 'Landscape').check({ force: true });
  await expect(composer(page).locator('canvas')).toHaveCount(3);
  for (const width of [320, 390, 768, 820, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

for (const signedIn of [false, true])
  test(`landing header: nothing overlaps on tablets (${signedIn ? 'signed in' : 'signed out'})`, async ({
    page,
    context,
  }) => {
    if (signedIn) await setup(context);
    await page.goto('/');
    await expect(page.locator('header .account')).toContainText(signedIn ? 'Account' : 'Sign in');
    await page.evaluate(() => document.fonts.ready);
    for (const width of [731, 740, 768, 800, 820, 830, 900, 950, 951, 1000, 1050, 1051, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      const boxes = await page
        .locator(
          'header .brand, header nav a:visible, header .header-actions :is(button, a):visible',
        )
        .evaluateAll((elements) =>
          elements
            .map((element) => element.getBoundingClientRect())
            .map(({ left, right }) => ({ left, right })),
        );
      expect(boxes.length).toBeGreaterThan(5);
      for (let i = 1; i < boxes.length; i++)
        expect(boxes[i].left, `item ${i} at ${width}px`).toBeGreaterThanOrEqual(boxes[i - 1].right);
      expect(boxes.at(-1)!.right).toBeLessThanOrEqual(width);
    }
  });
