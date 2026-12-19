import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const email = 'demo@example.test';
const user = {
  email,
  userId: 'a5b92b13-5911-498b-b529-a8506dd0f970',
  createdAt: '2026-01-01T00:00:00Z',
};
const fakeGis = `
let config;
window.google={accounts:{id:{
  initialize(options){config=options;},
  renderButton(root){
    const b=document.createElement('button');
    b.textContent='Continue with Google';
    b.onclick=()=>config.callback({credential:'test.'+config.nonce});
    root.appendChild(b);
  }
}}};
`;

// Minimal stand-in for the Spring auth endpoints.
async function setup(context: BrowserContext) {
  const state = { active: false, refreshes: 0 };
  await context.route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: fakeGis }),
  );
  await context.route('**/api/v1/auth/**', async (route) => {
    const op = new URL(route.request().url()).pathname.slice('/api/v1/auth/'.length);
    const json = (data: object, status = 200) => route.fulfill({ status, json: data });
    const grant = () => json({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 900, user });
    if (op === 'google/challenge')
      return json({ clientId: '12345-test.apps.googleusercontent.com', nonce: 'N'.repeat(43) });
    if (op === 'google') {
      state.active = true;
      return grant();
    }
    if (op === 'refresh') {
      state.refreshes++;
      return state.active ? grant() : json({}, 401);
    }
    if (op === 'me') return state.active ? json(user) : json({}, 401);
    if (op === 'logout') {
      state.active = false;
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  return state;
}

const google = (page: Page) =>
  page.frameLocator('iframe').getByRole('button', { name: 'Continue with Google' });
const heading = (page: Page) => page.getByRole('heading', { name: 'Workspace' });

test('signed-out visitors are asked to sign in, then sent to the dashboard', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/\?next=dashboard$/);
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(state.refreshes).toBe(0);
  await google(page).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page).toHaveTitle('Dashboard — VideoOps');
});

test('reload keeps the dashboard; sign-out returns to the landing page', async ({
  page,
  context,
}) => {
  await setup(context);
  await page.goto('/?next=dashboard');
  await google(page).click();
  await expect(heading(page)).toBeVisible();
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('header .account')).toHaveText('Sign in');
});

test('account panel links to the dashboard; sign-out in another tab closes it', async ({
  page,
  context,
}) => {
  await setup(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await google(page).click();
  await page.getByRole('link', { name: 'Open dashboard' }).click();
  await expect(heading(page)).toBeVisible();

  const other = await context.newPage();
  await other.goto('/');
  await other.locator('header .account').click();
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('header .account')).toHaveText('Sign in');
});
