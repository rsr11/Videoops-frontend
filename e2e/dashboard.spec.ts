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

const ready = 'a5b92b13-0000-4000-8000-000000000001';
const running = 'a5b92b13-0000-4000-8000-000000000002';
const job = (
  jobId: string,
  preset: string,
  status: string,
  outputReady: boolean,
  sourceFileName: string | null = null,
) => ({
  jobId,
  preset,
  status,
  dispatchStatus: 'SENT',
  processingAttempts: 1,
  createdAt: '2026-12-19T09:30:00Z',
  updatedAt: '2026-12-19T09:31:00Z',
  sourceSizeBytes: 5 * 1024 * 1024,
  outputSizeBytes: outputReady ? 2 * 1024 * 1024 : null,
  outputReady,
  sourceFileName,
});
const usage = {
  utcDay: '2026-12-19',
  jobsToday: 2,
  jobsThisMonth: 7,
  activeJobs: 1,
  uploadsToday: 2,
  reservedUploadBytesToday: 10 * 1024 * 1024,
  dailyJobLimit: 10,
  monthlyJobLimit: 100,
  activeJobLimit: 3,
  dailyUploadLimit: 10,
  dailyUploadByteLimit: 524288000,
};
// What the API adds from V18 on (plans and limits).
const plan = {
  plan: 'FREE',
  maxVideoSeconds: 120,
  maxUploadBytes: 100 * 1024 * 1024,
  retentionDays: 7,
  paused: false,
};
const s3 =
  'https://videoops-test.s3.amazonaws.com/outputs/' + ready + '/vertical.mp4?X-Amz-Signature=x';

