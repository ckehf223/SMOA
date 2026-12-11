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
test('resizing recalculates offsets and at least the first selected column remains readable', () => {
  assert.deepEqual(gridPinning([0,1,2], [1600,120,130], 3, 390), {count:1,offsets:[0,null,null]});
});
