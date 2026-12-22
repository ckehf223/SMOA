import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createRoundAttempts } from '../frontend/assets/modules/calling-sheet-attempts.js';

// A small DOM double runs the actual dialog module and its asynchronous save contract.
// Browser layout/focus behavior is checked separately in the responsive UI fixture.
class FakeNode {}
class TextNode extends FakeNode { constructor(text) { super(); this.textContent=String(text); } }
class Element extends FakeNode {
  constructor(tag) { super(); this.tagName=tag;this.children=[];this.attrs=new Map();this.handlers=new Map();this.disabled=false;this.inert=false;this.value='';this.dataset={};this.classList={add(){},toggle(){}}; }
  set textContent(value) { this.text=String(value);this.children=[]; }
  get textContent() { return this.text || this.children.map(child=>child.textContent).join(''); }
  append(...children) { for(const child of children) { this.children.push(child);child.parent=this; } }
  replaceChildren(...children) { this.text='';this.children=[];this.append(...children); }
  setAttribute(name,value) { this.attrs.set(name,String(value)); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  matches(selector) { return selector.split(',').some(part=>part.trim()===this.tagName || part.trim()==='[aria-busy="true"]' && this.getAttribute('aria-busy')==='true'); }
  querySelectorAll(selector) { return this.children.flatMap(child=>child instanceof Element?[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]:[]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  addEventListener(type,handler) { if(!this.handlers.has(type))this.handlers.set(type,[]);this.handlers.get(type).push(handler); }
  async dispatch(type) { const event={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},currentTarget:this};for(const handler of this.handlers.get(type)||[])await handler(event);return event; }
  showModal() { this.open=true; }
  reportValidity() { return true; }
  close() { this.open=false;void this.dispatch('close'); }
  remove() { if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this);this.parent=null; }
  focus() { this.focused=true; }
  get isConnected() { return Boolean(this.parent || this.isRoot); }
}
const originalGlobals = Object.fromEntries(['Node','HTMLElement','document','window'].map(key=>[key,globalThis[key]]));
after(()=>{for(const [key,value] of Object.entries(originalGlobals)) {
  if(value===undefined)delete globalThis[key];else globalThis[key]=value;
}});
globalThis.Node=FakeNode;
globalThis.HTMLElement=Element;
globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag),createTextNode:text=>new TextNode(text)};
let confirmation='';
globalThis.window={confirm:message=>{confirmation=message;return true;}};

function harness(overrides={}) {
  const root=new Element('div');root.isRoot=true;
  const drafts=new Map(),toasts=[],saved=[];
  const row={id:'42',targetName:'가상 대상자',rounds:[],roundResults:{},roundRevisions:{'001':'rev'},roundAttemptCounts:{'001':2}};
  const api=createRoundAttempts({ctx:{programId:'callingSheet',toast:(...args)=>toasts.push(args),api:{get:async()=>[]}},opts:{defaultRounds:[{code:'001',label:'당일콜링'}],canRecordAttempts:true},root,
    getAssigned:()=>({callerName:'가상 담당자'}),getDraft:(_,code)=>drafts.get(code),setDraft:(_,code,value)=>{drafts.set(code,value);return true;},
    saveImmediately:()=>true,saveRow:async()=>true,afterSaved:value=>saved.push(value),...overrides});
  const open=async()=>{await api.input(row,'001');const dialog=root.querySelector('dialog'),form=dialog.querySelector('form');return {dialog,form,
    result:form.querySelector('select')||form.querySelectorAll('input').find(node=>node.getAttribute('placeholder')==='예: 부재, 재통화, 만픽'),
    notes:form.querySelector('textarea'),save:form.querySelectorAll('button').find(node=>node.getAttribute('type')==='submit')};};
  return {root,row,drafts,toasts,saved,api,open};
}

function notion(overrides={}) {
  const writes=[];
  const h=harness({ctx:{programId:'callingSheetNotion',toast(){},api:{get:async()=>[]}},
    createResultControl(value) {
      const control=new Element('select');control.value=value;
      return {control,element:control,focus:()=>control.focus()};
    },
    saveRow:async()=>{writes.push(h.drafts.get('001'));commit();return true;},
    ...overrides});
  function commit(id='C42') {
    const item=h.drafts.get('001');
    if(item.action==='reset')delete h.row.roundResults['001'];
    else h.row.roundResults['001']={...item,id,rowVersion:(item.callingVersion||0)+1};
    h.row.attemptCount=Object.keys(h.row.roundResults).length;
    h.drafts.delete('001');h.api.refresh(h.row);
  }
  return {...h,writes,commit};
}