// Minimal stand-in for the Spring auth and workspace endpoints.
async function setup(context: BrowserContext) {
  const state = {
    active: false,
    refreshes: 0,
    token: 'token-0',
    jobs: [job(ready, 'VERTICAL', 'COMPLETED', true), job(running, 'SQUARE', 'PROCESSING', false)],
    down: false,
    expireNext: false,
    workspaceCalls: [] as { url: string; auth?: string; cookie?: string }[],
    uploadLimit: false,
    usage: { ...usage } as typeof usage & Partial<typeof plan>,
    refuseUpload: null as { status: number; code: string } | null,
    refuseJob: null as { status: number; code: string } | null,
    // Jobs the API accepts before refuseJob applies.
    acceptJobs: 0,
    s3Fail: false,
    s3Delay: 0,
    uploads: [] as { sizeBytes: number; fileName?: string }[],
    deletes: [] as string[],
    deleteStatus: 204,
    logoutAll: [] as (string | undefined)[],
    logoutAllReplies: [] as number[],
    puts: [] as { headers: Record<string, string>; size: number }[],
    created: [] as { objectKey: string; preset: string }[],
  };
  // Ends in aa, ab, ac… for uploads and bb, bc, bd… for jobs.
  const id = (first: number, index: number) =>
    'a5b92b13-0000-4000-8000-0000000000' + (first + index).toString(16);
  await context.route('**/api/v1/workspace/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.workspaceCalls.push({
      url: url.pathname + url.search,
      auth: req.headers()['authorization'],
      cookie: req.headers()['cookie'],
    });
    if (state.down) return route.fulfill({ status: 503, json: {} });
    // Like Spring: any issued access token stays valid until it expires.
    if (state.expireNext || !req.headers()['authorization']?.startsWith('Bearer token-')) {
      state.expireNext = false;
      return route.fulfill({ status: 401, json: {} });
    }
    const path = url.pathname.slice('/api/v1/workspace/'.length);
    if (req.method() === 'DELETE' && path.startsWith('jobs/')) {
      const id = path.slice('jobs/'.length);
      state.deletes.push(id);
      if (state.deleteStatus !== 204)
        return route.fulfill({ status: state.deleteStatus, json: {} });
      state.jobs = state.jobs.filter((j) => j.jobId !== id);
      return route.fulfill({ status: 204 });
    }
    if (req.method() === 'POST' && path === 'uploads') {
      if (state.uploadLimit) return route.fulfill({ status: 429, json: {} });
      if (state.refuseUpload)
        return route.fulfill({
          status: state.refuseUpload.status,
          json: { code: state.refuseUpload.code, message: 'x' },
        });
      const body = req.postDataJSON();
      const objectKey = `uploads/${id(0xaa, state.uploads.length)}.mp4`;
      state.uploads.push(body);
      return route.fulfill({
        status: 201,
        json: {
          objectKey,
          uploadUrl: `https://videoops-test.s3.amazonaws.com/${objectKey}?X-Amz-Signature=x`,
          expiresAt: '2026-12-19T10:05:00Z',
          requiredHeaders: {
            'content-length': [String(body.sizeBytes)],
            'content-type': ['video/mp4'],
            'if-none-match': ['*'],
          },
        },
      });
    }
    if (req.method() === 'POST' && path === 'jobs') {
      if (state.refuseJob && state.created.length >= state.acceptJobs)
        return route.fulfill({
          status: state.refuseJob.status,
          json: { code: state.refuseJob.code, message: 'x' },
        });
      const body = req.postDataJSON();
      const jobId = id(0xbb, state.created.length);
      state.created.push(body);
      const name = state.uploads.at(-1)?.fileName ?? null;
      state.jobs = [job(jobId, body.preset, 'PENDING', false, name), ...state.jobs];
      return route.fulfill({
        status: 201,
        json: {
          id: jobId,
          preset: body.preset,
          status: 'PENDING',
          createdAt: '2026-12-19T09:40:00Z',
          updatedAt: '2026-12-19T09:40:00Z',
          error: null,
        },
      });
    }
    if (path === 'usage') return route.fulfill({ json: state.usage });
    if (path === 'jobs') {
      // Like OwnedJobQueryService.listJobs: optional status filter, page/size, hasNext.
      const status = url.searchParams.get('status');
      const page = Number(url.searchParams.get('page') ?? 0);
      const size = Number(url.searchParams.get('size') ?? 10);
      const all = state.jobs.filter((j) => !status || j.status === status);
      const items = all.slice(page * size, page * size + size);
      return route.fulfill({
        json: { items, page, size, hasNext: all.length > (page + 1) * size },
      });
    }
    if (path === `jobs/${ready}/download-url`)
      return route.fulfill({
        json: {
          jobId: ready,
          fileName: `videoops-${ready}.mp4`,
          downloadUrl: s3,
          expiresAt: '2026-12-19T10:00:00Z',
          sizeBytes: 2097152,
        },
      });
    return route.fulfill({ status: 404, json: {} });
  });
  await context.route('https://videoops-test.s3.amazonaws.com/**', async (route) => {
    const req = route.request();
    // Stand-in for the bucket's CORS rule (allow the app's origin to PUT).
    const cors = {
      'access-control-allow-origin': req.headers()['origin'] ?? '*',
      'access-control-allow-methods': 'PUT',
      'access-control-allow-headers': 'content-type,if-none-match',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'PUT') {
      // A CORS block and a dropped connection look the same to the page (status 0).
      // Playwright's mocked responses skip CORS checks, so a network failure stands in.
      if (state.s3Fail) return route.abort('failed');
      if (state.s3Delay) await new Promise((r) => setTimeout(r, state.s3Delay));
      state.puts.push({ headers: req.headers(), size: req.postDataBuffer()?.length ?? 0 });
      return route.fulfill({ status: 200, headers: cors }).catch(() => {});
    }
    return route.fulfill({
      body: 'mp4',
      headers: {
        'content-type': 'video/mp4',
        'content-disposition': `attachment; filename="videoops-${ready}.mp4"`,
      },
    });
  });
  await context.route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({ contentType: 'application/javascript', body: fakeGis }),
  );
  await context.route('**/api/v1/auth/**', async (route) => {
    const op = new URL(route.request().url()).pathname.slice('/api/v1/auth/'.length);
    const json = (data: object, status = 200) => route.fulfill({ status, json: data });
    const grant = () =>
      json({ accessToken: state.token, tokenType: 'Bearer', expiresIn: 900, user });
    if (op === 'google/challenge')
      return json({ clientId: '12345-test.apps.googleusercontent.com', nonce: 'N'.repeat(43) });
    if (op === 'google') {
      state.active = true;
      return grant();
    }
    if (op === 'refresh') {
      state.refreshes++;
      state.token = 'token-' + state.refreshes;
      return state.active ? grant() : json({}, 401);
    }
    if (op === 'me') return state.active ? json(user) : json({}, 401);
    if (op === 'logout-all') {
      // Like Spring: Bearer required; a queued reply (e.g. 401, 429) is used first.
      const auth = route.request().headers()['authorization'];
      state.logoutAll.push(auth);
      const reply = state.logoutAllReplies.shift();
      if (reply) return route.fulfill({ status: reply, json: {} });
      if (!auth?.startsWith('Bearer token-')) return route.fulfill({ status: 401, json: {} });
      state.active = false;
      return route.fulfill({ status: 204 });
    }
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

test('start converting signs in and goes straight to the dashboard', async ({ page, context }) => {
  await setup(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start converting for free' }).first().click();
  await google(page).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(heading(page)).toBeVisible();
});

test('closing sign-in and then using the header keeps the account panel', async ({
  page,
  context,
}) => {
  await setup(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await google(page).click();
  await expect(page.getByRole('link', { name: 'Open dashboard' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('workspace pages share the site footer; Privacy links back to the dashboard', async ({
  page,
  context,
}) => {
  await setup(context);
  await page.goto('/?next=dashboard');
  await google(page).click();
  await expect(heading(page)).toBeVisible();
  await page.locator('vo-site-footer').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.getByRole('link', { name: 'Open dashboard' }).click();
  await expect(heading(page)).toBeVisible();
});

async function openDashboard(page: Page) {
  await page.goto('/?next=dashboard');
  await google(page).click();
  await expect(heading(page)).toBeVisible();
}
const jobs = (page: Page) => page.getByRole('region', { name: 'Recent jobs' });
const usagePanel = (page: Page) => page.getByRole('region', { name: 'Usage' });

test('usage and recent jobs load with the bearer token only', async ({ page, context }) => {
  const state = await setup(context);
  await openDashboard(page);
  await expect(usagePanel(page)).toContainText('Jobs today');
  await expect(usagePanel(page)).toContainText('2 / 10');
  await expect(usagePanel(page)).toContainText('10 MB / 500 MB');
  await expect(jobs(page).getByRole('listitem')).toHaveCount(2);
  await expect(jobs(page).getByRole('listitem').first()).toContainText('Vertical 9:16');
  await expect(jobs(page).getByRole('listitem').first()).toContainText('Ready');
  await expect(jobs(page).getByRole('listitem').nth(1)).toContainText('Processing');
  await expect(jobs(page).getByRole('button', { name: /Download/ })).toHaveCount(1);
  expect(state.workspaceCalls.map((c) => c.url).sort()).toEqual([
    '/api/v1/workspace/jobs?page=0&size=10',
    '/api/v1/workspace/usage',
  ]);
  for (const call of state.workspaceCalls) {
    expect(call.auth).toBe('Bearer token-0');
    expect(call.cookie).toBeUndefined();
  }
});

test('download asks for a fresh link and saves the file', async ({ page, context }) => {
  await setup(context);
  await openDashboard(page);
  const download = page.waitForEvent('download');
  await jobs(page).getByRole('button', { name: 'Download Vertical 9:16' }).click();
  expect((await download).suggestedFilename()).toBe(`videoops-${ready}.mp4`);
  await expect(heading(page)).toBeVisible();
});

test('an expired access token is refreshed once and the request retried', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await openDashboard(page);
  await expect(jobs(page).getByRole('listitem')).toHaveCount(2);
  state.jobs = [];
  state.expireNext = true;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(jobs(page)).toContainText('No jobs yet.');
  expect(state.refreshes).toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('API errors are shown and Refresh recovers', async ({ page, context }) => {
  const state = await setup(context);
  state.down = true;
  await openDashboard(page);
  await expect(page.getByRole('alert')).toContainText('Could not load your workspace');
  await expect(jobs(page)).toContainText('Jobs aren’t available right now.');
  state.down = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(jobs(page).getByRole('listitem')).toHaveCount(2);
});

const clip = { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(256 * 1024, 1) };
const composer = (page: Page) => page.getByRole('region', { name: 'New export' });
async function chooseClip(page: Page, file: typeof clip | (typeof clip)[] = clip) {
  await page.getByRole('button', { name: 'New video' }).click();
  await composer(page).locator('input[type=file]').setInputFiles(file);
}

test('upload: MP4 goes straight to S3 with the signed headers, then the job starts', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await openDashboard(page);
  await chooseClip(page);
  await expect(composer(page)).toContainText('clip.mp4');
  await composer(page).getByText('Vertical 9:16').click(); // Chosen by default; turn it off.
  await composer(page).getByText('Square 1:1').click();
  await composer(page).getByRole('button', { name: 'Upload and convert' }).click();

  await expect(page.locator('.notice')).toContainText('Square 1:1 job started');
  await expect(composer(page)).toHaveCount(0);
  await expect(jobs(page).getByRole('listitem').first()).toContainText('clip.mp4');
  await expect(jobs(page).getByRole('listitem').first()).toContainText('Square 1:1');
  await expect(jobs(page).getByRole('listitem').first()).toContainText('Queued');

  expect(state.uploads).toEqual([{ sizeBytes: 256 * 1024, fileName: 'clip.mp4' }]);
  expect(state.puts).toHaveLength(1);
  expect(state.puts[0].size).toBe(256 * 1024);
  expect(state.puts[0].headers['content-type']).toBe('video/mp4');
  expect(state.puts[0].headers['if-none-match']).toBe('*');
  expect(state.puts[0].headers['authorization']).toBeUndefined();
  expect(state.created).toEqual([
    {
      objectKey: 'uploads/a5b92b13-0000-4000-8000-0000000000aa.mp4',
      preset: 'SQUARE',
      cropPosition: 50,
    },
  ]);
  const posts = state.workspaceCalls.filter((c) => /uploads$|jobs$/.test(c.url));
  for (const call of posts) expect(call.auth).toBe('Bearer token-0');
});

test('non-MP4 and empty files are refused before anything is uploaded', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await openDashboard(page);
  await chooseClip(page, { ...clip, name: 'clip.mov', mimeType: 'video/quicktime' });
  await expect(composer(page).getByRole('alert')).toHaveText('Choose a non-empty MP4 file.');
  await composer(page)
    .locator('input[type=file]')
    .setInputFiles({ ...clip, buffer: Buffer.alloc(0) });
  await expect(composer(page).getByRole('alert')).toHaveText('Choose a non-empty MP4 file.');
  await expect(composer(page).getByRole('button', { name: 'Upload and convert' })).toBeDisabled();
  expect(state.uploads).toHaveLength(0);
});

test('a blocked or dropped S3 upload (e.g. no bucket CORS rule) is reported; no job is made', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  state.s3Fail = true;
  await openDashboard(page);
  await chooseClip(page);
  await composer(page).getByRole('button', { name: 'Upload and convert' }).click();
  await expect(composer(page).getByRole('alert')).toContainText('The upload was blocked');
  await expect(composer(page)).toContainText('clip.mp4');
  expect(state.created).toHaveLength(0);
});

test('upload limit and cancel are explained', async ({ page, context }) => {
  const state = await setup(context);
  state.uploadLimit = true;
  await openDashboard(page);
  await chooseClip(page);
  await composer(page).getByRole('button', { name: 'Upload and convert' }).click();
  await expect(composer(page).getByRole('alert')).toContainText('today’s upload limit');

  state.uploadLimit = false;
  state.s3Delay = 3000;
  await composer(page).getByRole('button', { name: 'Upload and convert' }).click();
  await composer(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(composer(page).getByRole('alert')).toContainText('Upload cancelled');
  await expect(composer(page).getByRole('button', { name: 'Upload and convert' })).toBeEnabled();
  expect(state.created).toHaveLength(0);
});
const jobsCalls = (state: { workspaceCalls: { url: string }[] }) =>
  state.workspaceCalls.filter((c) => c.url.startsWith('/api/v1/workspace/jobs?')).map((c) => c.url);
const history = (page: Page) => page.getByRole('region', { name: 'Job history' });

test('job history: status tabs and pages live in the URL', async ({ page, context }) => {
  const state = await setup(context);
  const id = (n: number) => `a5b92b13-0000-4000-8000-${String(n).padStart(12, '0')}`;
  state.jobs = Array.from({ length: 25 }, (_, n) =>
    job(
      id(n + 10),
      n % 5 === 0 ? 'VERTICAL' : 'SQUARE',
      n % 5 === 0 ? 'COMPLETED' : 'FAILED',
      n % 5 === 0,
    ),
  );
  await openDashboard(page);
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'Jobs' })
    .click();
  await expect(page).toHaveURL(/\/dashboard\/jobs$/);
  await expect(page).toHaveTitle('Jobs — VideoOps');
  await expect(page.getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page');
  await expect(history(page).getByRole('listitem')).toHaveCount(20);

  await page.getByRole('link', { name: 'Older' }).click();
  await expect(page).toHaveURL(/\/dashboard\/jobs\?page=2$/);
  await expect(history(page).getByRole('listitem')).toHaveCount(5);
  await expect(page.getByRole('link', { name: 'Older' })).toHaveCount(0);
  await expect(page.getByText('Page 2')).toBeVisible();

  await page.getByRole('link', { name: 'Ready', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/jobs\?status=COMPLETED$/);
  await expect(history(page).getByRole('listitem')).toHaveCount(5);
  await expect(history(page).getByText('Failed')).toHaveCount(0);
  await expect(
    history(page)
      .getByText(/Updated .* · Output\s2\.0\sMB/)
      .first(),
  ).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\?page=2$/);
  await expect
    .poll(() => jobsCalls(state))
    .toEqual([
      '/api/v1/workspace/jobs?page=0&size=10',
      '/api/v1/workspace/jobs?page=0&size=20',
      '/api/v1/workspace/jobs?page=1&size=20',
      '/api/v1/workspace/jobs?page=0&size=20&status=COMPLETED',
      '/api/v1/workspace/jobs?page=1&size=20',
    ]);
});

test('active jobs refresh on their own, then polling stops', async ({ page, context }) => {
  const state = await setup(context);
  await page.clock.install();
  await openDashboard(page);
  await expect(jobs(page).getByRole('listitem').nth(1)).toContainText('Processing');
  const before = jobsCalls(state).length;

  state.jobs = [state.jobs[0], job(running, 'SQUARE', 'COMPLETED', true)];
  await page.clock.runFor(8500);
  await expect(jobs(page).getByRole('listitem').nth(1)).toContainText('Ready');
  await expect(jobs(page).getByRole('button', { name: /Download/ })).toHaveCount(2);
  expect(jobsCalls(state).length).toBe(before + 1);
  await expect(page.getByRole('button', { name: 'Refresh' })).toHaveText('Refresh');

  // Nothing is queued or processing any more, so no further requests.
  await page.clock.runFor(60_000);
  expect(jobsCalls(state).length).toBe(before + 1);
});

test('overview links to the full history', async ({ page, context }) => {
  await setup(context);
  await openDashboard(page);
  await expect(page.getByRole('link', { name: 'Overview' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('link', { name: 'View all' }).click();
  await expect(page).toHaveURL(/\/dashboard\/jobs$/);
  await expect(history(page).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(heading(page)).toBeVisible();
});

test('jobs show the uploaded file name; older jobs fall back to the format', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  state.jobs = [
    job(ready, 'VERTICAL', 'COMPLETED', true, 'Summer Sale.mp4'),
    job(running, 'SQUARE', 'PROCESSING', false),
  ];
  await openDashboard(page);
  const first = jobs(page).getByRole('listitem').first();
  await expect(first.locator('strong')).toHaveText('Summer Sale.mp4');
  await expect(first).toContainText('Vertical 9:16 ·');
  await expect(jobs(page).getByRole('button', { name: 'Download Summer Sale.mp4' })).toBeVisible();
  await expect(jobs(page).getByRole('listitem').nth(1).locator('strong')).toHaveText('Square 1:1');
});

const confirmDialog = (page: Page, name: string) => page.getByRole('dialog', { name });

test('delete: only finished jobs, asks first, then the job is gone', async ({ page, context }) => {
  const state = await setup(context);
  await openDashboard(page);
  await expect(jobs(page).getByRole('button', { name: /^Delete/ })).toHaveCount(1);

  await jobs(page).getByRole('button', { name: 'Delete Vertical 9:16' }).click();
  const dialog = confirmDialog(page, 'Delete this job?');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('can’t be undone');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(state.deletes).toHaveLength(0);

  await jobs(page).getByRole('button', { name: 'Delete Vertical 9:16' }).click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(jobs(page).getByRole('listitem')).toHaveCount(1);
  await expect(jobs(page).getByRole('listitem')).toContainText('Processing');
  expect(state.deletes).toEqual([ready]);
  const call = state.workspaceCalls.find((c) => c.url === `/api/v1/workspace/jobs/${ready}`);
  expect(call?.auth).toBe('Bearer token-0');
  expect(call?.cookie).toBeUndefined();
});

test('delete problems keep the job; 404 counts as already deleted', async ({ page, context }) => {
  const state = await setup(context);
  await openDashboard(page);
  await page.getByRole('link', { name: 'View all' }).click();
  const dialog = confirmDialog(page, 'Delete this job?');
  const remove = () => history(page).getByRole('button', { name: 'Delete Vertical 9:16' });

  state.deleteStatus = 503;
  await remove().click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(history(page).getByRole('alert')).toHaveText(
    'Couldn’t delete right now. Please try again.',
  );
  await expect(history(page).getByRole('listitem')).toHaveCount(2);

  state.deleteStatus = 409;
  await remove().click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(history(page).getByRole('alert')).toContainText('still processing');

  state.deleteStatus = 404;
  state.jobs = state.jobs.filter((j) => j.jobId !== ready); // gone, e.g. another tab
  await remove().click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(history(page).getByRole('listitem')).toHaveCount(1);
  await expect(history(page).getByRole('alert')).toHaveCount(0);
});

test('account page: profile, plan limits and sign out of all devices', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await openDashboard(page);
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page).toHaveURL(/\/dashboard\/account$/);
  await expect(page).toHaveTitle('Account — VideoOps');
  const profile = page.getByRole('region', { name: 'Profile' });
  await expect(profile).toContainText(email);
  await expect(profile).toContainText('Google');
  await expect(profile).toContainText('Member since');
  const limits = page.getByRole('region', { name: 'Plan limits' });
  await expect(limits).toContainText(/Jobs per day\s*10/);
  await expect(limits).toContainText(/Upload data per day\s*500\sMB/);
  await expect(limits).toContainText(/Largest video\s*100\sMB/);

  const other = await context.newPage();
  await other.goto('/dashboard');
  await expect(heading(other)).toBeVisible();

  await page.getByRole('button', { name: 'Sign out of all devices' }).click();
  const dialog = confirmDialog(page, 'Sign out of all devices?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(state.logoutAll).toHaveLength(0);

  await page.getByRole('button', { name: 'Sign out of all devices' }).click();
  await dialog.getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('status').first()).toContainText('signed out on all devices');
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await expect(other).toHaveURL(/\/$/);
  await expect(other.locator('header .account')).toHaveText('Sign in');
  expect(state.logoutAll).toEqual(['Bearer token-0']);
});

test('sign out of all devices: rate limit is explained; an expired token is refreshed first', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  await openDashboard(page);
  await page.getByRole('link', { name: 'Account' }).click();
  const button = page.getByRole('button', { name: 'Sign out of all devices' });
  const dialog = confirmDialog(page, 'Sign out of all devices?');

  state.logoutAllReplies = [429];
  await button.click();
  await dialog.getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(page.getByRole('alert')).toHaveText('Too many attempts. Try again in a minute.');
  await expect(page).toHaveURL(/\/dashboard\/account$/);

  // 401 from an expired access token: refresh once, retry, and the retry succeeds.
  state.logoutAllReplies = [401];
  await button.click();
  await dialog.getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(state.refreshes).toBe(1);
  expect(state.logoutAll).toEqual(['Bearer token-0', 'Bearer token-0', 'Bearer token-1']);
});

const start = (page: Page) => composer(page).getByRole('button', { name: 'Upload and convert' });
const issue = (page: Page) => composer(page).locator('.upload-issue');

test('plan: name, longest video and how long videos are kept', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan);
  await openDashboard(page);
  await expect(page.getByRole('region', { name: 'Usage' })).toContainText(
    'Videos are deleted 7 days after they’re converted.',
  );
  await page.getByRole('button', { name: 'New video' }).first().click();
  await expect(composer(page)).toContainText(/Up to 2\smin and 100\sMB each/);
  await page.getByRole('link', { name: 'Account' }).click();
  const limits = page.getByRole('region', { name: 'Plan limits' });
  await expect(limits).toContainText(/Plan\s*Free/);
  await expect(limits).toContainText(/Longest video\s*2\smin/);
  await expect(limits).toContainText(/Videos kept for\s*7 days/);
});

test('a video over the plan’s length is refused before uploading', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { maxVideoSeconds: 1 });
  await openDashboard(page);
  await page.getByRole('button', { name: 'New video' }).first().click();
  const picker = composer(page).locator('input[type=file]');
  await picker.setInputFiles('public/media/demo.mp4');
  await expect(issue(page)).toContainText(/Your plan allows up to 1\ssec\./);
  await expect(start(page)).toBeDisabled();

  // A file the browser can't read may still be uploaded: the server checks it.
  await picker.setInputFiles(clip);
  await expect(start(page)).toBeEnabled();
  await expect(issue(page)).toHaveCount(0);
  expect(state.uploads).toHaveLength(0);
});

test('a used-up limit stops the export before anything is uploaded', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan);
  await openDashboard(page);
  await chooseClip(page);
  await expect(start(page)).toBeEnabled();
  // Another device uses the last conversion of the day; this tab doesn't know yet.
  state.usage.jobsToday = state.usage.dailyJobLimit;
  await start(page).click();
  await expect(issue(page)).toContainText('all your conversions for today');
  await expect(start(page)).toBeDisabled();
  expect(state.uploads).toHaveLength(0);
});

test('a full queue: more can start once a conversion is done', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { activeJobs: 1, activeJobLimit: 1 });
  await openDashboard(page);
  await chooseClip(page);
  await expect(issue(page)).toContainText('Your queue is full');
  await expect(start(page)).toBeDisabled();
  state.usage.activeJobs = 0;
  state.jobs = [job(ready, 'VERTICAL', 'COMPLETED', true)];
  // The dashboard refreshes by itself while a job is running.
  await expect(start(page)).toBeEnabled({ timeout: 12000 });
  await expect(issue(page)).toHaveCount(0);
});

