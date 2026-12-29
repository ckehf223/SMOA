import assert from 'node:assert/strict';
import test from 'node:test';
import {
  previousResult, isManpikResult, pendingRound, canPickForAssignment, highestCallingRound,
  assignmentBatches, assignmentChange, assignmentEntries, assignmentProgress, assignPreviewToCaller, teamStatus, previousNotes, candidatePriority, chunk, classifyCandidate, countByPerson, distribute, isFinalResult, koreaDay, myTask, myTasks, roundDone,
} from '../frontend/assets/modules/calling-distribute-model.js';

const round = (code, name, id) => ({ code, callerName: name, callerEmployeeId: id });

test('통화 이력 또는 이관 결과가 더 높으면 빈 담당 칸을 건너뛰고 다음 차수를 배분한다', () => {
  for (const evidence of [
    { roundResults: { 1: { result: '부재' }, 3: { result: '부재' } } },
    { roundRevisions: { 3: 'revision' } },
    { roundMigrated: { 3: '부재' } },
    { latestAttempt: { roundCode: '3' } },
  ]) {
    for (const rounds of [[], [round('1', '이전 담당', '11')]]) {
      const row = { ...evidence, rounds, callResult: '부재' };
      assert.equal(highestCallingRound(row), '3');
      assert.equal(pendingRound(row), null);
      assert.equal(roundDone(row, '2'), true);
      assert.equal(classifyCandidate(row).roundCode, '4');
      assert.equal(classifyCandidate(row).previousCallerId, '');
      assert.throws(() => assignmentChange(row, '2', '13'), /완료한 차수/);
      assert.throws(() => assignmentChange(row, '3', '13'), /완료한 차수/);
    }
  }
  assert.equal(classifyCandidate({ roundMigrated: { 5: '부재' } }).reason, 'excluded');
  assert.equal(classifyCandidate({ roundRevisions: { 5: 'r5' } }).reason, 'excluded');
});

test('최신 미진행 배분은 유지하고 특수 차수는 정규 차수 계산에서 제외한다', () => {
  const current = round('4', '', '13');
  const row = { rounds: [current], roundResults: { 3: {}, '001': {}, 0: {}, 6: {}, EXTRA: {} }, roundMigrated: { 5: ' ' } };
  assert.equal(highestCallingRound(row), '4');
  assert.equal(pendingRound(row), current);
  assert.equal(canPickForAssignment(row), false);
  assert.equal(classifyCandidate(row).reason, 'pending');
  assert.equal(classifyCandidate({ roundResults: { '001': {}, 0: {}, 6: {}, EXTRA: {} } }).roundCode, '1');
});

test('중복 의심 행의 선택·배분·담당자 변경을 막고 기존 미진행 배분의 취소는 허용한다', () => {
  const row = { assignmentDuplicate: true, rounds: [], callResult: '' };
  assert.equal(canPickForAssignment(row), false);
  assert.equal(classifyCandidate(row).reason, 'excluded');
  assert.match(classifyCandidate(row).why, /중복/);
  assert.throws(() => assignmentChange(row, '1', '13'), /중복/);
  row.rounds.push(round('1', '가상', '12'));
  assert.throws(() => assignmentChange(row, '1', '13', true), /중복/);
  assert.equal(assignmentChange(row, '1', null).remove, true);
});

test('미진행은 날짜와 무관하게 담당이 있는 마지막 정규 차수 자체의 결과로 판정한다', () => {
  const current = { ...round('2', '가상 나', '12'), assignedAt: '2024-01-01T00:00:00Z' };
  const row = { rounds: [current, round('1', '가상 가', '11'), round('3', '', null), round('001', '당일', '13')],
    callResult: '부재', roundResults: { '1': { result:'부재' }, '001': { result:'부재' } } };
  assert.equal(pendingRound(row), current);
  assert.equal(pendingRound({ ...row, roundRevisions: { '2':'r' } }), null);
  assert.equal(pendingRound({ ...row, roundMigrated: { '2':'거절' } }), null);
  assert.equal(pendingRound({ rounds:[round('001', '당일', '13')] }), null);
  assert.equal(pendingRound({ rounds:[round('5', '가상', '14')] }).code, '5');
});

test('내 콜링은 이번 결과와 직전 차수의 결과를 분리하고 이후 차수의 결과를 섞지 않는다', () => {
  const row = { rounds:['1','2','3'].map(code=>round(code,'가상','11')),
    callResult:'만픽', latestAttempt:{roundCode:'3'}, roundMigrated:{1:'과거 결과'},
    roundResults:{2:{result:'거절',notes:'가상 메모'},3:{result:'만픽'}} };
  const tasks=myTasks(row,'11','가상');
  assert.deepEqual(tasks.map(task=>previousResult(row,task)),['','과거 결과','거절']);
  assert.deepEqual(tasks.map(task=>task.result.result),['과거 결과','거절','만픽']);
  assert.equal(tasks[1].result.notes,'가상 메모');
  assert.equal(previousResult({callResult:'수기 표기'},{done:false,roundCode:'2'}),'수기 표기');
  assert.equal(previousResult({roundResults:{'001':{result:'부재'}}},{done:true,roundCode:'1'}),'부재');
});