test('Notion refreshes the row before opening, ignores a second click and skips an editor on failed refresh',async()=>{
  let release,calls=0;
  const h=notion({beforeResult:()=>new Promise(resolve=>{calls++;release=resolve;})});
  const opening=h.api.input(h.row,'001');
  await h.api.input(h.row,'001');
  assert.equal(calls,1);assert.equal(h.root.querySelector('dialog'),null);
  release(false);await opening;assert.equal(h.root.querySelector('dialog'),null);
  const next=h.open();
  h.row.roundResults['001']={id:'91',rowVersion:3,date:'2026-12-13',time:'13:00',caller:'가상 담당자',result:'만픽'};
  release(true);
  const {result,dialog}=await next;assert.equal(result.value,'만픽');
  result.value='부재';await result.dispatch('change');
  assert.equal(h.writes[0].action,'edit');assert.equal(h.writes[0].callingId,'91');assert.equal(h.writes[0].callingVersion,3);
  dialog.close();
});

test('Notion chooses once, repaints round/history, and amends the returned ID on later changes',async()=>{
  const h=notion(),round=h.api.roundCell(h.row,{code:'001',label:'당일콜링'},new Element('select')),history=h.api.historyButton(h.row);
  h.root.append(round,history);
  const {form,dialog,result,notes,save}=await h.open();
  assert.equal(save.hidden,true);
  notes.value='가상 메모';await notes.dispatch('input');await notes.dispatch('blur');
  assert.equal(h.writes.length,0);
  result.value='재통화';await result.dispatch('change');
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].action,'create');
  assert.equal(h.writes[0].notes,'가상 메모');assert.ok(h.writes[0].requestId);
  assert.match(round.textContent,/재통화/);assert.match(history.title,/1건/);
  assert.equal(dialog.open,true);assert.match(form.textContent,/저장됨/);
  await result.dispatch('change');await notes.dispatch('blur');await form.dispatch('submit');
  assert.equal(h.writes.length,1);
  const caller=form.querySelectorAll('input').find(node=>node.value==='가상 담당자');
  caller.value='수정 담당자';await caller.dispatch('input');await caller.dispatch('blur');
  const date=form.querySelectorAll('input').find(node=>node.getAttribute('type')==='date');
  date.value='2026-12-15';await date.dispatch('change');
  const hour=form.querySelectorAll('input').find(node=>node.getAttribute('inputmode')==='numeric');
  hour.value='7';await hour.dispatch('input');await hour.dispatch('blur');
  assert.equal(h.writes.length,4);
  assert.deepEqual(h.writes.slice(1).map(item=>[item.action,item.callingId,item.callingVersion]),
    [['edit','C42',1],['edit','C42',2],['edit','C42',3]]);
  assert.equal(h.writes.at(-1).time,'07:00');assert.equal(h.writes.at(-1).caller,'수정 담당자');
  assert.equal(h.writes.at(-1).date,'2026-12-15');
  await form.querySelectorAll('button').find(node=>node.textContent==='닫기').dispatch('click');
  assert.equal(dialog.open,false);assert.equal(h.writes.length,4);
});

test('in-flight result and IME edits coalesce into one update of the new record, even on closing',async()=>{
  const writes=[];let release;
  const h=notion({saveRow:async()=>{
    writes.push(h.drafts.get('001'));
    if(writes.length===1)await new Promise(resolve=>{release=resolve;});
    h.commit();return true;
  }});
  const {form,dialog,result,notes}=await h.open();
  result.value='부재';const first=result.dispatch('change');
  result.value='재통화';await result.dispatch('change');
  await notes.dispatch('compositionstart');notes.value='ㄱ';await notes.dispatch('input');await notes.dispatch('blur');
  notes.value='가상 메모';await notes.dispatch('compositionend');
  await form.querySelectorAll('button').find(node=>node.textContent==='닫기').dispatch('click');
  assert.equal(dialog.open,true);assert.equal(writes.length,1);
  release();await first;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(dialog.open,false);assert.equal(writes.length,2);
  assert.equal(writes[1].action,'edit');assert.equal(writes[1].callingId,'C42');
  assert.equal(writes[1].result,'재통화');assert.equal(writes[1].notes,'가상 메모');
});