test('limits the API reports get their own message', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan);
  await openDashboard(page);
  await chooseClip(page);
  for (const [code, status, text] of [
    ['DAILY_UPLOADS', 429, 'today’s upload limit'],
    ['UPLOAD_TOO_LARGE', 400, 'larger than your plan allows'],
    ['PAUSED', 503, 'paused for now'],
    ['RATE_LIMIT_EXCEEDED', 429, 'Too many requests'],
  ] as const) {
    state.refuseUpload = { status, code };
    await start(page).click();
    await expect(issue(page)).toContainText(text);
  }
  state.refuseUpload = null;
  state.refuseJob = { status: 429, code: 'SITE_BUSY' };
  await start(page).click();
  await expect(issue(page)).toContainText('reached its conversion limit for today');
});

test('while paused, new exports are off but downloads and deletes stay', async ({
  page,
  context,
}) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { paused: true });
  await openDashboard(page);
  await expect(page.getByText('New uploads and conversions are paused')).toBeVisible();
  await expect(page.getByRole('button', { name: 'New video' }).first()).toBeDisabled();
  await expect(jobs(page).getByRole('button', { name: /^Download/ })).toBeEnabled();
  await expect(jobs(page).getByRole('button', { name: /^Delete/ })).toBeEnabled();
  state.usage.paused = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('New uploads and conversions are paused')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New video' }).first()).toBeEnabled();
});

