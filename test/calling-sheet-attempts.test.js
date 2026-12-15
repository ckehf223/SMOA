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
globalThis.document={createElement:tag=>new Element(tag),createTextNode:text=>new TextNode(text)};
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
    result:form.querySelectorAll('input').find(node=>node.getAttribute('placeholder')==='예: 부재, 재통화, 만픽'),
    notes:form.querySelector('textarea'),save:form.querySelectorAll('button').find(node=>node.getAttribute('type')==='submit')};};
  return {root,row,drafts,toasts,saved,api,open};
}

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

test('history requests use the selected sheet program permission route without falling back',async()=>{
  for(const programId of ['callingSheet','callingSheetNotion']) {
    const requests=[],h=harness({ctx:{programId,toast(){},api:{get:async path=>{requests.push(path);return [];}}}});
    await h.api.history(h.row);
    assert.deepEqual(requests,[`/api/programs/${programId}/items/42/attempts`]);
    h.root.querySelector('dialog').close();
  }
});
