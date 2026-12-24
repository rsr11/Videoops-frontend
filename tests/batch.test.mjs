import test from 'node:test';
import assert from 'node:assert/strict';
import {
  batchIssue,
  conversions,
  jobsLeft,
  limitText,
} from '../src/app/workspace/workspace.models.ts';

const plain = (text) => text.replaceAll('\u00a0', ' ');
const usage = {
  jobsToday: 0,
  dailyJobLimit: 5,
  jobsThisMonth: 0,
  monthlyJobLimit: 30,
  activeJobs: 0,
  activeJobLimit: 5,
  uploadsToday: 0,
  dailyUploadLimit: 10,
  reservedUploadBytesToday: 0,
  dailyUploadByteLimit: 500 * 1024 * 1024,
};

test('a limit that is used up is found before uploading', () => {
  assert.equal(batchIssue(usage), '');
  assert.equal(batchIssue({ ...usage, paused: true, jobsToday: 5 }), limitText('PAUSED'));
  assert.equal(batchIssue({ ...usage, jobsToday: 5 }), limitText('DAILY_JOBS'));
  assert.equal(batchIssue({ ...usage, jobsThisMonth: 30 }), limitText('MONTHLY_JOBS'));
  assert.equal(batchIssue({ ...usage, activeJobs: 5 }), limitText('ACTIVE_JOBS'));
  assert.equal(batchIssue({ ...usage, uploadsToday: 10 }), limitText('DAILY_UPLOADS'));
});

test('a batch must fit in what is left of every limit', () => {
  const mb = 1024 * 1024;
  const batch = { jobs: 4, uploads: 2, bytes: 100 * mb };
  assert.equal(batchIssue(usage, batch), '');
  assert.equal(batchIssue({ ...usage, jobsToday: 1 }, batch), '');
  assert.equal(
    batchIssue({ ...usage, jobsToday: 2 }, batch),
    'This makes 4 conversions, but you have 3 left today. Remove a video or a format.',
  );
  assert.match(batchIssue({ ...usage, jobsThisMonth: 28 }, batch), /you have 2 left this month/);
  assert.match(batchIssue({ ...usage, activeJobs: 2 }, batch), /you have 3 free in your queue/);
  assert.equal(
    batchIssue({ ...usage, uploadsToday: 9 }, batch),
    'You chose 2 videos, but you can upload 1 more today.',
  );
  assert.equal(
    plain(batchIssue({ ...usage, reservedUploadBytesToday: 450 * mb }, batch)),
    'That’s 100 MB to upload, but you have 50 MB left today.',
  );
  // Videos that are already uploaded need no upload allowance.
  assert.equal(batchIssue({ ...usage, uploadsToday: 10 }, { jobs: 1, uploads: 0, bytes: 0 }), '');
});

test('jobs left is the tightest of the day, month and queue limits', () => {
  assert.equal(jobsLeft(usage), 5);
  assert.equal(jobsLeft({ ...usage, jobsToday: 1, activeJobs: 3 }), 2);
  assert.equal(jobsLeft({ ...usage, jobsThisMonth: 29 }), 1);
  assert.equal(jobsLeft({ ...usage, jobsToday: 9 }), 0);
  assert.deepEqual([1, 6].map(conversions), ['1 conversion', '6 conversions']);
});
