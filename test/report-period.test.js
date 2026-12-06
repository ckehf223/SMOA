import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjacentWeek, calendarPeriod } from '../frontend/assets/modules/report-view.js';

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

test('주 이동은 현재 선택 주를 기준으로 연속 이동하며 모든 주 시작 요일을 따른다', () => {
  for (let firstDay = 0; firstDay < 7; firstDay++) {
    const current = calendarPeriod('week', firstDay, '2026-12-07');
    const previous = adjacentWeek(...current, -1, firstDay);
    const earlier = adjacentWeek(...previous, -1, firstDay);
    assert.equal(Date.parse(previous[0]) - Date.parse(current[0]), -7 * 86400000);
    assert.equal(Date.parse(earlier[0]) - Date.parse(previous[0]), -7 * 86400000);
    assert.equal(new Date(previous[0]).getUTCDay(), firstDay);
    assert.deepEqual(adjacentWeek(...earlier, 1, firstDay), previous);
    assert.deepEqual(adjacentWeek(...previous, 1, firstDay), current);
  }
});

test('토~금 주 이동은 월·연·윤일 경계와 단일 날짜·전체 기간을 처리한다', () => {
  assert.deepEqual(adjacentWeek('2027-01-02', '2027-01-08', -1, 6), ['2026-12-26', '2027-01-01']);
  assert.deepEqual(adjacentWeek('2024-02-24', '2024-03-01', 1, 6), ['2024-03-02', '2024-03-08']);
  assert.deepEqual(adjacentWeek('2026-12-07', '2026-12-07', -1, 6), ['2026-11-28', '2026-12-04']);
  assert.deepEqual(adjacentWeek('', '', -1, 6, '2026-12-07'), ['2026-11-28', '2026-12-04']);
  assert.deepEqual(adjacentWeek('', '2026-12-07', 1, 6), ['2026-12-12', '2026-12-18']);
  assert.deepEqual(adjacentWeek('2026-12-01', '2026-12-31', 1, 6), ['2026-12-05', '2026-12-11']);
});