test('failed jobs say why, ready ones say how long they are kept', async ({ page, context }) => {
  const state = await setup(context);
  const reason = 'This video is longer than your plan allows. Upload a shorter video.';
  const later = new Date(Date.now() + 5 * 86400000).toISOString();
  state.jobs = [
    { ...job(ready, 'VERTICAL', 'COMPLETED', true, 'ready.mp4'), expiresAt: later },
    {
      ...job(running, 'SQUARE', 'FAILED', false, 'long.mp4'),
      failureCode: 'VIDEO_TOO_LONG',
      failureReason: reason,
      expiresAt: later,
    },
  ];
  await openDashboard(page);
  const check = async (list: ReturnType<typeof jobs>) => {
    const done = list.getByRole('listitem').filter({ hasText: 'ready.mp4' });
    await expect(done).toContainText('Kept until');
    const failed = list.getByRole('listitem').filter({ hasText: 'long.mp4' });
    await expect(failed).toContainText(reason);
    await expect(failed).not.toContainText('Kept until');
  };
  await check(jobs(page));
  await page.getByRole('link', { name: 'View all' }).click();
  await check(history(page));
});

const named = (name: string) => ({ ...clip, name });
const queue = (page: Page) => composer(page).getByRole('list', { name: 'Chosen videos' });
const key = (end: string) => `uploads/a5b92b13-0000-4000-8000-0000000000${end}.mp4`;
// Both "Vertical" (the default) and "Square".
const twoFormats = (page: Page) => composer(page).getByText('Square 1:1').click();

