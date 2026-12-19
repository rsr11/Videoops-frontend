import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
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