test('만픽 추출은 해당 차수에 저장된 만픽과 기존 만남픽스 표기만 허용한다',()=>{
  for(const value of ['만픽','만남픽스','만남 픽스']) assert.equal(isManpikResult(value),true);
  for(const value of [undefined,'','거절','부재','만픽 취소','재콜링 요청']) assert.equal(isManpikResult(value),false);
});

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

test('오늘 배분 수를 고려해 배분 후 업무량을 맞춘다', () => {
  const items = Array.from({ length: 30 }, (_, i) => ({ id: String(i), priority: i }));
  const people = [{ id: 'A', load: 8, limit: 20 }, { id: 'B', load: 2, limit: 20 }, { id: 'C', load: 0, limit: 20 }];
  const { assignments, unassigned } = distribute(items, people);
  const counts = countByPerson(assignments);
  assert.equal(unassigned.length, 0);
  const after = [counts.get('A') + 8, counts.get('B') + 2, counts.get('C')];
  assert.ok(Math.max(...after) - Math.min(...after) <= 1, String(after));
  assert.equal(counts.get('A') + counts.get('B') + counts.get('C'), 30);
});

test('과거 상한 설정을 무시하고 고정 배분과 이전 담당자를 존중한다', () => {
  const items = [{ id: '1', priority: 0, previousId: 'B' }, { id: '2', priority: 1 }, { id: '3', priority: 2 }];
  const { assignments, unassigned } = distribute(items, [{ id: 'A', limit: 1, fixed: ['3'] }, { id: 'B', limit: 1 }], { useLoad: false });
  assert.equal(assignments.get('3'), 'A');
  assert.equal(assignments.get('1'), 'B');
  assert.deepEqual(unassigned, []);
  assert.equal(assignments.size, 3);
});

test('콜링자 본인의 최신 담당 차수와 완료 여부', () => {
  const row = { rounds: [round('1', 'A', '1'), round('2', 'B', '2')], roundResults: { 1: { result: '부재' } } };
  assert.deepEqual(myTask(row, '2', 'B'), { roundCode: '2', done: false, result: null });
  assert.equal(myTask(row, '1', 'A').done, true);
  assert.equal(myTask(row, '3', 'C'), null);
  assert.equal(myTask({ rounds: [round('1', 'B')] }, '9', 'B').roundCode, '1');
});