test('Notion retains the original uncertain submission and prevents a replay from redirecting another edit',async()=>{
  const writes=[];
  const h=notion({attemptProblem:()=> 'uncertain',isAttemptReplay:()=>true,saveRow:async()=>{
    writes.push(h.drafts.get('001'));if(writes.length===1)return false;
    h.commit('later');return true;
  }});
  const {form,dialog,result,notes,save}=await h.open();
  result.value='부재';await result.dispatch('change');
  assert.ok(dialog.open);assert.ok(!save.hidden);assert.equal(result.disabled,true);assert.ok(notes.readOnly);
  assert.match(form.textContent,/응답을 확인하지 못했습니다/);
  await notes.dispatch('blur');assert.equal(writes.length,1);
  await form.dispatch('submit');
  assert.equal(writes.length,2);assert.strictEqual(writes[0],writes[1]);assert.ok(save.hidden);
  assert.equal(result.disabled,true);assert.match(form.textContent,/이력을 확인한 뒤/);
  await form.dispatch('submit');assert.equal(writes.length,2);
  dialog.close();
});

test('a fresh acknowledged retry allows later edits of the same calling ID',async()=>{
  const writes=[];
  const h=notion({attemptProblem:()=> 'uncertain',saveRow:async()=>{
    writes.push(h.drafts.get('001'));if(writes.length===1)return false;
    h.commit();return true;
  }});
  const {form,dialog,result,notes}=await h.open();
  result.value='부재';await result.dispatch('change');
  assert.ok(result.disabled);await form.dispatch('submit');assert.equal(result.disabled,false);
  notes.value='확인 후 수정';await notes.dispatch('input');await notes.dispatch('blur');
  assert.equal(writes.length,3);assert.strictEqual(writes[0],writes[1]);
  assert.equal(writes[2].action,'edit');assert.equal(writes[2].callingId,'C42');
  dialog.close();
});

test('a rejected input can be corrected in the same Notion dialog',async()=>{
  const writes=[];
  const h=notion({attemptProblem:()=> 'invalid',saveRow:async()=>{
    writes.push(h.drafts.get('001'));if(writes.length===1)return false;
    h.commit();return true;
  }});
  const {dialog,result,save}=await h.open();
  result.value='변경 전';await result.dispatch('change');
  assert.ok(dialog.open);assert.ok(save.hidden);assert.equal(result.disabled,false);
  result.value='변경 후';await result.dispatch('change');
  assert.equal(writes.length,2);assert.equal(writes[0].requestId,writes[1].requestId);
  assert.equal(h.row.roundResults['001'].result,'변경 후');
  dialog.close();
});

test('Notion conflict keeps the attempted result available in the sheet without a blind retry',async()=>{
  let writes=0;
  const h=notion({attemptProblem:()=> 'conflict',saveRow:async()=>{writes++;return false;}});
  const {form,dialog,result,save}=await h.open();
  result.value='부재';await result.dispatch('change');
  assert.ok(dialog.open);assert.ok(save.hidden);assert.match(form.textContent,/다른 사용자/);
  await form.dispatch('submit');assert.equal(writes,1);
  await form.querySelectorAll('button').find(node=>node.textContent==='닫기').dispatch('click');
  assert.equal(dialog.open,false);assert.equal(h.drafts.get('001').result,'부재');
});

test('Notion navigation guard preserves incomplete fields and commits pending timer edits without closing',async()=>{
  const h=notion();
  const {dialog,result,notes}=await h.open();
  assert.equal(h.api.hasPending(),false);
  notes.value='첫 입력';await notes.dispatch('input');
  assert.equal(h.api.hasPending(),true);
  assert.equal(await h.api.flushPending(),false);
  assert.equal(h.writes.length,0);assert.ok(dialog.open);
  result.value='재통화';await result.dispatch('change');
  assert.equal(h.api.hasPending(),false);
  notes.value='이어진 입력';await notes.dispatch('input');
  assert.equal(h.api.hasPending(),true);
  assert.equal(await h.api.flushPending(),true);
  assert.equal(h.api.hasPending(),false);assert.ok(dialog.open);
  assert.equal(h.writes.length,2);assert.equal(h.writes.at(-1).notes,'이어진 입력');
  dialog.close();
});

test('Notion navigation waits for a pending create before amending it with later typing',async()=>{
  const writes=[];let release;
  const h=notion({saveRow:async()=>{
    writes.push(h.drafts.get('001'));
    if(writes.length===1)await new Promise(resolve=>{release=resolve;});
    h.commit();return true;
  }});
  const {dialog,result,notes}=await h.open();
  result.value='부재';const first=result.dispatch('change');
  notes.value='이후 수정';await notes.dispatch('input');
  const finish=h.api.flushPending();
  assert.equal(writes.length,1);assert.equal(h.api.hasPending(),true);
  release();await first;assert.equal(await finish,true);
  assert.equal(writes.length,2);assert.equal(writes[1].action,'edit');
  assert.equal(writes[1].notes,'이후 수정');assert.equal(h.api.hasPending(),false);
  assert.equal(dialog.open,true);dialog.close();
});

