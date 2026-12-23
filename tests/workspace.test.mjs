import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blockedBy,
  checkLength,
  checkVideo,
  failureText,
  formatBytes,
  formatDate,
  formatDuration,
  isActive,
  isDeletable,
  isCreatedJob,
  isUploadTicket,
  jobTitle,
  keptUntil,
  limitText,
  planLabel,
  uploadFileName,
  uploadHeaders,
  isDownloadLink,
  isJobPage,
  isUsage,
  presetLabel,
  statusLabel,
} from '../src/app/workspace/workspace.models.ts';

test('preset and status labels match the backend enums', () => {
  assert.deepEqual(['VERTICAL', 'SQUARE', 'LANDSCAPE', 'OTHER'].map(presetLabel), [
    'Vertical 9:16',
    'Square 1:1',
    'Landscape 16:9',
    'OTHER',
  ]);
  assert.deepEqual(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].map(statusLabel), [
    'Queued',
    'Processing',
    'Ready',
    'Failed',
  ]);
});

test('byte sizes are readable', () => {
  assert.deepEqual(
    [null, -1, 0, 1023, 1536, 5 * 1024 ** 2, 524288000, 3 * 1024 ** 3].map(formatBytes),
    ['—', '—', '0 B', '1023 B', '1.5 KB', '5.0 MB', '500 MB', '3.0 GB'].map((s) =>
      s.replace(' ', '\u00a0'),
    ),
  );
});

test('responses are checked before use', () => {
  assert.ok(isJobPage({ items: [{ jobId: 'a', status: 'PENDING' }], hasNext: false }));
  assert.ok(!isJobPage({ items: [{ status: 'PENDING' }], hasNext: false }));
  assert.ok(!isJobPage(null));
  assert.ok(isUsage({ jobsToday: 1, dailyJobLimit: 10, jobsThisMonth: 1, monthlyJobLimit: 100 }));
  assert.ok(!isUsage({ jobsToday: '1' }));
  assert.ok(isDownloadLink({ downloadUrl: 'https://bucket.s3.amazonaws.com/x' }));
  assert.ok(!isDownloadLink({ downloadUrl: 'javascript:alert(1)' }));
  assert.ok(!isDownloadLink({ downloadUrl: 'http://example.org/x' }));
});
test('uploads must be non-empty MP4s up to 100 MB', () => {
  const mb = 1024 * 1024;
  assert.equal(checkVideo({ name: 'clip.mp4', size: 5 * mb }), '');
  assert.equal(checkVideo({ name: 'CLIP.MP4', size: 100 * mb }), '');
  assert.equal(checkVideo({ name: 'clip.mp4', size: 100 * mb + 1 }), 'Videos can be up to 100 MB.');
  assert.equal(checkVideo({ name: 'clip.mp4', size: 0 }), 'Choose a non-empty MP4 file.');
  assert.equal(checkVideo({ name: 'clip.mov', size: mb }), 'Choose a non-empty MP4 file.');
});

test('S3 upload headers skip the ones the browser controls', () => {
  assert.deepEqual(
    uploadHeaders({
      'content-length': ['5'],
      'content-type': ['video/mp4'],
      host: ['bucket.s3.amazonaws.com'],
      'if-none-match': ['*'],
    }),
    [
      ['content-type', 'video/mp4'],
      ['if-none-match', '*'],
    ],
  );
});

test('upload tickets and created jobs are checked before use', () => {
  const ticket = {
    objectKey: 'uploads/a.mp4',
    uploadUrl: 'https://bucket.s3.amazonaws.com/uploads/a.mp4?X-Amz-Signature=x',
    expiresAt: '2026-12-19T10:00:00Z',
    requiredHeaders: { 'content-type': ['video/mp4'] },
  };
  assert.ok(isUploadTicket(ticket));
  assert.ok(!isUploadTicket({ ...ticket, uploadUrl: 'http://bucket/x' }));
  assert.ok(!isUploadTicket({ ...ticket, requiredHeaders: { a: 'b' } }));
  assert.ok(isCreatedJob({ id: 'x', status: 'PENDING' }));
  assert.ok(!isCreatedJob({ jobId: 'x', status: 'PENDING' }));
});
test('only queued and processing jobs count as active', () => {
  assert.deepEqual(
    ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].map((status) => isActive({ status })),
    [true, true, false, false],
  );
});

test('dates the API sends are shown; anything else is left blank', () => {
  assert.notEqual(formatDate('2026-12-19T09:30:00Z'), '');
  assert.equal(formatDate('not a date'), '');
});

