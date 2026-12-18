import assert from 'node:assert/strict';
import test from 'node:test';
import {
  candidatePriority, chunk, classifyCandidate, countByPerson, distribute, isFinalResult, koreaDay, myTask, roundDone,
} from '../frontend/assets/modules/calling-distribute-model.js';

const round = (code, name, id) => ({ code, callerName: name, callerEmployeeId: id });

test('신규·다음 회차·미완료·제외를 구분한다', () => {
  assert.deepEqual(classifyCandidate({ rounds: [], callResult: '' }).reason, 'new');
  assert.equal(classifyCandidate({ rounds: [], callResult: '' }).roundCode, '1');
  const next = classifyCandidate({ rounds: [round('1', 'A', '11')], roundResults: { 1: { result: '부재' } }, callResult: '부재' });
  assert.equal(next.reason, 'next');
  assert.equal(next.roundCode, '2');
  assert.equal(next.previousCallerId, '11');
  const pending = classifyCandidate({ rounds: [round('1', 'A', '11'), round('2', 'B', '12')], roundResults: { 1: { result: '부재' } }, callResult: '부재' });
  assert.equal(pending.reason, 'pending');
  assert.equal(pending.roundCode, '2');
  assert.equal(pending.currentCaller, 'B');
  assert.equal(classifyCandidate({ rounds: [], callResult: '만남픽스' }).reason, 'excluded');
  assert.equal(classifyCandidate({ rounds: [], callResult: '다른 번호' }).reason, 'excluded');
  const five = classifyCandidate({ rounds: ['1', '2', '3', '4', '5'].map(c => round(c, 'A', '1')), roundResults: { 5: { result: '부재' } }, callResult: '부재' });
  assert.equal(five.reason, 'excluded');
});

test('콜링 상태·결과만 있고 통화 연결이 없는 최신 차수는 미완료로 본다', () => {
  const legacy = { rounds: [round('1', 'A'), round('2', 'B')], callStatus: '2차', callResult: '부재' };
  assert.equal(roundDone(legacy, '1'), true);
  assert.equal(roundDone(legacy, '2'), false);
  assert.equal(classifyCandidate(legacy).reason, 'pending');
  assert.equal(classifyCandidate({ rounds: [round('1', 'A')], callStatus: '1차', callResult: '재콜링 요청' }).reason, 'pending');
});

test('재콜링 요청은 우선순위가 가장 높다', () => {
  const callback = { rounds: [round('1', 'A', '1')], roundResults: { 1: {} }, callResult: '재콜링 요청' };
  const fresh = { rounds: [], callResult: '' };
  assert.ok(candidatePriority(callback) < candidatePriority(fresh));
  assert.equal(isFinalResult('재콜링 요청'), false);
});

test('남은 건을 고려해 배분 후 업무량을 맞춘다', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: String(i), priority: i }));
  const people = [{ id: 'A', load: 8, limit: 20 }, { id: 'B', load: 2, limit: 20 }, { id: 'C', load: 0, limit: 20 }];
  const { assignments, unassigned } = distribute(items, people);
  const counts = countByPerson(assignments);
  assert.equal(unassigned.length, 0);
  const after = [counts.get('A') + 8, counts.get('B') + 2, counts.get('C')];
  assert.ok(Math.max(...after) - Math.min(...after) <= 1, String(after));
  assert.equal(counts.get('A') + counts.get('B') + counts.get('C'), 30);
});

test('상한을 넘는 건은 남기고 고정 배분과 이전 담당자를 존중한다', () => {
  const items = [{ id: '1', priority: 0, previousId: 'B' }, { id: '2', priority: 1 }, { id: '3', priority: 2 }];
  const { assignments, unassigned } = distribute(items, [{ id: 'A', limit: 1, fixed: ['3'] }, { id: 'B', limit: 1 }], { useLoad: false });
  assert.equal(assignments.get('3'), 'A');
  assert.equal(assignments.get('1'), 'B');
  assert.deepEqual(unassigned, ['2']);
});

test('콜링자 본인의 최신 담당 차수와 완료 여부', () => {
  const row = { rounds: [round('1', 'A', '1'), round('2', 'B', '2')], roundResults: { 1: { result: '부재' } } };
  assert.deepEqual(myTask(row, '2', 'B'), { roundCode: '2', done: false, result: null });
  assert.equal(myTask(row, '1', 'A').done, true);
  assert.equal(myTask(row, '3', 'C'), null);
  assert.equal(myTask({ rounds: [round('1', 'B')] }, '9', 'B').roundCode, '1');
});

test('보조 함수', () => {
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]]);
  assert.equal(koreaDay(new Date('2026-12-17T16:00:00Z')), '2026-12-18');
  assert.equal(koreaDay(new Date('2026-12-17T16:00:00Z'), -1), '2026-12-17');
});

test('노션에서 옮긴 차수 결과는 끝난 차수로 본다', () => {
  const r = (code, id) => ({ code, callerName: '콜' + id, callerEmployeeId: id });
  const row = { rounds: [r('1', '1'), r('2', '2')], roundMigrated: { '1': '부재', '2': '부재' }, callResult: '부재' };
  assert.equal(roundDone(row, '2'), true);
  assert.deepEqual(myTask(row, '2', '콜2'), { roundCode: '2', done: true, result: { result: '부재', migrated: true } });
  assert.equal(classifyCandidate(row).reason, 'next');
  const pending = { rounds: [r('1', '1'), r('2', '2')], roundMigrated: { '1': '부재' } };
  assert.equal(classifyCandidate(pending).reason, 'pending');
  assert.equal(classifyCandidate(pending).roundCode, '2');
});

test('배분 문자는 차수·구역별로 묶고 콜링자 문자에는 결과를 붙인다', async () => {
  const { callingMessage } = await import('../frontend/assets/modules/calling-distribute-model.js');
  const entries = [
    { roundCode: '2', district: '9구역', introducer: '가상인도A', target: '가상대상1' },
    { roundCode: '1', district: '10구역', introducer: '가상인도B', target: '가상대상2', time: '20:00', result: '만픽', notes: '만픽일\n정보' },
    { roundCode: '1', district: '2구역', introducer: '가상인도C', target: '가상대상3', time: '19:00:00', result: '부재' },
    { roundCode: '1', district: '2구역', introducer: '가상인도C', target: '가상대상4' },
  ];
  assert.equal(callingMessage({ callerName: '가상콜러', entries }), [
    '☎️ 콜링 배분 ☎️', '', '가상콜러/4건',
    '', '✅ 1차콜링', '', '- 2구역(2)', '인도자/대상자/시간대/결과/특이사항', '가상인도C/가상대상3', '가상인도C/가상대상4',
    '', '- 10구역(1)', '인도자/대상자/시간대/결과/특이사항', '가상인도B/가상대상2',
    '', '✅ 2차콜링', '', '- 9구역(1)', '인도자/대상자/시간대/결과/특이사항', '가상인도A/가상대상1'].join('\n'));
  const withResults = callingMessage({ callerName: '가상콜러', entries, withResults: true });
  assert.match(withResults, /\n가상인도C\/가상대상3\/19\/부재\n가상인도C\/가상대상4\n/);
  assert.match(withResults, /\n가상인도B\/가상대상2\/20\/만픽\/만픽일 정보\n/);
});