test('같은 사람의 이전 차수도 한국 배분일로 조회해 각각 결과를 열 수 있다', () => {
  const row = { rounds: [
    { ...round('1','A','1'), assignedAt:'2026-12-19T18:00:00Z' },
    { ...round('2','B','2'), assignedAt:'2026-12-20T10:00:00Z' },
    { ...round('3','A','1'), assignedAt:'2026-12-20T15:00:00Z' },
  ], roundResults:{1:{id:'7',result:'부재'},2:{id:'8',result:'재통화'}} };
  const all=myTasks(row,'1','A','2026-12-20','2026-12-21');
  assert.deepEqual(all.map(t=>t.roundCode),['1','3']);
  assert.equal(all[0].result.id,'7');
  assert.equal(all[1].done,false);
  assert.deepEqual(myTasks(row,'1','A','2026-12-20','2026-12-20'),[all[0]]);
  assert.deepEqual(myTasks(row,'1','A','2026-12-21','2026-12-21'),[all[1]]);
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

test('종결 통화 이력은 보존하고 현재 결과가 부재이면 재배분한다. 5차 완료는 제외한다', () => {
  for (const result of ['거절','다른 번호','차단']) {
    const row = {callResult:result, rounds:[round('1','A','11')], roundResults:{1:{result}}};
    assert.equal(classifyCandidate(row).reason,'excluded');
    row.callResult = '부재'; assert.equal(classifyCandidate(row).roundCode,'2');
    assert.equal(row.roundResults[1].result,result);
    row.rounds.push(round('5','B','12')); row.roundMigrated={5:result};
    assert.equal(classifyCandidate(row).reason,'excluded');
  }
});

test('배분 후보 메모는 같은 차수의 여러 메모와 줄바꿈을 살리고 빈 값은 생략한다', () => {
  const row = {roundNotes:[{code:'3',notes:'세 번째'}, {code:'2',notes:' '}, {code:'1',notes:'가\n나'}, {code:'1',notes:'앞선 기록'}]};
  assert.deepEqual(previousNotes(row),[{label:'1차',notes:'가\n나'},{label:'1차',notes:'앞선 기록'},{label:'3차',notes:'세 번째'}]);
  assert.deepEqual(previousNotes({roundResults:{'1':{notes:'기록'}}}),[{label:'1차',notes:'기록'}]);
  assert.deepEqual(previousNotes({}),[]);
});

test('일괄 지정은 명단에서 선택한 콜링자에게 미리보기에 남은 건만 배분한다', () => {
  const team = [{id:'1',name:'가상'}, {id:'2',name:'가상'}];
  const targets = Array.from({length:103}, (_,i) => ({id: String(i+1)}));
  const { assignments } = distribute(targets,team);
  assignments.delete('2');
  const before = new Map(assignments);
  for (const id of ['', 'other']) assignPreviewToCaller(assignments, team, id);
  assert.deepEqual(assignments, before);
  assignPreviewToCaller(assignments, team, '2');
  assert.deepEqual([...assignments.keys()], [...before.keys()]);
  assert.deepEqual([...countByPerson(assignments)], [['2',102]]);
  assignments.set('3','1');
  assert.equal(countByPerson(assignments).get('2'),101);
  const batches = assignmentBatches([...assignments].map(([id,caller]) => assignmentChange({id,rowVersion:1},'1',caller)));
  assert.deepEqual(batches.map(b => b.length),[100,2]);
  assert.ok(batches.flat().every(x => x.id !== '2' && x.callerEmployeeId === (x.id === '3' ? '1' : '2')));
});

test('배분 내역은 한국 날짜와 차수별로 나누고, 기존 취소 이력을 제외하며 담당 변경은 유지한다', () => {
  const assignedAt='2026-12-20T15:00:00Z', before='2026-12-20T14:59:59Z';
  const row={id:'9',rowVersion:7,roundRevisions:{1:'rev'},rounds:[{...round('1','A','11'),assignedAt:before},
    {...round('2','A','11'),assignedAt}],archived:[{code:'2',callerName:'B',assignedAt:before,endedAt:assignedAt,nextCaller:'A'},
      {code:'2',callerName:'C',assignedAt:before,endedAt:assignedAt}],roundResults:{1:{result:'부재'}}};
  const current = assignmentEntries([row],'2026-12-21','2026-12-21');
  assert.deepEqual(current.map(x=>[x.state,x.hasChanges,x.round.callerName]),[['pending',true,'A']]);
  assert.deepEqual(assignmentEntries([row],'2026-12-20','2026-12-20').map(x=>[x.state,x.hasChanges]),[['done',false]]);
  assert.deepEqual(assignmentChange(row,'2',null),{id:'9',rowVersion:7,roundRevisions:{1:'rev'},code:'2',remove:true});
  assert.throws(() => assignmentChange(row,'2','12'), /미진행/);
  assert.throws(() => assignmentChange(row,'3','12'), /미진행/);
  assert.throws(() => assignmentChange(row,'3','12',true), /미진행/);
  assert.deepEqual(assignmentChange(row,'2','12',true),{id:'9',rowVersion:7,roundRevisions:{1:'rev'},code:'2',callerEmployeeId:'12',reassign:true});
});

test('담당자가 여러 번 바뀌어도 현재 배분만 남고 취소한 차수는 이력만으로 다시 나오지 않는다', () => {
  const day = '2026-12-23', assignedAt = day+'T01:00:00Z';
  const archived = [
    {code:'1', callerName:'가', nextCaller:'나', assignedAt, endedAt:assignedAt},
    {code:'1', callerName:'나', nextCaller:'다', assignedAt, endedAt:assignedAt},
    {code:'2', callerName:'라', assignedAt, endedAt:assignedAt}
  ];
  const row = {id:'1', archived, rounds:[{...round('1','다','3'),assignedAt},{...round('2','마','5'),assignedAt}]};
  const items = assignmentEntries([row,{id:'2',archived,rounds:[]}],day,day);
  assert.deepEqual(items.map(x=>[x.round.code,x.round.callerName,x.hasChanges]),[['1','다',true],['2','마',false]]);
  assert.deepEqual(assignmentEntries([{...row,rounds:[]}],day,day),[]);
});

test('오늘 배분은 차수별 완료·미완료를 합산하고 어제와 변경·취소 기록을 제외한다', () => {
  const today = '2026-12-21', assignedAt = '2026-12-20T15:00:00Z';
  const rows = [{ id:'1', rounds:[{...round('1','A','1'), assignedAt}, {...round('2','A','1'), assignedAt}],
    roundResults:{1:{result:'부재'}}, archived:[{...round('2','B','2'),assignedAt,endedAt:assignedAt,nextCaller:'A'}] },
    { id:'2', rounds:[{...round('1','B','2'),assignedAt:'2026-12-20T14:59:59Z'}],
      archived:[{...round('2','A','1'),assignedAt,endedAt:assignedAt}] }];
  const status = teamStatus([{id:'1',name:'A'},{id:'2',name:'B'}], assignmentEntries(rows,today,today));
  assert.equal(status.get('1').count,2);
  assert.equal(status.get('1').done.length,1);
  assert.equal(status.get('1').pending.length,1);
  assert.equal(status.get('2').count,0);
});

test('진행 현황은 선택 명단이 비거나 일부만 있어도 해당 기간의 모든 유효 차수를 집계한다', () => {
  const day = '2026-12-22', assignedAt = '2026-12-21T15:00:00Z';
  const rows = [
    { id: 'a', rounds: [{ ...round('1','가','1'), assignedAt }, { ...round('2','나','2'), assignedAt }],
      roundResults: { 1: { result: '부재' } } },
    { id: 'b', rounds: [{ ...round('1','가','1'), assignedAt: '2026-12-21T14:59:59Z' },
      { ...round('2','기존담당',null), assignedAt: '2026-12-22T14:59:59Z' }], roundMigrated: { 2: '거절' } },
    { id: 'c', rounds: [{ ...round('1','나','2'), assignedAt: '2026-12-22T15:00:00Z' }],
      archived: [{ ...round('1','다','3'), assignedAt, endedAt: assignedAt, nextCaller: '나' },
        { ...round('2','라','4'), assignedAt, endedAt: assignedAt }] }
  ];
  const entries = assignmentEntries(rows, day, day);
  assert.equal(teamStatus([], entries).size, 0);
  const partial = teamStatus([{id:'1',name:'가'},{id:'3',name:'다'}], entries);
  assert.equal(partial.get('1').count, 1);
  assert.equal(partial.get('3').count, 0);
  const progress = assignmentProgress(entries);
  assert.equal(progress.size, 3);
  assert.equal(progress.get('1').done[0].task.roundCode, '1');
  assert.equal(progress.get('2').pending[0].task.roundCode, '2');
  assert.equal(progress.get('name:기존담당').done[0].task.result.result, '거절');
  assert.equal([...progress.values()].reduce((n,g)=>n+g.count,0), 3);
  assert.equal(assignmentProgress(entries.filter(e=>e.round.endedAt)).size, 0);
  assert.equal(assignmentProgress(assignmentEntries(rows, '2026-12-20', day)).get('1').count, 2);
});

test('진행 현황은 동명이인과 이름만 저장된 건을 구분하고 계정만 연결된 배분도 포함한다', () => {
  const day = '2026-12-22', assignedAt = '2026-12-22T01:00:00Z';
  const rows = [round('1','동명','11'), round('1','동명','22'), round('1','동명',null),
    round('1',' 동명 ',null), { code: '1', callerUserId: 'legacy' }].map((r, i) =>
      ({id:String(i),rounds:[{...r,assignedAt}]}));
  const groups = assignmentProgress(assignmentEntries(rows,day,day));
  assert.equal(groups.size, 4);
  assert.equal(groups.get('11').count, 1);
  assert.equal(groups.get('22').count, 1);
  assert.equal(groups.get('name:동명').count, 2);
  assert.equal(groups.get('user:legacy').name, '이름 미등록');
});

test('결과가 저장됐거나 이관된 차수와 이후에 배분이 더 있는 차수는 취소하지 않는다', () => {
  const row = {id:'1', rowVersion:3, roundRevisions:{1:'rev'}, roundMigrated:{2:'부재'}};
  for (const code of ['1','2']) assert.throws(() => assignmentChange(row,code,null), /완료한 차수/);
  assert.throws(() => assignmentChange({...row,rounds:[{code:'4',callerName:'가상'}]},'3',null), /완료한 차수/);
  assert.deepEqual(assignmentChange(row,'3',null), {id:'1', rowVersion:3, roundRevisions:{1:'rev'}, code:'3', remove:true});
});

test('지난 배분 취소는 같은 대상자의 여러 차수를 한 요청에 담는다', () => {
  const changes = Array.from({ length:100 }, (_,i) => ({id:String(i),code:'1',remove:true}));
  changes.push({id:'0',code:'2',remove:true}, {id:'99',code:'3',remove:true});
  const batches = assignmentBatches(changes);
  assert.deepEqual(batches.map(b=>b.length),[100,2]);
  assert.deepEqual(batches[0].slice(0,2).map(c=>c.id),['0','0']);
  assert.deepEqual(batches[1].map(c=>c.id),['99','99']);
});