test('bulk: each video uploads once and gets one job per format', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan);
  await openDashboard(page);
  await chooseClip(page, [named('one.mp4'), named('two.mp4')]);
  await expect(queue(page).getByRole('listitem')).toHaveCount(2);
  await expect(composer(page)).toContainText('Creates 2 conversions. You can start up to 2');
  await twoFormats(page);
  await expect(issue(page)).toContainText('This makes 4 conversions, but you have 2 free');
  state.usage.activeJobLimit = 10; // Like the API: the queue holds a whole day's jobs.
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(composer(page)).toContainText('Creates 4 conversions. You can start up to 8');
  await start(page).click();

  await expect(page.locator('.notice')).toContainText('4 conversions started');
  await expect(composer(page)).toHaveCount(0);
  expect(state.uploads.map((u) => u.fileName)).toEqual(['one.mp4', 'two.mp4']);
  expect(state.puts).toHaveLength(2);
  expect(state.created).toEqual([
    { objectKey: key('aa'), preset: 'VERTICAL', cropPosition: 50 },
    { objectKey: key('aa'), preset: 'SQUARE', cropPosition: 50 },
    { objectKey: key('ab'), preset: 'VERTICAL', cropPosition: 50 },
    { objectKey: key('ab'), preset: 'SQUARE', cropPosition: 50 },
  ]);
  await expect(jobs(page).getByRole('listitem')).toHaveCount(6);
});

