import test from 'node:test';
import assert from 'node:assert/strict';
import { changeFor, growthBreakdown, nextStep, pairGroups, stageReview } from '../frontend/assets/modules/growth-model.js';
import { reportQuery, scopeQuery } from '../frontend/assets/modules/performance-filters.js';

const row = (selection, findings, group = '가상', district = '가 / 1구역') =>
  ({ selection, group, district, values: { findings, manpik: 1 } });
const report = {
  current: { rows: [row('a', 22), row('b', 9), row('c', 7), row('d', 19), row('f', 13), row('g', 0)] },
  previous: { rows: [row('b', 21), row('a', 12, '예전 이름'), row('e', 6), row('c', 7), row('f', 9), row('g', 0)] },
};

test('성장 분석은 같은 이름과 변경된 이름을 조회 키로 구별하고 이전에만 있던 항목도 포함한다', () => {
  const pairs = pairGroups(report);
  assert.equal(pairs.length, 7);
  assert.equal(pairs[0].group, '가상');
  assert.equal(pairs[0].previous.findings, 12);
  assert.equal(pairs[1].previous.findings, 21);
  assert.deepEqual(changeFor(pairs.at(-1), 'findings'),
    { previous: 6, current: 0, delta: -6, rate: -100, direction: 'down' });
});

test('반 미지정의 빈 키도 양쪽을 연결하고 두 기간이 빈 경우 비교 행을 만들지 않는다', () => {
  const paired = pairGroups({ current: { rows: [row('', 7)] }, previous: { rows: [row('', 2)] } });
  assert.equal(paired.length, 1);
  assert.equal(changeFor(paired[0], 'findings').rate, 250);
  assert.deepEqual(pairGroups({ current: { rows: [] }, previous: { rows: [] } }), []);
});

test('변화 분류는 유지와 양쪽 0건을 나누고, 전주 0건일 때 증감률을 만들지 않는다', () => {
  const result = growthBreakdown(pairGroups(report), 'findings');
  assert.deepEqual(result.counts, { up: 3, down: 2, steady: 1, zero: 1 });
  assert.equal(result.gained, 33);
  assert.equal(result.lost, 18);
  assert.equal(result.gained - result.lost, 70 - 55);
  assert.deepEqual(result.rows[0].change, { current: 19, previous: 0, delta: 19, rate: null, direction: 'up' });
  assert.equal(result.rows.find(r => r.selection === 'c').change.rate, 0);
  assert.equal(result.rows.find(r => r.selection === 'g').change.rate, null);
  assert.equal(growthBreakdown(pairGroups(report), 'manpik').counts.steady, 5);
});

test('단계별 증가와 감소, 최대 감소분 한 곳 회복 시 전체 실적을 각각 계산한다', () => {
  const review = stageReview({ current: { findings: 70, manpik: 32 }, previous: { findings: 55, manpik: 35 } },
    [{ key: 'findings' }, { key: 'manpik' }, { key: 'findA' }], 'findings');
  assert.equal(review.rising.length, 1);
  assert.equal(review.falling[0].key, 'manpik');
  assert.equal(review.next.delta, -3);
  const result = nextStep(review.selected, growthBreakdown(pairGroups(report), 'findings'));
  assert.equal(result.type, 'group');
  assert.equal(result.lag.selection, 'b');
  assert.equal(result.count, 82);
  assert.deepEqual(nextStep(review.next), { type: 'recover', count: 35 });
  assert.deepEqual(nextStep(review.selected), { type: 'increase', count: 71 });
});

test('성장 분석은 일반 조회와 필터를 공유하고 기간은 서버에서 지정한다', () => {
  const controls = { district: { value: '["R3","D1"]' }, ageFrom: { name: 'ageFrom', value: '20' }, ageTo: { name: 'ageTo', value: '30' },
    member: { name: 'member', value: 'key' }, classification: { name: 'classification', value: '노방' } };
  const filters = scopeQuery(controls);
  assert.deepEqual(Object.fromEntries(filters), {
    regionCode: 'R3', districtCode: 'D1', ageFrom: '20', ageTo: '30', member: 'key', classification: '노방',
  });
  assert.equal(String(reportQuery({ ...controls, from: { value: '' }, to: { value: '' } })), 'allPeriod=true&' + filters);
  assert.equal(scopeQuery({ ...controls, ageUnknown: { checked: true } }).has('ageFrom'), false);
  assert.throws(() => scopeQuery({ ...controls, ageTo: { name: 'ageTo', value: '5' } }), /최대 나이/);
});
