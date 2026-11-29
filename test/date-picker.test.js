import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDay, shiftDay, shiftMonth } from '../frontend/assets/js/date-picker.js';

test('달력의 숫자·구분자 직접 입력을 같은 실제 날짜로 변환한다', () => {
  for (const value of ['20240229', '2024/2/29', '2024.2.29', ' 2024-02-29 ']) {
    assert.equal(normalizeDay(value), '2024-02-29');
  }
  for (const invalid of ['2023-02-29', '20261131', '2024-00-01', '0000-12-31', '2024-02']) {
    assert.equal(normalizeDay(invalid), '');
  }
  assert.equal(normalizeDay('0001-01-01'), '0001-01-01');
});

test('달력의 월·연 이동이 월말과 지원 범위를 지킨다', () => {
  assert.equal(shiftMonth('2024-03-31', -1), '2024-02-29');
  assert.equal(shiftMonth('2024-02-29', 12), '2025-02-28');
  assert.equal(shiftMonth('2026-12-31', 1), '2027-01-31');
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftDay('0001-01-01', -1), '');
  assert.equal(shiftMonth('9999-12-31', 1), '');
});
