import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const prefix = '/api/v1/auth/';
const email = 'demo@example.test';
const user = {
  email,
  userId: 'a5b92b13-5911-498b-b529-a8506dd0f970',
  createdAt: '2026-01-01T00:00:00Z',
};
const clientId = '12345-test.apps.googleusercontent.com';
const gis = 'https://accounts.google.com/gsi/client';
const fakeGis = `
let config;
window.google={accounts:{id:{
  initialize(options){
    if(config || options.client_id!=='12345-test.apps.googleusercontent.com' || !options.nonce)throw new Error();
    config=options;
  },
  renderButton(root){
    const b=document.createElement('button');
    b.textContent='Continue with Google';
    b.onclick=()=>config.callback({credential:'test.'+config.nonce});
    root.appendChild(b);
  }
}}};
`;

async function setup(context: BrowserContext) {
  const state = {
    challenges: 0,
    logins: 0,
    refreshes: 0,
    logout: 0,
    me: 0,
    nonce: '',
    active: false,
    deny: false,
    conflict: false,
    full: false,
    offline: false,
    refreshing: 0,
    overlap: false,
  };
  await context.route(gis, (r) =>
    r.fulfill({ contentType: 'application/javascript', body: fakeGis }),
  );
  await context.route('**/api/v1/auth/**', async (route) => {
    const req = route.request();
    const op = new URL(req.url()).pathname.slice(prefix.length);
    const response = (data: object, status = 200) => route.fulfill({ status, json: data });
    const reject = () => response({}, 401);
    const grant = () =>
      response({
        accessToken: 'session-' + state.refreshes,
        tokenType: 'Bearer',
        expiresIn: 900,
        user,
      });
    if (op === 'me') {
      state.me++;
      expect(req.method()).toBe('GET');
      expect(req.headers()['authorization']).toBe('Bearer session-' + state.refreshes);
      return state.active ? response(user) : reject();
    }
    expect(req.method()).toBe('POST');
    expect(req.headers()['content-type']).toContain('application/json');
    if (op === 'google/challenge') {
      state.challenges++;
      state.nonce = String(state.challenges).padStart(43, 'X');
      return response({ clientId, nonce: state.nonce });
    }
    if (op === 'google') {
      state.logins++;
      expect(req.postDataJSON()).toEqual({ nonce: state.nonce, idToken: 'test.' + state.nonce });
      if (state.deny) return reject();
      if (state.conflict) return response({}, 409);
      if (state.full) return response({ code: 'SIGNUPS_CLOSED', message: 'x' }, 403);
      state.active = true;
      return grant();
    }
    if (op === 'logout') {
      state.logout++;
      if (state.offline) return response({}, 503);
      state.active = false;
      return route.fulfill({ status: 204 });
    }
    if (op === 'refresh') {
      state.refreshes++;
      state.refreshing++;
      if (state.refreshing > 1) state.overlap = true;
      await new Promise((resolve) => setTimeout(resolve, 70));
      state.refreshing--;
      return state.active ? grant() : reject();
    }
    return route.abort();
  });
  return state;
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await google(page).click();
}
const google = (page: Page) =>
  page.frameLocator('iframe').getByRole('button', { name: 'Continue with Google' });
const account = (page: Page) => page.locator('header .account');

test('challenge, Google credential, profile, reload, logout and no stored tokens', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await signIn(page);
  await expect(page.getByRole('dialog')).toContainText(email);
  expect(state.me).toBe(1);
  expect(
    await page.evaluate(() => [Object.values(localStorage), Object.values(sessionStorage)]),
  ).toEqual([['active'], []]);
  await page.reload();
  await expect(account(page)).toContainText('Account');
  expect(state.refreshes).toBe(1);
  expect(state.me).toBe(2);
  await account(page).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(account(page)).toHaveText('Sign in');
  await page.reload();
  await expect(account(page)).toHaveText('Sign in');
  expect(state.logout).toBe(1);
  expect(state.refreshes).toBe(1);
  expect(state.challenges).toBe(1);
});

test('rejected ID token needs explicit retry and a fresh nonce', async ({ page, context }) => {
  const state = await setup(context);
  state.deny = true;
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText('rejected');
  expect(state.challenges).toBe(1);
  state.deny = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await google(page).click();
  await expect(page.getByRole('dialog')).toContainText(email);
  expect(state.challenges).toBe(2);
});

test('existing password account stays separate', async ({ page, context }) => {
  const state = await setup(context);
  state.conflict = true;
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText('linked automatically');
  expect(state.me).toBe(0);
  await expect(account(page)).toHaveText('Sign in');
});

test('a full beta is explained to new visitors', async ({ page, context }) => {
  const state = await setup(context);
  state.full = true;
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText('New sign-ups are closed for now');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('rotation is serialized across tabs and logout clears both', async ({ page, context }) => {
  const state = await setup(context);
  await signIn(page);
  await expect(account(page)).toContainText('Account');
  const tab = await context.newPage();
  await Promise.all([tab.goto('/'), page.reload()]);
  await expect(account(page)).toContainText('Account');
  await expect(account(tab)).toContainText('Account');
  expect(state.refreshes).toBe(2);
  expect(state.overlap).toBe(false);
  await account(tab).click();
  await tab.getByText('Sign out', { exact: true }).click();
  await expect(account(page)).toHaveText('Sign in');
});

test('mobile layout, cancelled challenge, expired session and fresh login', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(google(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.locator('.hero .pill').click();
  await google(page).click();
  // "Start converting" continues to the dashboard after sign-in.
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(state.challenges).toBe(2);
  await page.goto('/');
  await expect(account(page)).toContainText('Account');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  state.active = false;
  await page.reload();
  await expect(page.locator('.session-notice')).toContainText('expired');
  await expect(account(page)).toHaveText('Sign in');
  await page.getByRole('button', { name: 'Sign in again' }).click();
  await google(page).click();
  await expect(account(page)).toContainText('Account');
});

test('failed logout is recoverable and never silently restores the session', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await signIn(page);
  state.offline = true;
  await page.getByText('Sign out', { exact: true }).click();
  await expect(page.locator('dialog')).toContainText('could not be confirmed');
  await page.reload();
  await expect(account(page)).toHaveText('Retry logout');
  expect(state.refreshes).toBe(0);
  state.offline = false;
  await page.getByText('Retry sign-out', { exact: true }).click();
  await expect(account(page)).toHaveText('Sign in');
  expect(state.logout).toBe(2);
});

test('early refresh and timeout for stale Google challenge', async ({ page, context }) => {
  const state = await setup(context);
  await page.clock.install();
  await page.goto('/');
  await page.locator('header .account').click();
  await expect(google(page)).toBeVisible();
  await page.clock.fastForward(300000);
  await expect(page.getByRole('alert')).toContainText('expired');
  await page.getByRole('button', { name: 'Try again' }).click();
  await google(page).click();
  await expect(account(page)).toContainText('Account');
  await page.clock.fastForward(845000);
  await expect.poll(() => state.me).toBe(2);
  expect(state.refreshes).toBe(1);
});
