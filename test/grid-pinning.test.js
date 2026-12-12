import test from 'node:test';
import assert from 'node:assert/strict';
import { gridPinning } from '../frontend/assets/js/grid-pinning.js';

test('freezes the requested visible prefix and uses actual widths', () => {
  assert.deepEqual(gridPinning([0,1,2,3], [100,140,90,120], 3, 900), {count:3,offsets:[0,100,240,null]});
});
test('column moves keep sticky offsets in the visible order', () => {
  assert.deepEqual(gridPinning([0,2,1,3], [100,140,90,120], 3, 900), {count:3,offsets:[0,190,100,null]});
});
test('unfreezing removes every sticky offset', () => {
  assert.deepEqual(gridPinning([0,1,2], [100,120,130], 0, 900), {count:0,offsets:[null,null,null]});
});
test('a narrow viewport keeps a scrollable area and wider views restore the requested prefix', () => {
  assert.equal(gridPinning([0,1,2,3], [106,156,108,124], 4, 390).count, 2);
  assert.equal(gridPinning([0,1,2,3], [106,156,108,124], 4, 320).count, 1);
  assert.equal(gridPinning([0,1,2,3], [106,156,108,124], 4, 900).count, 4);
});
test('an oversized first column cannot cover the entire scrollable viewport', () => {
  assert.deepEqual(gridPinning([0,1,2], [1600,120,130], 3, 390), {count:0,offsets:[null,null,null]});
  assert.deepEqual(gridPinning([0,1,2], [1600,120,130], 3, 2000), {count:3,offsets:[0,1600,1720]});
});
test('pinning always leaves the minimum scrolling area, including after a reordered large column', () => {
  assert.deepEqual(gridPinning([1,0,2], [106,300,120], 2, 390), {count:0,offsets:[null,null,null]});
  assert.deepEqual(gridPinning([0,1,2], [106,156,120], 2, 262), {count:1,offsets:[0,null,null]});
  assert.deepEqual(gridPinning([0,1], [106,156], 1, 100), {count:0,offsets:[null,null]});
});
