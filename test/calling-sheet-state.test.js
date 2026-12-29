import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callingRowState, preferredCallingRound, notionCallingStatus } from '../frontend/assets/modules/calling-sheet-state.js';

const options = [
  { code: '001', label: '당일' }, { code: '0', label: '신규' },
  { code: '1', label: '1차' }, { code: '2', label: '2차' }, { code: '3', label: '3차' },
];

test('Notion status always follows the highest assigned normal round, including pending removals', () => {
  const row={callStatus:'직접 입력한 상태',rounds:[
    {code:'1',callerName:'1차 담당'}, {code:'3',callerName:'3차 담당'}, {code:'001',callerName:'당일 담당'},
    {code:'4',callerName:' '}, {code:'7',callerName:'과거 담당'}]};
  assert.equal(notionCallingStatus(row),'3차');
  const pending={fields:{callStatus:'5차'},rounds:new Map([['3',{code:'3',remove:true}]])};
  assert.equal(notionCallingStatus(row,pending),'1차');
  pending.rounds.set('5',{code:'5',callerName:'5차 담당'});
  assert.equal(notionCallingStatus(row,pending),'5차');
  pending.rounds.set('5',{code:'5',remove:true});
  pending.rounds.set('1',{code:'1',remove:true});
  assert.equal(notionCallingStatus(row,pending),'0차');
  assert.equal(notionCallingStatus({callStatus:'5차'}),'0차');
  assert.equal(row.callStatus,'직접 입력한 상태');
});
test('배분과 결과의 최고 차수를 표시하고 미저장 입력과 초기화에 맞춰 갱신한다', () => {
  const row = { rounds: [{ code:'1',callerEmployeeId:'11' }], callStatus:'0차',
    roundResults: { 3: { result:'부재' } }, roundRevisions: { 3:'r3' }, roundMigrated: { 2:'부재' } };
  const draft = { attempts:new Map(), rounds:new Map() };
  assert.equal(notionCallingStatus(row, draft), '3차');
  draft.attempts.set('3', { action:'reset' });
  assert.equal(notionCallingStatus(row, draft), '2차');
  draft.attempts.set('5', { action:'create', result:'부재' });
  assert.equal(notionCallingStatus(row, draft), '5차');
  assert.equal(notionCallingStatus(row), '3차');
  assert.equal(notionCallingStatus({ rounds:row.rounds }), '1차');
});
const saved = (roundCode, result, date = '2026-12-12', time = '10:00') => ({
  id: `saved-${roundCode}`, roundCode, result, date, time, caller: '가상 콜링자',
});
const draft = (fields = {}, rounds = [], attempts = []) => ({ fields, rounds: new Map(rounds), attempts: new Map(attempts) });

test('fields override saved status and result, including explicit clearing, without mutating inputs', () => {
  const row = { callStatus: 'NEW', callResult: '기존 결과', rounds: [{ code: '1', callerName: '가상 담당' }] };
  const pending = draft({ callStatus: '2차', callResult: null });
  const before = structuredClone({ row, pending });
  const state = callingRowState(row, pending, options);
  assert.equal(state.status, '2차');
  assert.equal(state.result, '');
  assert.equal(state.dirty, true);
  assert.deepEqual({ row, pending }, before);
  assert.equal(callingRowState(row, draft(), options).dirty, false);
  assert.equal(callingRowState(row, undefined, options).result, '기존 결과');
});

test('assignment drafts remove and replace saved callers and keep labels on active assignments', () => {
  const row = { rounds: [
    { code: '1', label: '예전 표기', callerName: '가상 첫째', callerEmployeeId: 'A' },
    { code: '2', callerName: '가상 둘째', callerEmployeeId: 'B' },
    { code: '3', callerName: '' },
  ] };
  const pending = draft({}, [['1', { code: '1', remove: true }],
    ['2', { code: '2', callerName: '가상 변경', callerEmployeeId: 'C' }],
    ['001', { code: '001', callerName: '가상 당일', callerEmployeeId: 'D' }]]);
  const state = callingRowState(row, pending, options);
  assert.deepEqual(state.assignments.map(({ code, label, callerName }) => ({ code, label, callerName })), [
    { code: '2', label: '2차', callerName: '가상 변경' },
    { code: '001', label: '당일', callerName: '가상 당일' },
  ]);
  assert.equal(state.dirty, true);
  assert.equal(row.rounds.length, 3);
});

test('latest result follows date then time rather than map insertion or pending order', () => {
  const row = { callResult: '오래된 요약', roundResults: {
    1: saved('1', '최근 저장', '2026-12-13', '09:00'),
    2: saved('2', '어제 저장', '2026-12-12', '20:00'),
  } };
  const older = draft({}, [], [['3', { action: 'create', ...saved('3', '이전 날짜 입력', '2026-12-11', '23:00') }]]);
  assert.equal(callingRowState(row, older, options).result, '최근 저장');
  const newer = draft({}, [], [['3', { action: 'create', ...saved('3', '최근 입력', '2026-12-13', '10:00') }]]);
  const state = callingRowState(row, newer, options);
  assert.equal(state.result, '최근 입력');
  assert.equal(state.latest.roundCode, '3');
  assert.equal(state.latest.roundLabel, '3차');
});

