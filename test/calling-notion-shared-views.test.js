import assert from 'node:assert/strict';
import test from 'node:test';
import { loadNotionViewLibrary } from '../frontend/assets/modules/calling-notion-preferences.js';
import { createNotionState } from '../frontend/assets/modules/calling-notion-views.js';

const endpoint='/api/programs/callingSheetNotion/notion/views';
const columnKeys=['targetName','callResult','foundDate','round-1'];
const sample={query:{q:'가상 검색',sort:'foundDate',dir:'desc'},columns:{callResult:{values:['부재'],exclude:true}},
  member:null,columnLayout:['targetName','round-1']};
function server(){
  let revision=0,views=[],failure;const calls=[];
  const api=(writable=true)=>({
    async get(url){assert.equal(url,endpoint);if(failure)throw failure;return {revision:String(revision),views:structuredClone(views),writable};},
    async put(url,body){
      assert.equal(url,endpoint);calls.push(structuredClone(body));
      if(failure)throw failure;
      if(!writable)throw Object.assign(Error('거부'),{status:403});
      if(body.revision!==String(revision))throw Object.assign(Error('충돌'),{status:409,code:'SHARED_SETTING_CONFLICT'});
      views=structuredClone(body.views);revision++;
      return {revision:String(revision),views:structuredClone(views),writable};
    },
  });
  return {api,calls,setFailure(value){failure=value;},get views(){return views;}};
}

test('공용 보기는 서버를 통해 서로 다른 계정·기기에서 저장·복원·복제·이름변경·삭제한다',async()=>{
  const remote=server(),first=await loadNotionViewLibrary({api:remote.api(),columnKeys}),second=await loadNotionViewLibrary({api:remote.api(),columnKeys});
  const saved=await first.save('공용 첫째',sample);
  assert.equal(saved.shared,true);assert.equal(saved.sharedRevision,'1');assert.equal(first.writable,true);
  assert.deepEqual(second.list(),[]);await second.refresh();assert.equal(second.get(saved.key).label,'공용 첫째');
  const copy=await second.save('공용 복제',second.get(saved.key).saved);
  await second.rename(copy.key,'공용 둘째');await first.refresh();
  assert.deepEqual(first.list().map(view=>view.label),['공용 첫째','공용 둘째']);
  await first.remove(saved.key);await second.refresh();assert.equal(second.get(saved.key),null);assert.equal(second.get(copy.key).label,'공용 둘째');
  const loaded=await loadNotionViewLibrary({api:remote.api(false),columnKeys});assert.equal(loaded.list().length,1);assert.equal(loaded.writable,false);
});

test('다른 사용자의 변경으로 충돌하면 현재 캐시를 덮어쓰지 않고 명시적 새로고침으로 복원한다',async()=>{
  const remote=server(),first=await loadNotionViewLibrary({api:remote.api(),columnKeys});
  const saved=await first.save('처음',sample),second=await loadNotionViewLibrary({api:remote.api(),columnKeys});
  await second.rename(saved.key,'다른 사용자 변경');
  await assert.rejects(first.rename(saved.key,'충돌할 변경'),error=>error.status===409&&/새로고침/.test(error.message));
  assert.equal(first.get(saved.key).label,'처음');assert.equal(remote.views[0].label,'다른 사용자 변경');
  await first.refresh();assert.equal(first.get(saved.key).label,'다른 사용자 변경');
  await first.rename(saved.key,'다시 저장');assert.equal(first.get(saved.key).label,'다시 저장');
});

test('서버 실패·읽기 전용 거부는 저장 성공으로 처리하지 않고 원래 보기를 유지한다',async()=>{
  const remote=server(),lib=await loadNotionViewLibrary({api:remote.api(),columnKeys});const saved=await lib.save('기존',sample);
  remote.setFailure(Object.assign(Error('가상 서버 오류'),{status:503}));
  await assert.rejects(lib.rename(saved.key,'실패'),/가상 서버 오류/);assert.equal(lib.get(saved.key).label,'기존');
  await assert.rejects(lib.refresh(),/가상 서버 오류/);assert.equal(lib.get(saved.key).label,'기존');
  await assert.rejects(loadNotionViewLibrary({api:remote.api(),columnKeys}),/가상 서버 오류/);
  remote.setFailure();const reader=await loadNotionViewLibrary({api:remote.api(false),columnKeys});const writes=remote.calls.length;
  await assert.rejects(reader.save('거부',sample),error=>error.status===403);
  await assert.rejects(reader.rename(saved.key,'거부'),error=>error.status===403);
  await assert.rejects(reader.remove(saved.key),error=>error.status===403);
  assert.equal(remote.calls.length,writes);assert.equal(reader.list()[0].label,'기존');
});

test('공용 서버 저장에는 허용된 설정만 보내고 브라우저 저장소나 클라이언트 메타는 사용하지 않는다',async()=>{
  const remote=server();const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('브라우저 저장소 접근 금지');}});
  try{
    const lib=await loadNotionViewLibrary({api:remote.api(),columnKeys});
    const saved=await lib.save('검증',{...sample,permissions:{write:true},rows:[{phone:'비공개'}],query:{...sample.query,password:'비공개'},columnLayout:['targetName','PHONE_ENC']});
    const read=lib.list();read[0].saved.query.q='외부 변경';assert.equal(lib.get(saved.key).saved.query.q,'가상 검색');
    await lib.rename(saved.key,'다음');
    for(const call of remote.calls){
      const text=JSON.stringify(call);assert.ok(!text.includes('비공개'));assert.ok(!text.includes('sharedRevision'));assert.ok(!text.includes('"shared"'));
      assert.equal(call.views[0].permissions,undefined);assert.deepEqual(call.views[0].columnLayout,['targetName']);
    }
  }finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;}
});

