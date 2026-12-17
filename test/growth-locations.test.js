import test from 'node:test';
import assert from 'node:assert/strict';
import { findingAnalysis } from '../frontend/assets/modules/growth-locations.js';

const slot=(place,weekday,hour,count,contributors=1,selection='A')=>({place,weekday,hour,count,contributors,selection});
const series=[
  [slot('공원',2,0,5),slot('역',6,18,3,2),slot(null,2,null,2),slot('타구역',2,11,8,2,'B')],
  [slot('공원',2,0,1),slot('역',6,18,5)],
  [],[slot('역',6,18,2)],[],[slot('역',6,18,1)]
].map(patterns=>({patterns}));

test('구역별 장소·요일·시간대별 증감은 각 합계에서 구하고 없는 기간과 미입력은 구별한다',()=>{
  const result=findingAnalysis(series,'A',1,'regionData');
  assert.deepEqual(result.peaks,['공원 5건','화요일 7건','00시대 5건']);
  assert.equal(result.total,10);
  assert.deepEqual(result.dimensions.place[0].counts,[5,1,null,0,null,0]);
  assert.match(result.good.join(' '),/공원 1건 → 5건/);
  assert.match(result.check.join(' '),/토요일 5건 → 3건/);
  assert.match(result.note.join(' '),/시간 미입력 2건/);
  assert.doesNotMatch(JSON.stringify(result),/타구역/);
  const older=findingAnalysis(series,'A',5,'regionData');
  assert.match(older.good.join(' '),/화요일 0건 → 7건/);
  assert.deepEqual(older.dimensions.weekday.find(r=>r.label==='토요일').counts,[3,5,null,2,null,1]);
  assert.deepEqual(findingAnalysis(series,'A',2,'regionData').good,[]);
});
test('반별 동행 제안은 찾기가 많은 한 명보다 같은 조합에서 인도자가 여럿인 곳을 우선한다',()=>{
  const result=findingAnalysis(series,'A',1,'classData');
  assert.match(result.note.join(' '),/역 · 토요일 18시대.*인도자는 2명/);
  assert.match(result.actions.join(' '),/역 · 토요일 18시대.*동행/);
  assert.match(result.good.join(' '),/인도자가 1명에서 2명/);
  const all=series.map(w=>({patterns:w.patterns.map(s=>({...s,selection:null}))}));
  assert.deepEqual(findingAnalysis(all,null,1,'classData').actions,[]);
});
test('개인별로 여러 기간에 반복된 조합을 권하고 전체 인원 합계는 개인으로 해석하지 않는다',()=>{
  const result=findingAnalysis(series,'A',1,'memberData');
  assert.match(result.note.join(' '),/역 · 토요일 18시대.*4개 기간/);
  assert.match(result.actions[0],/역 · 토요일 18시대/);
  const other=findingAnalysis(series,'B',1,'memberData');
  assert.match(other.note.join(' '),/아직 없습니다/);
  assert.doesNotMatch(other.actions.join(' '),/공원/);
  const all=series.map(w=>({patterns:w.patterns.map(s=>({...s,selection:null}))}));
  assert.deepEqual(findingAnalysis(all,null,1,'memberData').actions,[]);
});
test('미입력 자료만으로 활동 일정을 추천하지 않는다',()=>{
  const unknown=[{patterns:[slot(null,7,null,5)]},...Array.from({length:5},()=>({patterns:[]}))];
  for(const program of ['memberData','classData','regionData']){
    const analysis=findingAnalysis(unknown,'A',1,program);
    assert.deepEqual(analysis.peaks,[null,'일요일 5건',null]);
    assert.doesNotMatch(analysis.actions.join(' '),/미입력|00시대/);
    assert.equal(findingAnalysis(unknown,'Z',1,program).empty,true);
  }
});
