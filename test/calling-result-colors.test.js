import assert from 'node:assert/strict';
import test from 'node:test';
import { createResultOptions } from '../frontend/assets/modules/calling-result-select.js';
import { duplicateValues } from '../frontend/assets/modules/calling-row-menu.js';

test('새 공통코드와 이전 만픽 표기에도 공용 색상을 적용하고 결과값은 그대로 둔다', async()=>{
  const changes=[];
  const api={put:async (url,body)=>{
    changes.push({url,body});
    return body.color==='default' ? {} : {[body.value]:body.color};
  }};
  const codes=['부재','만픽','새 옵션'];
  const store=await createResultOptions({api,codes,colors:{부재:'invalid',만픽:'blue'}});
  assert.equal(store.colors.colorOf('부재'),'green');
  assert.equal(store.colors.colorOf('만남픽스'),'blue');
  await store.colors.save('새 옵션','brown');
  assert.equal(store.colors.colorOf('새 옵션'),'brown');
  assert.deepEqual(changes[0],{url:'/api/programs/callingSheetNotion/notion/result-colors',
    body:{value:'새 옵션',color:'brown',previous:'default'}});
  await store.colors.save('새 옵션','default');
  assert.equal(changes[1].body.previous,'brown');
  assert.equal(store.colors.colorOf('새 옵션'),'gray');
  assert.deepEqual(store.list(),codes);
  assert.equal(store.writable,false);
  await assert.rejects(store.colors.save('잘못된 값','pink'));
  await assert.rejects(store.colors.save('부재','other'));
  assert.equal(changes.length,2);
});

test('동일한 결과의 동시 편집은 서버의 최신 색상을 표시하고 사용자가 다시 선택한다',async()=>{
  const base='/api/programs/callingDistribute/result-options';
  let saved;
  const api={get:async url=>{assert.equal(url,base);return {resultColors:{부재:'purple'}};},
    put:async(url,data)=>{saved=[url,data];throw Object.assign(Error('다시 확인'),{status:409});}};
  const {colors}=await createResultOptions({api,base,codes:['부재'],colors:{부재:'yellow'}});
  await assert.rejects(colors.save('부재','blue'),/다시 확인/);
  assert.equal(colors.colorOf('부재'),'purple');
  assert.deepEqual(saved,['/api/programs/callingDistribute/result-colors',{value:'부재',color:'blue',previous:'yellow'}]);
});

test('행 복제는 새 시트의 입력값만 가져오고 연결과 통화 이력, 마스킹 정보는 복제하지 않는다',()=>{
  const row={id:'x',targetId:'p',targetName:'가상 대상자',phone:'***',phoneLast4:'0000',callResult:'부재',callStatus:'3차',
    applicationRemarks:'신청 비고',rounds:[{code:'3'}],roundResults:{'3':{}},rowVersion:10,notes:'확인',sexCode:'여',preferredPlace:'이전 표기'};
  const opts={contactKeyAvailable:true,propertyOptions:{sexCode:[{value:'여'}],preferredPlace:[]}};
  const copy=duplicateValues(row,opts,['부재']);
  assert.equal(copy.targetName,row.targetName);
  assert.equal(copy.notes,row.notes);
  assert.equal(copy.sexCode,'여');
  assert.equal(copy.callResult,'부재');
  for(const key of ['phone','phoneLast4','targetId','id','applicationRemarks','rowVersion','rounds','roundResults','callStatus','preferredPlace'])
    assert.equal(Object.hasOwn(copy,key),false);
  assert.equal(duplicateValues(row,opts,[]).callResult,undefined);
});