test('bulk: a batch over the limit can’t start until it fits', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { jobsToday: 7, activeJobs: 0, activeJobLimit: 10 });
  await openDashboard(page);
  await chooseClip(page, [named('one.mp4'), named('two.mp4')]);
  await twoFormats(page);
  await expect(issue(page)).toContainText('This makes 4 conversions, but you have 3 left today.');
  await expect(start(page)).toBeDisabled();
  await composer(page).getByRole('button', { name: 'Remove two.mp4' }).click();
  await expect(issue(page)).toHaveCount(0);
  await expect(start(page)).toBeEnabled();
  // No format chosen: nothing to start.
  await composer(page).getByText('Vertical 9:16').click();
  await twoFormats(page);
  await expect(start(page)).toBeDisabled();
  expect(state.uploads).toHaveLength(0);
});

for (const code of ['DAILY_JOBS', 'ACTIVE_JOBS', 'MONTHLY_JOBS', 'SITE_BUSY'])
  test(`bulk: ${code} partway keeps what started; trying again only does the rest`, async ({
    page,
    context,
  }) => {
    const state = await setup(context);
    Object.assign(state.usage, plan, { activeJobLimit: 10 });
    state.refuseJob = { status: 429, code };
    state.acceptJobs = 3;
    await openDashboard(page);
    await chooseClip(page, [named('one.mp4'), named('two.mp4'), named('three.mp4')]);
    await twoFormats(page);
    await start(page).click();
    await expect(issue(page)).toContainText('3 of 6 conversions started.');
    await expect(issue(page)).toContainText(
      {
        DAILY_JOBS: 'all your conversions for today',
        ACTIVE_JOBS: 'Your queue is full',
        MONTHLY_JOBS: 'all your conversions for this month',
        SITE_BUSY: 'reached its conversion limit for today',
      }[code]!,
    );
    // The third video was never sent; the first is finished and gone from the list.
    expect(state.uploads).toHaveLength(2);
    await expect(queue(page).getByRole('listitem')).toHaveCount(2);
    await expect(queue(page)).toContainText('Already started: Vertical 9:16');

    state.refuseJob = null;
    await expect(composer(page)).toContainText('Creates 3 conversions.');
    await start(page).click();
    await expect(page.locator('.notice')).toContainText('3 conversions started');
    expect(state.uploads.map((u) => u.fileName)).toEqual(['one.mp4', 'two.mp4', 'three.mp4']);
    expect(state.created.map((c) => c.objectKey.slice(-6, -4) + c.preset[0])).toEqual([
      'aaV',
      'aaS',
      'abV',
      'abS',
      'acV',
      'acS',
    ]);
  });

