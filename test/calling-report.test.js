import assert from 'node:assert/strict';
import test from 'node:test';
import { callingReportText, initialReportDay, reportQuery } from '../frontend/assets/modules/calling-report.js';

const query = new URLSearchParams('from=2026-12-01&to=2026-12-31&caller=가상&regionCode=R1&districtCode=D1&result=만픽&search=예시');
const connected = [{ caller: '가상콜러', introducer: '가상인도', personName: '가상대상' }];
function summary(counts, successes) {
  const sum = values => values.reduce((total, value) => total + value, 0);
  const byRound = ['신규', '1차', '2차', '3차', '4차', '당일콜링', '추가회차'].map((roundLabel, index) =>
    ({ roundLabel, count: counts[index] || 0, successes: successes[index] || 0 }));
  return { byRound, totals: { count: sum(counts), successes: sum(successes) }, connected };
}

test('daily calling text follows the requested spacing, weekday, round order and connected names', () => {
  const data = summary([4, 5, 7, 4, 36, 1], [0, 1]);
  assert.equal(callingReportText(data, reportQuery(query, '2026-12-15', false)), `< 콜링 결과 보고 >
날짜: 12.15(화)

✔️신규콜링 4건 중 0건 연결
✔️1차콜링 5건 중 1건 연결
✔️2차콜링 7건 중 0건 연결
✔️3차콜링 4건 중 0건 연결
✔️4차콜링 36건 중 0건 연결
✔️당일콜링 1건 중 0건 연결

가상콜러/가상인도/가상대상

🔺 총 57건 중 1건 연결 (2%)`);
});

test('weekly totals run Saturday through Friday and exclude connected names', () => {
  const data = summary([6, 5, 7, 4, 61, 1], [0, 1, 0, 0, 1]);
  for (const day of ['2026-12-12', '2026-12-15', '2026-12-18']) {
    assert.equal(callingReportText(data, reportQuery(query, day, true)), `<콜링 결과 누적 보고>
날짜: 12.12 ~ 12.18 (토-금)

✔️신규콜링 6건 중 0건 연결
✔️1차콜링 5건 중 1건 연결
✔️2차콜링 7건 중 0건 연결
✔️3차콜링 4건 중 0건 연결
✔️4차콜링 61건 중 1건 연결
✔️당일콜링 1건 중 0건 연결

🔺 총 84건 중 2건 연결 (2%)`);
  }
});

test('report dates do not change the visible query or drop filters, even across a year boundary', () => {
  const week = reportQuery(query, '2027-01-01', true);
  assert.deepEqual(Object.fromEntries(week), { ...Object.fromEntries(query), from: '2026-12-26', to: '2027-01-01' });
  assert.equal(initialReportDay(query, '2026-12-19'), '2026-12-19');
  assert.equal(initialReportDay(query, '2027-01-01'), '2026-12-31');
  assert.equal(initialReportDay(query, '2026-11-30'), '2026-12-01');
  assert.equal(initialReportDay(new URLSearchParams(), '2026-12-15'), '2026-12-15');
});

test('custom rounds and every connection are included once, with a placeholder for a missing name', () => {
  const data = summary([1], [1]);
  data.byRound.push({ roundLabel: '5차', count: 7, successes: 1 });
  data.totals = { count: 8, successes: 2 };
  data.connected = [...connected, { caller: '예시', introducer: null, personName: '대상\n둘' }];
  const text = callingReportText(data, reportQuery(query, '2026-12-15', false));
  assert.ok(text.endsWith('✔️5차콜링 7건 중 1건 연결\n\n가상콜러/가상인도/가상대상\n예시/미입력/대상 둘\n\n🔺 총 8건 중 2건 연결 (25%)'));
});

test('daily and weekly reports omit empty rounds but keep attempts with no connections', () => {
  for (const weekly of [false, true]) {
    const params = reportQuery(query, '2027-01-03', weekly);
    const text = callingReportText({ ...summary([0, 3], []), connected: [] }, params);
    assert.deepEqual(text.split('\n').slice(3), ['✔️1차콜링 3건 중 0건 연결', '', '🔺 총 3건 중 0건 연결 (0%)']);
    const empty = callingReportText({ ...summary([], []), connected: [] }, params);
    assert.deepEqual(empty.split('\n').slice(1), [
      weekly ? '날짜: 01.02 ~ 01.08 (토-금)' : '날짜: 01.03(일)', '', '🔺 총 0건 중 0건 연결 (0%)',
    ]);
  }
});
