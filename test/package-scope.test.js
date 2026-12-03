import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classDistrictChoices} from '../frontend/assets/modules/package-scope.js';

test('반별 구역 선택은 활성 지역·구역만 포함하고 지역 복합키와 구역 순서를 유지한다',()=>{
  const districts=[{regionCode:'R1',districtCode:'D2',name:'2구역',active:true},
    {regionCode:'R1',districtCode:'D1',name:'1구역',active:true},
    {regionCode:'R2',districtCode:'D1',name:'1구역',active:true},
    {regionCode:'R1',districtCode:'D0',name:'비활성',active:false}];
  const reference={regions:[{regionCode:'R1',name:'지역1',active:true},{regionCode:'R2',name:'지역2',active:true}],districts,
    classGroups:[{regionCode:'R1',classCode:'1B',name:'1반',districts:[districts[1],districts[0],districts[1],districts[2],districts[3]]},
      {regionCode:'R2',classCode:'1B',name:'1반',districts:[districts[2]]}]};
  const choices=classDistrictChoices(reference);
  assert.deepEqual(choices[0].districts,[districts[0],districts[1]]);
  assert.deepEqual(choices[1].districts,[districts[2]]);
  assert.equal(choices[0].regionName,'지역1');
  assert.equal(reference.classGroups[0].districts.length,5);
});

test('반 연결이 없거나 비활성 지역뿐이면 반을 만들어 내지 않고 구역 직접 선택을 유지한다',()=>{
  assert.deepEqual(classDistrictChoices({regions:[],districts:[]}),[]);
  assert.deepEqual(classDistrictChoices({regions:[{regionCode:'R1',active:false}],districts:[],
    classGroups:[{regionCode:'R1',classCode:'1B',name:'1반',districts:[]}]}),[]);
});
