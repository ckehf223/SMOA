import test from 'node:test';
import assert from 'node:assert/strict';
import { insights, value, metricsFor, difference } from '../frontend/assets/modules/growth-insights.js';

test('기록이 없는 주와 0을 구별하고 비율은 퍼센트포인트로 비교한다',()=>{
  assert.equal(value(undefined,'findings'),null);
  assert.equal(value({logs:5,active:0,logged:5},'participation'),0);
  assert.equal(value({},'active'),null);
  assert.equal(value({reports:3,led:2},'joined'),1);
  assert.equal(value({reports:3},'reportedFindings'),null);
  assert.equal(difference(20.1,19.8,'%').text,'+0.3%p');
  assert.deepEqual(insights([{logs:1},null],1,'classData').good,[]);
});
test('같은 기록도 구역에서는 참여 폭, 반은 반복과 역할 분담, 개인은 활동 습관을 해석한다',()=>{
  const series=[{logs:10,logged:10,active:8,activeDays:3,repeat:2,leaders:1,timedPeople:4,largestMinutes:140,workMinutes:200,
    reports:3,reportedFindings:2,reportsWithFindings:3,findings:2},
    {logs:10,logged:10,active:5,activeDays:2,repeat:3,leaders:2,workMinutes:180,
      reports:5,reportedFindings:5,reportsWithFindings:5,findings:4}];
  const region=insights(series,1,'regionData'),cls=insights(series,1,'classData'),personal=insights(series,1,'memberData',true);
  assert.match(region.good.join(' '),/참여율 50% → 80%/);
  assert.match(region.check.join(' '),/사후보고는 줄었습니다/);
  assert.match(cls.check.join(' '),/2일 이상 참여한 반원/);
  assert.match(cls.check.join(' '),/70%/);
  assert.match(personal.good.join(' '),/참여일 2일 → 3일/);
  assert.match(personal.check.join(' '),/사후보고상 개인 찾기 5건 → 2건/);
  assert.match(personal.check.join(' '),/활동시간은 늘었지만/);
  assert.ok(personal.actions.length);
});
test('세 화면 모두 콜링 기록을 사용하지 않고 시간 집중도는 반별로 제공한다',()=>{
  const keys=program=>metricsFor(program,[],true).flatMap(set=>set.entries.map(item=>item.key));
  for (const program of ['memberData','classData','regionData']) {
    assert.ok(!keys(program).some(key=>/target|own|call/i.test(key)));
    const base={logs:1,active:1,workMinutes:100};
    assert.deepEqual(insights([{...base,targetCalls:20,targetMissed:15,targetRetry:5,ownCalls:10},base],1,program),
      insights([base,base],1,program));
  }
  assert.ok(keys('classData').includes('concentration'));
  assert.ok(!keys('memberData').includes('concentration'));
});