test('jobs are labelled by file name, or by format for older jobs', () => {
  assert.equal(
    jobTitle({ preset: 'SQUARE', sourceFileName: 'Summer Sale.mp4' }),
    'Summer Sale.mp4',
  );
  assert.equal(jobTitle({ preset: 'SQUARE', sourceFileName: null }), 'Square 1:1');
  assert.equal(jobTitle({ preset: 'SQUARE', sourceFileName: '   ' }), 'Square 1:1');
  assert.equal(jobTitle({ preset: 'VERTICAL' }), 'Vertical 9:16');
});

test('file names over the API limit are left out of the upload request', () => {
  assert.equal(uploadFileName('clip.mp4'), 'clip.mp4');
  assert.equal(uploadFileName('a'.repeat(1020) + '.mp4'), 'a'.repeat(1020) + '.mp4');
  assert.equal(uploadFileName('a'.repeat(1021) + '.mp4'), undefined);
  assert.equal(uploadFileName(''), undefined);
});

test('only finished jobs can be deleted', () => {
  assert.deepEqual(
    ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].map((status) => isDeletable({ status })),
    [false, false, true, true],
  );
});

const plain = (text) => text.replaceAll('\u00a0', ' ');

test('the size and length limits come from the plan', () => {
  const mb = 1024 * 1024;
  assert.equal(checkVideo({ name: 'a.mp4', size: 51 * mb }, 50 * mb), 'Videos can be up to 50 MB.');
  assert.deepEqual([45, 60, 90, 120, 600].map(formatDuration).map(plain), [
    '45 sec',
    '1 min',
    '1 min 30 sec',
    '2 min',
    '10 min',
  ]);
  assert.equal(checkLength(120.4, 120), '');
  assert.equal(
    plain(checkLength(150, 120)),
    'This video is 2 min 30 sec long. Your plan allows up to 2 min.',
  );
  // Just over the limit must not read "2 min long, up to 2 min".
  assert.equal(
    plain(checkLength(120.6, 120)),
    'This video is 2 min 1 sec long. Your plan allows up to 2 min.',
  );
  // Unknown length or limit: the server decides.
  assert.equal(checkLength(null, 120), '');
  assert.equal(checkLength(500, undefined), '');
  assert.equal(plain(formatDuration(119.7)), '2 min');
});

test('a limit that is used up is found before uploading', () => {
  const usage = {
    jobsToday: 0,
    dailyJobLimit: 5,
    jobsThisMonth: 0,
    monthlyJobLimit: 30,
    activeJobs: 0,
    activeJobLimit: 1,
    uploadsToday: 0,
    dailyUploadLimit: 10,
    reservedUploadBytesToday: 0,
    dailyUploadByteLimit: 500,
  };
  assert.equal(blockedBy(usage, 500), '');
  assert.equal(blockedBy({ ...usage, paused: true, jobsToday: 5 }), 'PAUSED');
  assert.equal(blockedBy({ ...usage, jobsToday: 5 }), 'DAILY_JOBS');
  assert.equal(blockedBy({ ...usage, jobsThisMonth: 30 }), 'MONTHLY_JOBS');
  assert.equal(blockedBy({ ...usage, activeJobs: 1 }), 'ACTIVE_JOBS');
  assert.equal(blockedBy({ ...usage, uploadsToday: 10 }), 'DAILY_UPLOADS');
  assert.equal(blockedBy({ ...usage, reservedUploadBytesToday: 100 }, 401), 'DAILY_UPLOADS');
});

test('every limit code from the API has its own text', () => {
  const codes = [
    'DAILY_JOBS',
    'MONTHLY_JOBS',
    'ACTIVE_JOBS',
    'DAILY_UPLOADS',
    'SITE_BUSY',
    'UPLOAD_TOO_LARGE',
    'PAUSED',
    'RATE_LIMIT_EXCEEDED',
  ];
  const texts = codes.map(limitText);
  assert.ok(texts.every(Boolean));
  assert.equal(new Set(texts).size, codes.length);
  assert.equal(limitText('SOMETHING_NEW'), '');
});

test('failed jobs say why; finished ones say how long they are kept', () => {
  assert.equal(failureText({ status: 'FAILED', failureReason: 'Too long.' }), 'Too long.');
  assert.equal(failureText({ status: 'FAILED' }), 'This video couldn’t be converted.');
  assert.equal(failureText({ status: 'COMPLETED', failureReason: null }), '');
  const expiresAt = '2026-12-30T10:00:00Z';
  const at = Date.parse(expiresAt);
  assert.equal(keptUntil({ expiresAt }, at - 1), 'Kept until ' + formatDate(expiresAt));
  assert.equal(keptUntil({ expiresAt }, at), 'Being deleted soon');
  assert.equal(keptUntil({ expiresAt: null }), '');
  assert.equal(keptUntil({}), '');
});

test('plans have readable names', () => {
  assert.deepEqual(['FREE', 'PRO', 'AGENCY', 'OTHER'].map(planLabel), [
    'Free',
    'Pro',
    'Agency',
    'OTHER',
  ]);
});
