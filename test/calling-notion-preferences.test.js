import assert from 'node:assert/strict';
import test from 'node:test';
import {createNotionViewLibrary,readNotionRules,readNotionSorts,notionRuleFields,notionRuleOperators} from '../frontend/assets/modules/calling-notion-preferences.js';
import {createNotionState,notionColumnsFor} from '../frontend/assets/modules/calling-notion-views.js';

const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,value),values};};
const columns=['targetName','callResult','foundDate','round-1','notes'];
const sample={query:{q:'가상 대상',rules:JSON.stringify({mode:'or',conditions:[{key:'round-1',operator:'is',value:'가상 담당'}]}),
  sortBy:'[{"key":"foundDate","dir":"desc"},{"key":"targetName","dir":"asc"}]'},
  columns:{callResult:{values:['부재'],exclude:true}},member:{id:'M1',name:'가상 담당'},columnLayout:['targetName','round-1']};
test('사용자 보기는 새 브라우저 세션에서 필터·복수 정렬·담당·표시열을 복원하며 계정/자료실별로 분리한다',()=>{
  const storage=memory(),options={accountId:'A1',libraryId:'L1',storage,columnKeys:columns};
  const lib=createNotionViewLibrary(options),saved=lib.save(' 내 보기 ',sample);
  const reload=createNotionViewLibrary(options);
  assert.equal(saved.label,'내 보기');
  assert.deepEqual(reload.get(saved.key).saved.query,sample.query);
  assert.deepEqual(reload.get(saved.key).columnLayout,['targetName','round-1']);
  assert.equal(createNotionViewLibrary({...options,accountId:'A2'}).list().length,0);
  assert.equal(createNotionViewLibrary({...options,libraryId:'L2'}).list().length,0);
  const read=reload.list();read[0].saved.query.q='무관한 변경';assert.equal(reload.get(saved.key).saved.query.q,'가상 대상');
});
test('복제·덮어쓰기·이름변경·삭제는 선택한 보기만 바꾸고 입력 이름을 검증한다',()=>{
  const lib=createNotionViewLibrary({accountId:'A',storage:memory(),columnKeys:columns});
  const first=lib.save('첫째',sample),second=lib.save('복사',sample);
  lib.save('첫째 수정',{...sample,query:{q:'변경'}},first.key);
  lib.rename(second.key,'둘째');
  assert.deepEqual(lib.list().map(v=>v.label),['첫째 수정','둘째']);
  assert.equal(lib.get(first.key).saved.query.q,'변경');
  lib.remove(first.key);assert.equal(lib.get(first.key),null);assert.equal(lib.get(second.key).label,'둘째');
  assert.throws(()=>lib.save(' ',sample),/보기 이름/);
  assert.throws(()=>lib.rename(second.key,'x'.repeat(51)),/보기 이름/);
});
test('저장된 보기는 임의 권한·자료행·미지원 조건을 보존하지 않고 손상 저장소에서도 화면을 연다',()=>{
  const storage=memory(),options={accountId:'A',storage,columnKeys:columns};
  const lib=createNotionViewLibrary(options);
  const saved=lib.save('가상',{...sample,permissions:{write:true},rows:[{phone:'secret'}],query:{...sample.query,password:'hidden',
    rules:'{"mode":"or","conditions":[{"key":"PHONE_ENC","operator":"is","value":"hidden"}]}'},
    columns:{callResult:{values:['부재'],exclude:false},PHONE_ENC:{values:['hidden']}},columnLayout:['PHONE_ENC','targetName','targetName']});
  assert.equal(JSON.stringify(saved).includes('hidden'),false);
  assert.equal(saved.permissions,undefined);assert.equal(saved.rows,undefined);
  assert.deepEqual(saved.columnLayout,['targetName']);
  const key=[...storage.values.keys()][0];storage.setItem(key,'{broken');
  assert.deepEqual(createNotionViewLibrary(options).list(),[]);
});
test('저장 공간 오류가 발생하면 기존 보기와 저장 성공 상태를 바꾸지 않는다',()=>{
  const storage=memory(),lib=createNotionViewLibrary({accountId:'A',storage,columnKeys:columns});
  const saved=lib.save('기존',sample);
  storage.setItem=()=>{throw Error('quota');};
  assert.throws(()=>lib.rename(saved.key,'실패'),/저장할 수 없습니다/);
  assert.equal(lib.get(saved.key).label,'기존');
  const unavailable=createNotionViewLibrary({accountId:'A',columnKeys:columns});
  assert.deepEqual(unavailable.list(),[]);
  assert.throws(()=>unavailable.save('실패',sample),/저장할 수 없습니다/);
});
test('고급 조건은 담당 열만 사용하며 날짜 연산·개수·복수 정렬 제한을 지킨다',()=>{
  assert.ok(notionRuleFields.some(([key,label])=>key==='round-1'&&label==='1차 담당자'));
  assert.deepEqual(notionRuleOperators('district').map(([operator])=>operator),['is','isNot','empty','notEmpty']);
  assert.deepEqual(readNotionRules('{broken'),{mode:'and',conditions:[]});
  const rules=readNotionRules({mode:'or',conditions:[{key:'foundDate',operator:'between',value:'2026-12-01',valueTo:'2026-12-15'},
    {key:'round-1',operator:'contains',value:'가상'},{key:'round-1',operator:'before',value:'무효'},
    {key:'round-1-result',operator:'is',value:'부재'}]});
  assert.equal(rules.conditions.length,2);assert.equal(rules.conditions[1].key,'round-1');
  assert.equal(readNotionRules({mode:'and',conditions:Array(25).fill({key:'callResult',operator:'is',value:'부재'})}).conditions.length,20);
  assert.deepEqual(readNotionSorts([{key:'foundDate',dir:'desc'},{key:'foundDate',dir:'asc'},{key:'q',dir:'asc'},{key:'targetName',dir:'asc'}],
    ['foundDate','targetName']),[{key:'foundDate',dir:'desc'},{key:'targetName',dir:'asc'}]);
});
test('사용자 보기의 초기화와 표시 속성 복원은 저장된 보기의 설정을 따른다',()=>{
  const storage=memory(),lib=createNotionViewLibrary({accountId:'A',storage,columnKeys:columns});
  const view=lib.save('내 보기',sample);
  const controls={q:{value:''},sort:{value:''},dir:{value:''},rules:{value:'',maxLength:12000},sortBy:{value:''}};
  let filter={};const headers={snapshot:()=>structuredClone(filter),restore:value=>{filter=value||{};}};
  const state=createNotionState(new Map(),controls,headers);
  state.restore(view);assert.equal(controls.q.value,'가상 대상');assert.deepEqual(filter,sample.columns);
  controls.q.value='아직 저장하지 않은 변경';state.capture(view,null);
  state.restore(view,true);assert.equal(controls.q.value,'가상 대상');
  assert.deepEqual(notionColumnsFor(view,columns.map(key=>({key}))).map(c=>c.key),['targetName','round-1']);
  assert.equal(state.snapshot({id:'M2'}).member.id,'M2');
});