test('bulk: one bad video doesn’t stop the others', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { activeJobLimit: 10 });
  await openDashboard(page);
  // Refused when chosen: not an MP4.
  await chooseClip(page, [named('one.mp4'), { ...clip, name: 'notes.mov' }]);
  await expect(issue(page)).toHaveText('notes.mov: Choose a non-empty MP4 file.');
  await expect(queue(page).getByRole('listitem')).toHaveCount(1);
  await composer(page)
    .locator('input[type=file]')
    .setInputFiles([named('two.mp4'), named('three.mp4')]);
  await expect(queue(page).getByRole('listitem')).toHaveCount(3);

  // Refused by the API for the second video only.
  await context.route('**/api/v1/workspace/jobs', (route) =>
    route.request().postDataJSON()?.objectKey === key('ab')
      ? route.fulfill({ status: 409, json: {} })
      : route.fallback(),
  );
  await start(page).click();
  await expect(issue(page)).toContainText('2 of 3 conversions started.');
  await expect(issue(page)).toContainText('two.mp4: The upload didn’t arrive complete.');
  await expect(queue(page).getByRole('listitem')).toHaveCount(1);
  expect(state.created.map((c) => c.objectKey)).toEqual([key('aa'), key('ac')]);
});

test('bulk: an unanswered job request warns before trying again', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan);
  await openDashboard(page);
  await chooseClip(page);
  await context.route('**/api/v1/workspace/jobs', (route) => route.abort('failed'));
  await start(page).click();
  await expect(issue(page)).toContainText('Check Recent jobs before you try again');
  expect(state.uploads).toHaveLength(1);
});