test('Notion prevents invalid callers from saving and retains minutes on a non-time edit',async()=>{
  const h=notion();
  h.row.roundResults['001']={id:'C42',rowVersion:5,date:'2026-12-14',time:'09:35',caller:'가상 담당자',result:'부재'};
  const {form,result,dialog}=await h.open();
  const caller=form.querySelectorAll('input').find(node=>node.value==='가상 담당자');
  caller.value=' ';result.value='재통화';await result.dispatch('change');
  assert.equal(h.writes.length,0);assert.equal(await h.api.flushPending(),false);
  caller.value='다른 담당자';await caller.dispatch('input');await caller.dispatch('blur');
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].time,'09:35');dialog.close();
});

test('Notion keeps an explicit confirmation for deleting the entire round after a newly saved result',async()=>{
  const h=notion();
  const {form,result,dialog}=await h.open();
  const reset=form.querySelectorAll('button').find(node=>node.textContent==='이 차수 초기화 저장');
  assert.equal(reset.hidden,true);
  result.value='부재';await result.dispatch('change');
  assert.equal(reset.hidden,false);
  const previous=window.confirm;
  try {
    window.confirm=()=>false;
    await reset.dispatch('click');assert.equal(h.writes.length,1);assert.equal(dialog.open,true);
    window.confirm=previous;
    await reset.dispatch('click');await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.writes.length,2);assert.equal(h.writes[1].action,'reset');
    assert.equal(h.writes[1].revision,'rev');assert.equal(dialog.open,false);
  }finally{window.confirm=previous;}
});

test('Notion never applies subsequent notes to a different latest result after backdating a call',async()=>{
  const h=notion();
  h.row.roundResults['001']={id:'old',rowVersion:4,date:'2026-12-14',time:'09:00',caller:'가상 담당자',result:'부재'};
  const {form,dialog,notes}=await h.open();
  const date=form.querySelectorAll('input').find(node=>node.getAttribute('type')==='date');
  date.value='2026-12-01';await date.dispatch('change');
  assert.equal(h.writes[0].callingId,'old');assert.equal(h.writes[0].callingVersion,4);
  assert.ok(notes.readOnly);assert.match(form.textContent,/이력을 확인한 뒤/);
  notes.value='저장하지 않을 메모';await notes.dispatch('blur');
  assert.equal(h.writes.length,1);dialog.close();
});

test('immediate save stays open while pending, preserves values/request ID after failure, and closes only after retry succeeds',async()=>{
  let resolve,attempts=0;
  const h=harness({saveRow:()=>{attempts++;return new Promise(done=>{resolve=done;});}});
  const {dialog,form,result,notes,save}=await h.open();result.value='재통화';notes.value='가상 메모';
  assert.equal(save.textContent,'결과 저장');
  const first=form.dispatch('submit');
  assert.equal(dialog.open,true);assert.equal(form.getAttribute('aria-busy'),'true');
  assert.ok(form.querySelectorAll('input, select, textarea, button').every(node=>node.disabled));
  assert.ok(form.children.filter(node=>node.getAttribute?.('role')!=='status').every(node=>node.inert));
  assert.equal((await dialog.dispatch('cancel')).defaultPrevented,true);
  const requestId=h.drafts.get('001').requestId;resolve(false);await first;
  assert.equal(dialog.open,true);assert.equal(form.getAttribute('aria-busy'),null);assert.equal(result.value,'재통화');assert.equal(notes.value,'가상 메모');assert.equal(save.disabled,false);
  assert.match(form.textContent,/저장하지 못했습니다/);
  const second=form.dispatch('submit');assert.equal(h.drafts.get('001').requestId,requestId);resolve(true);await second;
  assert.equal(attempts,2);assert.equal(dialog.open,false);assert.deepEqual(h.saved,[h.row]);
});

test('a thrown save error preserves the form and provides a retry',async()=>{
  let attempts=0;const h=harness({saveRow:async()=>{if(++attempts===1)throw new Error('가상 저장 오류');return true;}});
  const {dialog,form,result,save}=await h.open();result.value='부재';await form.dispatch('submit');
  assert.equal(dialog.open,true);assert.equal(result.value,'부재');assert.equal(save.disabled,false);assert.match(form.textContent,/가상 저장 오류/);
  const requestId=h.drafts.get('001').requestId;await form.dispatch('submit');assert.equal(h.drafts.get('001').requestId,requestId);assert.equal(dialog.open,false);
});

