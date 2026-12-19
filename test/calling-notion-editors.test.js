import assert from 'node:assert/strict';
import test,{after} from 'node:test';
import {createNotionEditors,notionCellPatch,notionEditableFields} from '../frontend/assets/modules/calling-notion-editors.js';
import {createCallingMobile} from '../frontend/assets/modules/calling-sheet-mobile.js';

class NodeDouble{}
class TextDouble extends NodeDouble{constructor(value){super();this.textContent=String(value);}}
class ElementDouble extends NodeDouble{
  constructor(tag){super();this.tagName=tag.toUpperCase();this.children=[];this.attrs=new Map();this.handlers=new Map();this.style={};this.dataset={};this.classList={add(){},toggle(){}};this.disabled=false;}
  set value(value){this._value=String(value??'');}
  get value(){return this._value??(this.tagName==='SELECT'?(this.options.find(option=>option.selected)||this.options[0])?.value:'')??'';}
  get options(){return this.children.filter(node=>node.tagName==='OPTION');}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text||this.children.map(node=>node.textContent).join('');}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){this.text='';this.children=[];this.append(...nodes);}
  setAttribute(key,value){this.attrs.set(key,String(value));if(key==='id')this.id=String(value);}
  getAttribute(key){return this.attrs.get(key)??null;}
  hasAttribute(key){return this.attrs.has(key);}
  removeAttribute(key){this.attrs.delete(key);}
  matches(selector){return selector.split(',').some(part=>{
    part=part.trim();if(part===':invalid')return this.required&&!this.value;
    if(part.startsWith('.'))return (this.className||'').split(' ').includes(part.slice(1));
    const attr=/^\[([^=]+)(?:="([^"]*)")?\]$/.exec(part);
    return attr?this.hasAttribute(attr[1])&&(attr[2]===undefined||this.getAttribute(attr[1])===attr[2]):part.toUpperCase()===this.tagName;
  });}
  querySelectorAll(selector){return this.children.flatMap(node=>node instanceof ElementDouble?[...(node.matches(selector)?[node]:[]),...node.querySelectorAll(selector)]:[]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(type,fn){if(!this.handlers.has(type))this.handlers.set(type,[]);this.handlers.get(type).push(fn);}
  async dispatch(type){for(const fn of this.handlers.get(type)||[])await fn({type,target:this,currentTarget:this,preventDefault(){}});}
  dispatchEvent(event){for(const fn of this.handlers.get(event.type)||[])fn(event);return true;}
  focus(){document.activeElement=this;}
  reportValidity(){return !this.matches(':invalid')&&!this.querySelector(':invalid');}
  showModal(){this.open=true;}
  close(){this.open=false;void this.dispatch('close');}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
  get isConnected(){return this.isRoot||Boolean(this.parent?.isConnected);}
  get scrollHeight(){return 25+String(this.value).split('\n').length*18;}
}
const originals=Object.fromEntries(['Node','document','requestAnimationFrame'].map(key=>[key,globalThis[key]]));
after(()=>{for(const[key,value]of Object.entries(originals))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
globalThis.Node=NodeDouble;
globalThis.document={createElement:tag=>new ElementDouble(tag),createElementNS:(_,tag)=>new ElementDouble(tag),createTextNode:value=>new TextDouble(value)};
globalThis.requestAnimationFrame=fn=>{fn();return 1;};

const fixture=()=>({id:'42',rowVersion:7,targetId:'T1',introducerId:'M1',targetName:'가상 대상자',phone:'010-0000-1234',phoneLast4:'1234',
  introducerName:'가상 인도자',regionCode:'R1',districtCode:'D1',sexCode:'여',ageText:'25',residence:'가상 거주지',preferredPlace:'가상 장소',
  consultTopic:'가상 주제',callStatus:'2차',callResult:'부재',foundDate:'2026-12-15',notes:'원래 메모\n둘째 줄',applicationRemarks:'신청 원문',
  manpikInfo:'첫째 줄\n둘째 줄',manpikConfirmedAt:'2026-12-16T13:00:00',assignedUserName:'기존 담당',assignedUserId:'A1',rounds:[]});
function harness({row=fixture(),canWrite=true,contactKeyAvailable=true}={}){
  const root=Object.assign(new ElementDouble('div'),{isRoot:true}),drafts=new Map(),anchors=[],changes=[],pending=new Set();
  const opts={canWrite,contactKeyAvailable,unassignedAllowed:true,accounts:[{id:'A1',name:'기존 담당'},{id:'A2',name:'새 담당'}],
    propertyOptions:{sexCode:[{value:'여',color:'pink'},{value:'남',color:'blue'}],
      preferredPlace:[{value:'건대',color:'pink'},{value:'잠실',color:'yellow'}],
      consultTopic:[{value:'아이덴티티',color:'blue'},{value:'아우라',color:'purple'}]}};
  const editors=createNotionEditors({root,opts,districts:[['R1\u001fD1','1구역'],['R1\u001fD2','2구역']],
    resultOptions:{list:()=>['부재'],writable:false},getDraft:row=>drafts.get(row.id),
    draftFor:row=>{if(!drafts.has(row.id))drafts.set(row.id,{id:row.id,rowVersion:row.rowVersion,fields:{},rounds:new Map(),attempts:new Map()});return drafts.get(row.id);},
    isPendingField:(_,key)=>pending.has(key),
    changed:(row,draft,meta)=>{changes.push(meta);if(!Object.keys(draft.fields).length)drafts.delete(row.id);},
    showPopup:(dialog,trigger)=>{anchors.push(trigger);dialog.showModal();}});
  return {root,row,drafts,editors,anchors,changes,pending,render:(key,gridCell=false)=>{const node=editors.render(row,key,{gridCell});root.append(node);return node;}};
}

test('cell patches preserve relationships and only append notes; found date and history are never writable',()=>{
  const row=fixture(),before=structuredClone(row);
  assert.deepEqual(notionCellPatch(row,'introducerName','수정 인도자'),{introducerName:'수정 인도자'});
  assert.deepEqual(notionCellPatch(row,'targetName','수정 대상자'),{targetName:'수정 대상자'});
  assert.deepEqual(notionCellPatch(row,'notes','추가 메모'),{notesAppend:'추가 메모'});
  assert.deepEqual(notionCellPatch(row,'district','R1\u001fD2'),{regionCode:'R1',districtCode:'D2'});
  for(const key of ['callStatus','foundDate','history','applicationRemarks','targetId','introducerId'])assert.throws(()=>notionCellPatch(row,key,'수정'),/수정할 수 없는/);
  assert.deepEqual(row,before);
});

test('every editable property has a cell editor and short cells keep the originating anchored control',async()=>{
  const h=harness();
  for(const[key]of notionEditableFields){const cell=h.render(key,true);assert.ok(cell);}
  const target=h.root.querySelector('[data-notion-edit="targetName"]');await target.dispatch('click');
  assert.equal(h.anchors.at(-1),target);
  const dialog=h.root.querySelector('dialog'),input=dialog.querySelector('input');
  input.value='취소할 이름';await input.dispatch('input');
  await dialog.querySelectorAll('button').find(button=>button.textContent==='취소').dispatch('click');
  assert.equal(h.drafts.size,0);
  await target.dispatch('click');const form=h.root.querySelector('form'),editor=form.querySelector('input');
  editor.value='저장할 이름';await editor.dispatch('input');await form.dispatch('submit');
  assert.deepEqual(h.drafts.get('42').fields,{targetName:'저장할 이름'});assert.equal(h.drafts.get('42').rowVersion,7);
  assert.equal(h.row.targetName,'가상 대상자');assert.match(target.textContent,/저장할 이름/);
  assert.equal(h.render('foundDate').tagName,'TIME');assert.equal(h.editors.commit(h.row,'foundDate','2026-01-01'),false);
});

test('status is read-only and follows assignments while owner and district edits preserve linked people',async()=>{
  const h=harness(),status=h.render('callStatus'),owner=h.render('assignedUserName'),district=h.render('district');
  assert.equal(status.tagName,'SPAN');assert.equal(status.textContent,'0차');
  assert.equal(h.editors.commit(h.row,'callStatus','5차'),false);
  assert.equal(notionEditableFields.some(([key])=>key==='callStatus'),false);
  owner.value='A2';await owner.dispatch('change');
  district.value='R1\u001fD2';await district.dispatch('change');
  assert.deepEqual(h.drafts.get('42').fields,{assignedUserId:'A2',regionCode:'R1',districtCode:'D2'});
  assert.equal(h.editors.display(h.row,'assignedUserName'),'새 담당');assert.equal(h.row.targetId,'T1');assert.equal(h.row.introducerId,'M1');
  assert.ok(!Object.hasOwn(h.drafts.get('42').fields,'assignedUserName'));
  assert.deepEqual(h.changes,[{mode:'now',keys:['assignedUserId']},{mode:'now',keys:['regionCode','districtCode']}]);
  h.drafts.get('42').rounds.set('3',{code:'3',callerName:'3차 가상 담당'});
  h.editors.refresh(h.row);
  assert.equal(status.textContent,'3차');
  assert.equal(h.editors.displayRow(h.row).callStatus,'3차');
  assert.equal(h.row.callStatus,'2차');
  h.drafts.get('42').rounds.set('3',{code:'3',remove:true});
  h.editors.refresh(h.row);assert.equal(status.textContent,'0차');
});

test('gender, preferred place and topic use fixed option controls and acknowledge immediate edits across views',()=>{
  const h=harness();
  for(const [key,next,color] of [['sexCode','남','blue'],['preferredPlace','잠실','yellow'],['consultTopic','아우라','purple']]){
    const grid=h.render(key,true),details=h.render(key);
    assert.equal(grid.querySelector('input'),null);
    assert.equal(details.querySelector('input'),null);
    assert.equal(grid.querySelector('[role="combobox"]').tagName,'BUTTON');
    assert.equal(details.querySelector('[role="combobox"]').tagName,'BUTTON');
    assert.equal(grid.querySelector('select').value,h.row[key]);
    assert.equal(h.editors.commit(h.row,key,next),true);
    assert.equal(grid.querySelector('select').value,next);
    assert.equal(details.querySelector('select').value,next);
    assert.ok(grid.querySelector('.'+color),key+' source color');
    assert.deepEqual(h.changes.at(-1),{mode:'now',keys:[key]});
    h.row[key]=next;delete h.drafts.get('42').fields[key];h.editors.refresh(h.row);
    assert.equal(grid.querySelector('select').value,next);
  }
});

test('anchored owner and date commit on selection and retain a revert while an acknowledgement is outstanding',async()=>{
  const h=harness(),trigger=h.render('assignedUserName',true);
  await trigger.dispatch('click');
  const owner=h.root.querySelector('select');
  owner.value='A2';await owner.dispatch('change');
  assert.equal(h.root.querySelector('dialog'),null);
  assert.deepEqual(h.drafts.get('42').fields,{assignedUserId:'A2'});
  h.pending.add('assignedUserId');
  await trigger.dispatch('click');
  const reverted=h.root.querySelector('select');
  reverted.value='A1';await reverted.dispatch('change');
  assert.deepEqual(h.drafts.get('42').fields,{assignedUserId:'A1'});
  const date=h.render('manpikConfirmedAt',true);
  await date.dispatch('click');
  const input=h.root.querySelector('input');
  input.value='2026-12-18';await input.dispatch('input');await input.dispatch('change');
  assert.equal(h.drafts.get('42').fields.manpikConfirmedAt,'2026-12-18T00:00:00');
  assert.deepEqual(h.changes,[{mode:'now',keys:['assignedUserId']},{mode:'now',keys:['assignedUserId']},{mode:'now',keys:['manpikConfirmedAt']}]);
});

test('text holds Korean IME input, debounces after composition, and flushes once on blur',async()=>{
  const h=harness(),info=h.render('manpikInfo',true);
  info.focus();await info.dispatch('compositionstart');
  info.value='ㄱ';await info.dispatch('input');
  info.value='가';await info.dispatch('compositionend');
  assert.deepEqual(h.changes.map(item=>item.mode),['hold','hold','debounce']);
  assert.deepEqual(h.changes.at(-1).keys,['manpikInfo']);
  info.value='가나다';await info.dispatch('input');
  h.row.manpikInfo='가';h.editors.refresh(h.row);
  assert.equal(info.value,'가나다');assert.equal(info.title,'가나다');
  await info.dispatch('blur');await info.dispatch('blur');
  assert.deepEqual(h.changes.map(item=>item.mode),['hold','hold','debounce','debounce','now']);
});

test('a popup edits through the queue, drops cancel after transmission, and does not resend on escape after ack',async()=>{
  const h=harness(),trigger=h.render('targetName',true);
  await trigger.dispatch('click');
  const dialog=h.root.querySelector('dialog'),input=dialog.querySelector('input');
  input.value='변경된 이름';await input.dispatch('input');
  assert.deepEqual(h.changes,[{mode:'debounce',keys:['targetName']}]);
  h.pending.add('targetName');h.editors.refresh(h.row);
  assert.doesNotMatch(dialog.textContent,/취소/);
  h.pending.clear();h.drafts.clear();h.row.targetName='변경된 이름';h.editors.refresh(h.row);
  await dialog.dispatch('cancel');assert.equal(dialog.open,false);
  assert.equal(h.changes.length,1);
  assert.match(trigger.textContent,/변경된 이름/);
});

test('opening and applying an unlinked existing owner does not silently clear it',async()=>{
  const h=harness({row:{...fixture(),assignedUserId:null,assignedUserName:'이전 회차 담당'}});
  const trigger=h.render('assignedUserName',true);await trigger.dispatch('click');
  await h.root.querySelector('form').dispatch('submit');assert.equal(h.drafts.size,0);
  h.editors.commit(h.row,'assignedUserName','');assert.deepEqual(h.drafts.get('42').fields,{assignedUserId:null});
});

test('legacy long notes and application remarks stay immutable while additions survive view changes',async()=>{
  const row={...fixture(),notes:'긴 원문'.repeat(800)},h=harness({row}),before=structuredClone(row);
  const first=h.render('notes',true),second=h.render('notes'),append=first.querySelector('textarea');
  assert.equal(append.value,'');assert.equal(append.getAttribute('maxlength'),'2000');
  assert.ok(first.textContent.includes(row.notes));assert.ok(first.textContent.includes(row.applicationRemarks));
  append.value='새 줄\n추가 내용';await append.dispatch('input');
  assert.deepEqual(h.drafts.get('42').fields,{notesAppend:'새 줄  추가 내용'});
  assert.equal(append.value,'새 줄  추가 내용');
  assert.equal(second.querySelector('textarea').value,'새 줄  추가 내용');assert.deepEqual(row,before);
  append.value='';await append.dispatch('input');assert.equal(h.drafts.size,0);
});

test('notes join the source and edits with two spaces per break without modifying the source',()=>{
  const row={...fixture(),applicationRemarks:'가\r\n나\r다',notes:'라\n\n마\u2028바\u2029사'};
  const h=harness({row}),grid=h.render('notes',true);
  const original=grid.querySelector('.notion-original-notes');
  assert.equal(original.textContent,'가  나  다  라    마  바  사');
  assert.equal(original.title,original.textContent);
  assert.equal(row.applicationRemarks,'가\r\n나\r다');
  row.notes='가  나  다';h.editors.refresh(row);
  assert.equal(original.textContent,'가  나  다');
});

test('append-only notes hold every intermediate value and clear all inputs only after one submission',async()=>{
  const h=harness(),grid=h.render('notes',true),details=h.render('notes'),control=grid.querySelector('textarea');
  control.focus();control.value='추가';await control.dispatch('input');
  control.value='추가 메모';await control.dispatch('input');
  control.dispatchEvent({type:'keydown',key:'Enter',ctrlKey:true,preventDefault(){}});
  await control.dispatch('blur');
  assert.deepEqual(h.changes.map(item=>item.mode),['hold','hold','now']);
  assert.deepEqual(h.changes.at(-1).keys,['notesAppend']);
  h.pending.add('notesAppend');h.editors.refresh(h.row);
  assert.ok(control.disabled);assert.ok(details.querySelector('textarea').disabled);
  h.pending.clear();h.drafts.clear();h.row.notes+='\n추가 메모';h.editors.refresh(h.row);
  assert.equal(control.disabled,false);assert.equal(control.value,'');
  assert.equal(details.querySelector('textarea').value,'');
  assert.match(grid.textContent,/원래 메모/);assert.match(details.textContent,/추가 메모/);
});

test('an IME completion following blur releases only the final note',async()=>{
  const h=harness(),control=h.render('notes',true).querySelector('textarea');
  await control.dispatch('compositionstart');control.value='ㅎ';await control.dispatch('input');await control.dispatch('blur');
  assert.ok(h.changes.every(item=>item.mode==='hold'));
  control.value='한글';await control.dispatch('compositionend');
  assert.equal(h.changes.at(-1).mode,'now');
  assert.equal(h.changes.filter(item=>item.mode==='now').length,1);
  assert.equal(h.drafts.get('42').fields.notesAppend,'한글');
});

test('manpik information is a multiline textarea with a live hover preview and no replacement of notes',async()=>{
  const h=harness(),control=h.render('manpikInfo',true);
  assert.equal(control.getAttribute('rows'),'1');
  assert.equal(h.render('manpikInfo').getAttribute('rows'),'2');
  assert.equal(control.tagName,'TEXTAREA');assert.equal(control.value,'첫째 줄\n둘째 줄');assert.equal(control.title,control.value);
  control.value='수정 첫째 줄\n수정 둘째 줄\n추가 줄';await control.dispatch('input');
  assert.deepEqual(h.drafts.get('42').fields,{manpikInfo:control.value});assert.equal(control.title,control.value);
  assert.ok(control.style.height.endsWith('px'));assert.equal(h.row.notes,'원래 메모\n둘째 줄');
});

test('result and other direct controls follow the same staged row across table and detail presentations',()=>{
  const h=harness(),grid=h.render('callResult',true),details=h.render('callResult');
  h.editors.commit(h.row,'callResult','재통화');
  assert.equal(grid.querySelector('select').value,'재통화');assert.equal(details.querySelector('select').value,'재통화');
  assert.equal(h.row.callResult,'부재');
  assert.deepEqual(h.changes,[{mode:'now',keys:['callResult']}]);
  h.row.callResult='만픽';h.drafts.clear();h.editors.refresh(h.row);
  assert.equal(grid.querySelector('select').value,'만픽');assert.equal(details.querySelector('select').value,'만픽');
});

test('readonly, deleted, and unavailable phone data keep source text visible and do not create drafts',()=>{
  for(const settings of [{canWrite:false},{row:{...fixture(),deleted:true}}]){
    const h=harness(settings);for(const[key]of notionEditableFields){const node=h.render(key,true);assert.equal(node.querySelector('input,textarea,select,button'),null);}
    assert.equal(h.editors.commit(h.row,'targetName','변경'),false);assert.equal(h.drafts.size,0);
  }
  const h=harness({contactKeyAvailable:false,row:{...fixture(),phone:null}});
  assert.match(h.render('phone',true).textContent,/끝 1234/);assert.equal(h.editors.commit(h.row,'phone','010-0000-5678'),false);
});

test('phone clearing is explicit and sheet-local, and a draft can be restored to the original value',async()=>{
  const h=harness();h.editors.commit(h.row,'phone',null);
  assert.deepEqual(h.drafts.get('42').fields,{phone:null});assert.equal(h.row.phone,'010-0000-1234');
  h.editors.commit(h.row,'phone',h.row.phone);assert.equal(h.drafts.size,0);
  h.editors.commit(h.row,'introducerName','다른 이름');assert.equal(h.row.introducerId,'M1');
});

test('Notion mobile workspace exposes owner, status, protected date, and all normally hidden editable fields',()=>{
  const h=harness(),requested=[];
  const mobile=createCallingMobile({root:h.root,opts:{canWrite:true},rounds:[],districtName:()=> '1구역',notion:true,
    getDisplayRow:h.editors.displayRow,getDraft:row=>h.drafts.get(row.id),draftCount:()=>h.drafts.size,isSaving:()=>false,
    narrowScreen:{matches:true},getQuery:()=>({}),isFresh:()=>true,refresh:async()=>true,
    renderField:(key,row)=>{requested.push(key);return h.editors.render(row,key);},renderAssignment:()=>new ElementDouble('span'),saveRow:async()=>false});
  mobile.setRows([h.row]);mobile.show(h.row);
  for(const key of ['callStatus','assignedUserName','targetName','phone','introducerName','district','foundDate','sexCode','ageText',
    'residence','preferredPlace','consultTopic','manpikInfo','manpikConfirmedAt','notes'])assert.ok(requested.includes(key),key);
  const dialog=h.root.querySelector('dialog');assert.equal(dialog.querySelector('[data-notion-field="foundDate"]'),null);
  assert.ok(dialog.querySelector('time'));assert.equal(dialog.querySelector('[data-notion-field="notesAppend"]').value,'');
});