test('an older appended attempt on the same round does not hide its newer saved result', () => {
  const row = { roundResults: { 1: saved('1', '최근 저장', '2026-12-13', '11:00') } };
  const pending = draft({}, [], [['1', { action: 'create', ...saved('1', '과거 추가', '2026-12-12') }]]);
  assert.equal(callingRowState(row, pending, options).result, '최근 저장');
});

test('editing the most recent round removes its stale latestAttempt and reveals a newer remaining round', () => {
  const last = saved('1', '수정 전', '2026-12-13', '12:00');
  const row = { callResult: '수정 전', latestAttempt: last, roundResults: {
    1: last, 2: saved('2', '다른 최근 결과', '2026-12-12', '12:00'),
  } };
  const pending = draft({}, [], [['1', { action: 'edit', roundCode: '1', callingId: last.id,
    result: '날짜 수정', date: '2026-12-11', time: '13:00' }]]);
  assert.equal(callingRowState(row, pending, options).result, '다른 최근 결과');
});

test('resetting the latest or last round cannot revive stale row.callResult', () => {
  const last = saved('1', '초기화할 결과');
  const row = { callResult: '초기화할 결과', latestAttempt: last, roundResults: { 1: last } };
  const pending = draft({}, [], [['1', { action: 'reset', roundCode: '1' }]]);
  const state = callingRowState(row, pending, options);
  assert.equal(state.latest, null);
  assert.equal(state.result, '');
  assert.equal(state.dirty, true);
  assert.equal(callingRowState({ ...row, roundResults: {} }, pending, options).latest, null);
  assert.equal(callingRowState({ ...row, roundResults: { 1: last, 2: saved('2', '남은 결과', '2026-12-11') } }, pending, options).result, '남은 결과');
});

test('latestAttempt fills missing per-round data and receives the configured label', () => {
  const state = callingRowState({ latestAttempt: saved('001', '당일 결과') }, undefined, options);
  assert.equal(state.result, '당일 결과');
  assert.equal(state.latest.roundLabel, '당일');
  assert.equal(state.dirty, false);
});

test('a direct sheet result stays visible over existing calls until a newer call draft replaces it', () => {
  const latest = saved('1','부재','2026-12-13','12:00');
  const row = {callResult:'구역자체콜링',latestAttempt:latest,roundResults:{1:latest}};
  assert.equal(callingRowState(row,undefined,options).result,'구역자체콜링');
  assert.equal(callingRowState(row,draft({},[],[['2',{action:'create',...saved('2','과거 입력','2026-12-12')}]]),options).result,'구역자체콜링');
  assert.equal(callingRowState(row,draft({},[],[['2',{action:'create',...saved('2','만픽','2026-12-14')}]]),options).result,'만픽');
  assert.equal(callingRowState(row,draft({},[],[['1',{action:'reset',roundCode:'1'}]]),options).result,'구역자체콜링');
});

test('preferred round respects a valid explicit filter before caller and status', () => {
  const row = { callStatus: '1차', rounds: [{ code: '1', callerName: '가상 담당', callerEmployeeId: 'A' }] };
  assert.equal(preferredCallingRound(row, undefined, options, { roundCode: '2', callerEmployeeId: 'A' }), '2');
  assert.equal(preferredCallingRound(row, undefined, options, { roundCode: 'missing', callerEmployeeId: 'A' }), '1');
});

test('preferred round matches a selected caller and their status, using draft assignments', () => {
  const row = { callStatus: '2차', rounds: [
    { code: '1', callerName: '가상 나', callerEmployeeId: 'A' },
    { code: '2', callerName: '가상 다른 담당', callerEmployeeId: 'B' },
  ] };
  assert.equal(preferredCallingRound(row, undefined, options, { callerEmployeeId: 'A' }), '1');
  const pending = draft({}, [['2', { code: '2', callerName: '가상 나', callerEmployeeId: 'A' }]]);
  assert.equal(preferredCallingRound(row, pending, options, { callerEmployeeId: 'A' }), '2');
});

test('preferred round falls back through status aliases, latest, assigned and default', () => {
  for (const status of ['NEW', '신규', '0차'])
    assert.equal(preferredCallingRound({ callStatus: status }, undefined, options), '0');
  assert.equal(preferredCallingRound({ callStatus: '당일콜링' }, undefined, options), '001');
  assert.equal(preferredCallingRound({ callStatus: '알 수 없음', latestAttempt: saved('2', '최근') }, undefined, options), '2');
  const row = { rounds: [{ code: '3', callerName: '가상 담당', callerEmployeeId: 'A' }] };
  assert.equal(preferredCallingRound(row, undefined, options), '3');
  assert.equal(preferredCallingRound(row, draft({}, [['3', { remove: true }]]), options), '001');
  assert.equal(preferredCallingRound({}, undefined, options), '001');
  assert.equal(preferredCallingRound({}, undefined, []), '');
});
