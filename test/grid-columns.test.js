import assert from 'node:assert/strict';
import test from 'node:test';
import { fillGridSpace } from '../frontend/assets/js/grid-columns.js';

test('줄인 열의 너비를 유지하고 숨긴 열을 건너뛰어 남는 너비만 비례 배분한다', () => {
  const widths = [80, 0, 100, 200];
  fillGridSpace(widths, 60, new Set([0]));
  assert.deepEqual(widths, [80, 0, 120, 240]);
});

test('표가 화면보다 넓을 때는 늘린 열과 가로 스크롤을 유지한다', () => {
  const widths = [80, 200, 150];
  fillGridSpace(widths, -40, new Set([1]));
  assert.deepEqual(widths, [80, 200, 150]);
});

test('모든 열의 너비를 지정해도 빈틈이나 반올림 오차 없이 채운다', () => {
  const widths = [100, 100, 0, 100];
  fillGridSpace(widths, 7, new Set([0, 1, 3]));
  assert.equal(widths[2], 0);
  assert.equal(widths.reduce((a, b) => a + b, 0), 307);
});
