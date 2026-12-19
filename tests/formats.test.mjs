import test from 'node:test';
import assert from 'node:assert/strict';
import { formats, centerCrop, clock } from '../src/app/formats.ts';

for (const [w, h] of [
  [1920, 1080],
  [720, 1280],
  [1080, 1080],
  [853, 480],
  [3840, 2160],
]) {
  test('Centered, edge-to-edge crop for ' + w + 'x' + h, () => {
    for (const f of formats) {
      const c = centerCrop(w, h, f);
      assert.ok(c.width === 1 || c.height === 1);
      assert.ok(c.x >= 0 && c.y >= 0);
      assert.ok(Math.abs((c.width * w) / (c.height * h) - f.width / f.height) < 1e-10);
      assert.equal(c.x * 2 + c.width, 1);
      assert.equal(c.y * 2 + c.height, 1);
    }
  });
}
test('Landscape to vertical retains the center 81/256', () => {
  assert.equal(centerCrop(16, 9, formats[2]).width, 81 / 256);
});
test('Unavailable video dimensions are rejected', () =>
  assert.throws(() => centerCrop(0, 0, formats[1]), RangeError));
test('Player time formatting', () =>
  assert.deepEqual([0, 3.7, 65, 120].map(clock), ['0:00', '0:03', '1:05', '2:00']));
