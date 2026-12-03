import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarPeriod } from '../frontend/assets/modules/report-view.js';

test('사후 어제·오늘 기간은 한국 날짜의 하루만 선택하고 월·연·윤일 경계를 지킨다', () => {
  for (const [day, yesterday] of [
    ['2026-12-03', '2026-12-02'], ['2027-01-01', '2026-12-31'], ['2024-03-01', '2024-02-29'],
  ]) {
    assert.deepEqual(calendarPeriod('today', 0, day), [day, day]);
    assert.deepEqual(calendarPeriod('yesterday', 0, day), [yesterday, yesterday]);
  }
  const original = Date.now;
  try {
    Date.now = () => Date.parse('2026-12-02T15:01:00Z');
    assert.deepEqual(calendarPeriod('today'), ['2026-12-03', '2026-12-03']);
    assert.deepEqual(calendarPeriod('yesterday'), ['2026-12-02', '2026-12-02']);
  } finally { Date.now = original; }
});

test('사후 지난주·금주는 설정된 주 시작 요일을 유지한다', () => {
  assert.deepEqual(calendarPeriod('week', 0, '2026-12-03'), ['2026-11-29', '2026-12-05']);
  assert.deepEqual(calendarPeriod('lastWeek', 0, '2026-12-03'), ['2026-11-22', '2026-11-28']);
  assert.deepEqual(calendarPeriod('week', 1, '2026-12-03'), ['2026-11-30', '2026-12-06']);
  assert.deepEqual(calendarPeriod('lastWeek', 1, '2026-12-03'), ['2026-11-23', '2026-11-29']);
});