test('손상된 서버 응답은 빈 보기로 정상화하지 않으며 새로고침 실패 시 기존 설정을 보존한다',async()=>{
  const remote=server(),api=remote.api(),lib=await loadNotionViewLibrary({api,columnKeys});const view=await lib.save('기존',sample);
  api.get=async()=>({revision:'2',writable:true,views:[{key:view.key,label:'잘못된 응답'}]});
  await assert.rejects(lib.refresh(),/응답/);assert.equal(lib.get(view.key).label,'기존');
  await assert.rejects(loadNotionViewLibrary({api,columnKeys}),/응답/);
});

function fakeSelect(values){
  const control={options:values.map(value=>({value})),value:'',
    ownerDocument:{createElement(){return {attributes:{},setAttribute(key,value){this.attributes[key]=value;}};}},
    append(option){option.remove=()=>{control.options=control.options.filter(item=>item!==option);};control.options.push(option);},
    querySelectorAll(){return control.options.filter(option=>Object.hasOwn(option.attributes||{},'data-notion-shared-condition'));},
  };
  return control;
}
test('다른 구역의 공용 보기 조건은 선택지에 없어도 공란으로 완화하지 않고 안전한 불투명 값으로 유지한다',()=>{
  const district=fakeSelect(['','R1\u001fD1']),controls={district,sort:{value:''},dir:{value:''}};
  let headers={};const state=createNotionState(new Map(),controls,{snapshot:()=>headers,restore:value=>{headers=value||{};}});
  const shared={key:'custom-foreign',shared:true,sharedRevision:'1',saved:{query:{district:'R2\u001fD2'},columns:{},member:null}};
  state.restore(shared);
  assert.equal(district.value,'R2\u001fD2');assert.equal(state.snapshot(null).query.district,'R2\u001fD2');
  const retained=district.options.find(option=>option.value==='R2\u001fD2');assert.equal(retained.disabled,true);assert.equal(retained.textContent,'공용 보기 조건');
  state.restore({key:'all'});assert.equal(district.value,'');assert.ok(!district.options.includes(retained));
});

test('새로 게시된 서버 보기 revision은 이전 세션의 임시 조건을 대체하고 같은 revision 내 탭 전환은 보존한다',()=>{
  const controls={q:{value:''},sort:{value:''},dir:{value:''}};let columns={};
  const state=createNotionState(new Map(),controls,{snapshot:()=>columns,restore:value=>{columns=value||{};}});
  const view={key:'custom-common',shared:true,sharedRevision:'r1',saved:{query:{q:'공용 원본'},columns:{},member:null}};
  state.restore(view);assert.equal(controls.q.value,'공용 원본');controls.q.value='임시 변경';state.capture(view,null);
  state.restore(view);assert.equal(controls.q.value,'임시 변경');
  state.restore({...view,sharedRevision:'r2',saved:{...view.saved,query:{q:'새 게시 조건'}}});assert.equal(controls.q.value,'새 게시 조건');
});

test('공용 보기의 이전 레이아웃은 유지하고 새 저장은 이력 숨김을 구별하는 버전을 서버에 보존한다',async()=>{
  const legacy={key:'custom-legacy',label:'이전 보기',custom:true,saved:{query:{},columns:{},member:null},columnLayout:['targetName','callResult']};
  let remote={revision:'old',writable:true,views:[legacy]};
  const writes=[];
  const api={get:async()=>structuredClone(remote),put:async(_,body)=>{
    writes.push(structuredClone(body));remote={...body,revision:'next',writable:true};return structuredClone(remote);
  }};
  const lib=await loadNotionViewLibrary({api,columnKeys:[...columnKeys,'history']});
  assert.equal(lib.get(legacy.key).columnLayoutVersion,undefined);
  const renderer=await import('../frontend/assets/modules/calling-notion-views.js');
  const available=['targetName','callResult','history'].map(key=>({key}));
  assert.deepEqual(renderer.notionColumnsFor(lib.get(legacy.key),available).map(column=>column.key),['targetName','callResult','history']);
  await lib.rename(legacy.key,'이전 이름 변경');assert.equal(writes.at(-1).views[0].columnLayoutVersion,undefined);
  const hidden=await lib.save('이력 숨김',{query:{},columns:{},member:null,columnLayout:['targetName','callResult']});
  assert.equal(hidden.columnLayoutVersion,2);assert.equal(writes.at(-1).views[1].columnLayoutVersion,2);
  const reload=await loadNotionViewLibrary({api,columnKeys:[...columnKeys,'history']});
  assert.deepEqual(renderer.notionColumnsFor(reload.get(hidden.key),available).map(column=>column.key),['targetName','callResult']);
  const shown=await reload.save('이력 표시',{query:{},columns:{},member:null,columnLayout:['targetName','history','callResult']},hidden.key);
  assert.equal(shown.columnLayoutVersion,2);
  assert.deepEqual(renderer.notionColumnsFor(shown,available).map(column=>column.key),['targetName','history','callResult']);
});