test('desktop apply retains local draft semantics without invoking immediate-save callbacks',async()=>{
  let writes=0;const h=harness({saveImmediately:()=>false,saveRow:async()=>{writes++;return true;}});
  const {dialog,form,result,save}=await h.open();assert.equal(save.textContent,'입력 적용');result.value='만픽';await form.dispatch('submit');
  assert.equal(writes,0);assert.equal(dialog.open,false);assert.equal(h.drafts.get('001').result,'만픽');assert.equal(h.saved.length,0);assert.match(h.toasts[0][0],/상단 저장/);
});

test('immediate reset uses explicit save wording and persists before closing',async()=>{
  let resolve;const h=harness({saveRow:()=>new Promise(done=>{resolve=done;})});h.row.roundResults['001']={id:'99',rowVersion:2,result:'부재',date:'2026-12-13',caller:'가상 담당자'};
  const {dialog,form}=await h.open();const reset=form.querySelectorAll('button').find(node=>node.textContent==='이 차수 초기화 저장');
  await reset.dispatch('click');assert.equal(h.drafts.get('001').action,'reset');assert.equal(dialog.open,true);assert.doesNotMatch(confirmation,/상단 저장/);
  resolve(true);await new Promise(done=>setImmediate(done));assert.equal(dialog.open,false);assert.equal(h.saved.length,1);
});

test('배분 내역은 선택·입력·닫기로 저장하지 않고 결과 저장에만 요청한다', async () => {
  const h=notion({ctx:{programId:'callingAssign',toast(){},api:{get:async()=>[]}}});
  const saved=[];
  async function open() {
    const dialog=await h.api.input(h.row,'001',null,async value=>{ saved.push(value); return true; });
    const form=dialog.querySelector('form'), result=form.querySelector('select');
    result.value='부재';
    await result.dispatch('change');
    const notes=form.querySelector('textarea');
    notes.value='수동 저장';
    await notes.dispatch('input');
    await notes.dispatch('blur');
    assert.equal(h.drafts.size,0);
    assert.equal(h.writes.length,0);
    return form;
  }
  const first=await open();
  await first.querySelectorAll('button').find(b=>b.textContent==='닫기').dispatch('click');
  assert.equal(saved.length,0);
  await (await open()).dispatch('submit');
  assert.equal(saved.length,1);
  assert.equal(saved[0].result,'부재');
  assert.equal(saved[0].notes,'수동 저장');
  assert.equal(h.drafts.size,0);
});

test('history requests use the selected sheet program permission route without falling back',async()=>{
  for(const programId of ['callingSheet','callingSheetNotion']) {
    const requests=[],h=harness({ctx:{programId,toast(){},api:{get:async path=>{requests.push(path);return [];}}}});
    await h.api.history(h.row);
    assert.deepEqual(requests,[`/api/programs/${programId}/items/42/attempts`]);
    h.root.querySelector('dialog').close();
  }
});

test('추가 정보는 같은 통화의 재수정·비우기에도 유지되고 다른 차수에 복사되지 않는다', async () => {
  const h=notion();
  const {form,result,dialog}=await h.open();
  const get=(node,name)=>node.querySelectorAll('input').find(input=>input.getAttribute('aria-label')===name);
  get(form,'만남 일자').value='2026-12-25';
  get(form,'만남 시간').value='14:30';
  get(form,'선호 장소').value='역 앞';
  get(form,'학교/직장정보').value='대학원';
  get(form,'MBTI').value='ENFP';
  result.value='만픽';await result.dispatch('change');
  assert.deepEqual(h.writes[0].details,{meetingDate:'2026-12-25',meetingTime:'14:30',preferredPlace:'역 앞',schoolWork:'대학원',mbti:'ENFP'});
  dialog.close();
  const edit=await h.open(), place=get(edit.form,'선호 장소');
  assert.equal(place.value,'역 앞');
  place.value='';await place.dispatch('input');await place.dispatch('blur');
  assert.equal(h.writes[1].action,'edit');
  assert.deepEqual(h.writes[1].details,{meetingDate:'2026-12-25',meetingTime:'14:30',preferredPlace:'',schoolWork:'대학원',mbti:'ENFP'});
  assert.equal(get(edit.form,'만남 일자').value,'2026-12-25');
  const time = get(edit.form,'만남 시간');
  assert.equal(time.value,'14:30');
  time.value='';await time.dispatch('change');
  assert.equal(h.writes[2].details.meetingTime,'');
  edit.dialog.close();
  h.row.roundResults={};
  const next=await h.open();
  assert.equal(get(next.form,'MBTI').value,'');
  next.dialog.close();
});
