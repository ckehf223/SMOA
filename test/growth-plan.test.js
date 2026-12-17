import test from 'node:test';
import assert from 'node:assert/strict';
import { coaching, median, weeklyEvidence } from '../frontend/assets/modules/growth-plan.js';

const metrics={logs:70,logDays:7,logged:10,active:6,repeat:3,activeDays:4,proactiveDays:2,
  timeDays:3,workMinutes:120,largestMinutes:65,timedPeople:3,findings:3,reports:2,leaders:1,led:1};
const movement={selection:'A',continued:4,started:2,paused:2,inactive:2};
const windows=Array.from({length:6},(_,i)=>({
  rows:[{selection:'A'},{selection:'B'}],
  byDay:[{selection:'A',weekday:3,logged:4,active:i?2:0,minutes:45,reports:1},
    {selection:'B',weekday:3,logged:7,active:6,minutes:570,reports:2}],
  patterns:[{selection:'A',weekday:3,count:3},{selection:'B',weekday:3,count:999}],
  participationChanges:i?[movement]:[],
}));
const evidence=weeklyEvidence(windows,'A',1);
const locations={candidate:'공원 · 수요일 17시대',actions:['공원 · 수요일 17시대에 다시 활동해 보세요.']};
const run=(program,series,individual=false)=>coaching(series,1,program,individual,evidence,locations);

test('요일 집계는 다른 대상의 기록과 섞이지 않고 비활동과 미기록을 구별한다',()=>{
  assert.equal(evidence.days[0][2].findings,3);
  assert.equal(evidence.days[0][2].minutes,45);
  assert.equal(evidence.days[0][2].active,0);
  assert.equal(evidence.days[0][3].active,null);
  assert.equal(evidence.movement.paused,2);
  assert.equal(weeklyEvidence(windows,'B',1).movement,undefined);
  assert.equal(weeklyEvidence(windows,null,1).days[0][2].findings,0);
});
test('구역 총 참여자가 같아도 참여 변화와 실행 후 확인할 인원을 알려준다',()=>{
  const {strengths,risks,plans}=run('regionData',[metrics,metrics]);
  assert.ok(strengths.some(s=>s.proof.includes('6명 중 4명')));
  assert.ok(risks.some(r=>r.proof.includes('2명이 이번에는 비활동')));
  assert.match(plans[0].task,/쉰 2명/);
  assert.match(plans[0].measure,/다시 참여/);
});
test('반은 하루 참여와 역할 편중을 근거로 삼고 목표를 참여자 수 안에서 제시한다',()=>{
  const plan=run('classData',[metrics,metrics]);
  assert.ok(plan.risks.some(r=>r.proof.includes('54.2%')));
  assert.match(plan.plans[0].task,/하루만 참여한 3명/);
  assert.match(plan.plans[0].measure,/3명에서 4명/);
  assert.ok(plan.plans.some(row=>row.title==='역할과 시간 분산'));
});
test('개인은 쉬었던 요일과 평균 활동시간을 근거로 일정을 제안한다',()=>{
  const series=[metrics,{...metrics,activeDays:5},{...metrics,activeDays:6},null,metrics,null];
  const personal=run('memberData',series,true);
  assert.match(personal.plans[0].task,/수요일에 20분/);
  assert.match(personal.plans[0].measure,/4일에서 5일/);
  assert.ok(personal.risks.some(r=>r.title.includes('2주 연속 감소')));
  assert.doesNotMatch(JSON.stringify(run('memberData',series)),/수요일 일정 회복/);
});
test('미기록 기간을 0으로 보거나 누락된 주를 이어서 연속 증가로 판단하지 않는다',()=>{
  assert.equal(median([100,0,null,4,10,undefined]),7);
  assert.equal(median([null,undefined]),null);
  const none=run('regionData',[null,metrics]);
  assert.equal(none.strengths.length,0);
  assert.match(none.plans[0].title,/자료 확보/);
  const short=run('classData',[metrics,{...metrics,repeat:2},{...metrics,repeat:1},null,null,null]);
  assert.match(JSON.stringify(short),/2주 연속 증가/);
  const partial=run('classData',[metrics,{...metrics,repeat:2},null,{...metrics,repeat:1},metrics]);
  assert.doesNotMatch(JSON.stringify(partial),/2주 연속/);
  assert.ok(run('classData',[{findings:2},null]).plans.length);
});
test('활동시간이 길어져도 찾기 감소를 살피고 사후보고 공백을 누락으로 단정하지 않는다',()=>{
  const info=weeklyEvidence(windows.map(w=>({...w,byDay:w.byDay.map(d=>({...d,reports:0}))})),'A',1);
  const result=coaching([metrics,{...metrics,workMinutes:60,findings:7}],1,'classData',false,info,locations);
  assert.ok(result.risks.some(r=>r.proof.includes('찾B 7건 → 3건')));
  assert.ok(result.risks.some(r=>r.meaning.includes('보고 대상이 아닌 경우')));
  assert.ok(result.plans.every(p=>p.task&&p.measure));
  assert.ok(result.plans.length<=3);
});
