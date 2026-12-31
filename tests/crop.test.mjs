import test from 'node:test';
import assert from 'node:assert/strict';
import { centerCrop, clampPosition, cropAxis, dragPosition, formats } from '../src/app/formats.ts';

const [landscape, square, vertical] = formats;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual}`);

test('the position moves the crop from one edge to the other', () => {
  const room = 1 - 81 / 256; // 16:9 to 9:16
  for (const [position, x] of [
    [0, 0],
    [25, room / 4],
    [50, room / 2],
    [100, room],
  ]) {
    const box = centerCrop(1920, 1080, vertical, position);
    near(box.x, x);
    near(box.width, 81 / 256);
    assert.equal(box.y, 0);
    assert.equal(box.height, 1);
  }
  // A tall video moves up and down instead.
  assert.equal(centerCrop(1080, 1920, square, 0).y, 0);
  near(centerCrop(1080, 1920, square, 100).y, 1 - 9 / 16);
  assert.equal(centerCrop(1080, 1920, square, 100).x, 0);
});

test('without a position the center is kept, as before', () => {
  for (const format of formats)
    assert.deepEqual(centerCrop(1920, 1080, format), centerCrop(1920, 1080, format, 50));
});

test('a crop moves in one direction, or not at all', () => {
  assert.equal(cropAxis(centerCrop(1920, 1080, vertical)), 'x');
  assert.equal(cropAxis(centerCrop(1080, 1920, landscape)), 'y');
  assert.equal(cropAxis(centerCrop(1920, 1080, landscape)), '');
  // 853×480 is 16:9 to within a pixel.
  assert.equal(cropAxis(centerCrop(853, 480, landscape)), '');
});

test('positions sent to the API are whole numbers from 0 to 100', () => {
  assert.deepEqual([-5, 0, 33.4, 33.6, 100, 250].map(clampPosition), [0, 0, 33, 34, 100, 100]);
});

test('dragging follows the pointer and stops at the edges', () => {
  assert.equal(dragPosition(50, 0, 200), 50);
  assert.equal(dragPosition(50, 50, 200), 75);
  assert.equal(dragPosition(50, -400, 200), 0);
  assert.equal(dragPosition(50, 400, 200), 100);
  assert.equal(dragPosition(50, 40, 0), 50); // No room to move.
});