test('bulk: the batch carries on while visiting other pages', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { activeJobLimit: 10 });
  state.s3Delay = 700;
  await openDashboard(page);
  await chooseClip(page, [named('one.mp4'), named('two.mp4')]);
  await start(page).click();
  await page.getByRole('link', { name: 'Account' }).click();
  await expect.poll(() => state.created.length).toBe(2);
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.locator('.notice')).toContainText('2 conversions started');
  await expect(jobs(page).getByRole('listitem')).toHaveCount(4);
});

test('bulk: cancel and sign-out stop the rest', async ({ page, context }) => {
  const state = await setup(context);
  Object.assign(state.usage, plan, { activeJobLimit: 10 });
  await openDashboard(page);
  await chooseClip(page, [named('one.mp4'), named('two.mp4'), named('three.mp4')]);
  state.s3Delay = 600;
  await start(page).click();
  await expect.poll(() => state.uploads.length).toBe(2);
  await composer(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(issue(page)).toContainText('1 of 3 conversions started.');
  await expect(issue(page)).toContainText('Upload cancelled');
  await expect(queue(page).getByRole('listitem')).toHaveCount(2);

  await start(page).click();
  await expect.poll(() => state.uploads.length).toBe(3);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(1000);
  expect(state.uploads).toHaveLength(3);
  expect(state.created).toHaveLength(1);
  // The next person to sign in doesn't see the chosen files.
  await page.getByRole('button', { name: 'Get started' }).click();
  await google(page).click();
  await expect(heading(page)).toBeVisible();
  await page.getByRole('button', { name: 'New video' }).click();
  await expect(queue(page)).toHaveCount(0);
});
