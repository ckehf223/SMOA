import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { callingSheetApiBase } from '../frontend/assets/modules/calling-sheet-api.js';
import { mount as mountSheet } from '../frontend/assets/modules/calling-sheet.js';
import { mount as mountNotion } from '../frontend/assets/modules/calling-sheet-notion.js';
import { createColumnFilters } from '../frontend/assets/modules/calling-sheet-filters.js';
import { mountPackages } from '../frontend/assets/modules/permission-packages.js';

class NodeDouble {}
class TextDouble extends NodeDouble {constructor(value){super();this.textContent=String(value);}}
class ElementDouble extends NodeDouble {
  constructor(tag){super();this.tagName=tag;this.children=[];this.attrs=new Map();this.handlers=new Map();this.style={};this.dataset={};
    this.classList={add(){},toggle(){}};this.value='';this.checked=false;this.disabled=false;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text||this.children.map(node=>node.textContent).join('');}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){this.text='';this.children=[];this.append(...nodes);}
  setAttribute(key,value){this.attrs.set(key,String(value));if(key==='id')this.id=String(value);}
  getAttribute(key){return this.attrs.get(key)??null;}
  hasAttribute(key){return this.attrs.has(key);}
  removeAttribute(key){this.attrs.delete(key);}
  matches(selector){return selector.split(',').some(part=>{
    part=part.trim();
    if(part.startsWith('.'))return (this.className||'').split(' ').includes(part.slice(1));
    const attr=/^\[([^=]+)(?:="([^"]*)")?\]$/.exec(part);
    return attr?this.hasAttribute(attr[1])&&(attr[2]===undefined||this.getAttribute(attr[1])===attr[2]):part===this.tagName;
  });}
  querySelectorAll(selector){return this.children.flatMap(child=>child instanceof ElementDouble?
    [...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]:[]);}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  addEventListener(type,fn){if(!this.handlers.has(type))this.handlers.set(type,[]);this.handlers.get(type).push(fn);}
  async dispatch(type){for(const fn of this.handlers.get(type)||[])await fn({type,target:this,currentTarget:this,preventDefault(){}});}
  showModal(){this.open=true;}
  close(){this.open=false;void this.dispatch('close');}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
  focus(){}
  getBoundingClientRect(){return {left:100,top:100,right:420,bottom:340,width:320,height:240};}
  get isConnected(){return this.isRoot||Boolean(this.parent?.isConnected);}
}
const original=Object.fromEntries(['Node','document','window','requestAnimationFrame','innerWidth','innerHeight'].map(key=>[key,globalThis[key]]));
after(()=>{for(const[key,value]of Object.entries(original)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});
globalThis.Node=NodeDouble;
globalThis.document={createElement:tag=>new ElementDouble(tag),createElementNS:(_,tag)=>new ElementDouble(tag),
  createTextNode:value=>new TextDouble(value),querySelector:()=>true,head:new ElementDouble('head')};
globalThis.window={addEventListener(){},removeEventListener(){}};
globalThis.requestAnimationFrame=fn=>{fn();return 1;};
globalThis.innerWidth=1200;globalThis.innerHeight=800;
const root=()=>Object.assign(new ElementDouble('div'),{isRoot:true});

test('only the two registered calling-sheet IDs produce API paths',()=>{
  assert.equal(callingSheetApiBase('callingSheet'),'/api/programs/callingSheet');
  assert.equal(callingSheetApiBase('callingSheetNotion'),'/api/programs/callingSheetNotion');
  for(const id of [undefined,'callingManage','../callingSheet','callingSheetNotion/items'])assert.throws(()=>callingSheetApiBase(id),/메뉴/);
});

test('each sheet loads options through its own permission route and a denial never retries through the other sheet',async()=>{
  for(const programId of ['callingSheet','callingSheetNotion']) {
    const calls=[],denied=Object.assign(Error('가상 권한 없음'),{status:403});
    const ctx={programId,container:root(),api:{get:async path=>{calls.push(path);if(path==='/api/auth/calendar')return {};throw denied;}}};
    await assert.rejects(mountSheet(ctx,{notion:programId==='callingSheetNotion'}),error=>error===denied);
    assert.deepEqual(calls,[`/api/programs/${programId}/options`,'/api/auth/calendar',
      ...(programId==='callingSheetNotion'?[`/api/programs/${programId}/notion/views`]:[])]);
  }
  await assert.rejects(mountNotion({programId:'callingSheet'}),/콜링시트 메뉴/);
});

test('한 필터 창의 전체 선택지는 입력할 때 재조회하지 않고 창을 다시 열면 최신 값으로 조회한다',async()=>{
  const calls=[],container=root(),trigger=new ElementDouble('button');container.append(trigger);
  const filters=createColumnFilters({ctx:{programId:'callingSheet',api:{get:async (path,{signal})=>{
    calls.push(signal);return {items:[{value:'과거 결과',count:3},{value:'부재',count:1}],truncated:false};
  }}},root:container,getQuery:()=>({}),onChange(){},labelValue:(_,value)=>value});
  filters.open('callResult','결과',trigger);await new Promise(done=>setImmediate(done));
  const search=container.querySelector('input');
  search.value='과거';await search.dispatch('input');
  assert.match(container.textContent,/과거 결과/);assert.doesNotMatch(container.textContent,/부재/);
  assert.equal(calls.length,1);
  container.querySelector('dialog').close();assert.equal(calls[0].aborted,true);
  filters.open('callResult','결과',trigger);await new Promise(done=>setImmediate(done));
  assert.equal(calls.length,2);assert.match(container.textContent,/부재/);container.querySelector('dialog').close();
});

test('column value reads follow the selected program, including when the server refuses the request',async()=>{
  for(const programId of ['callingSheet','callingSheetNotion']) {
    const calls=[],container=root(),trigger=new ElementDouble('button');container.append(trigger);
    const filters=createColumnFilters({ctx:{programId,api:{get:async path=>{calls.push(path);throw Object.assign(Error('가상 거부'),{status:403});}}},
      root:container,getQuery:()=>({roundCode:'1'}),onChange(){},labelValue:(_,value)=>value});
    filters.open('round-1','1차',trigger);await new Promise(done=>setImmediate(done));
    assert.equal(calls.length,1);assert.ok(calls[0].startsWith(`/api/programs/${programId}/column-values?`));
    assert.match(container.textContent,/권한이 없습니다/);container.querySelector('dialog').close();
  }
});

test('permission packages edit Notion access, write, and export independently of the original sheet',async()=>{
  const program=(programId,name)=>({programId,name,group:'콜링',active:true,actions:['read','write','export']});
  const programs=[program('callingSheet','콜링시트'),program('callingSheetNotion','콜링시트(노션)')];
  const readOnly={access:true,read:true,write:false,export:false};
  const pkg={packageId:'fixture',name:'가상 패키지',active:true,accountCount:0,
    permissions:{callingSheet:{...readOnly},callingSheetNotion:{...readOnly}},dataScope:{type:'ALL',districts:[]}};
  const container=root(),writes=[];
  const api={get:async path=>path==='/api/admin/packages'?[pkg]:path==='/api/admin/programs'?programs:{regions:[],districts:[]},
    patch:async(path,body)=>{writes.push({path,body:structuredClone(body)});return {...pkg,...body};}};
  await mountPackages({container,api,toast(){}});
  const input=label=>container.querySelectorAll('input').find(node=>node.getAttribute('aria-label')===label);
  const originalWrite=input('콜링시트 저장'),notionWrite=input('콜링시트(노션) 저장');
  const notionExport=input('콜링시트(노션) 내보내기');
  assert.ok(originalWrite&&notionWrite&&notionExport);assert.equal(notionWrite.disabled,false);
  notionWrite.checked=true;await notionWrite.dispatch('change');
  notionExport.checked=true;await notionExport.dispatch('change');
  assert.equal(originalWrite.checked,false);
  await container.querySelector('form').dispatch('submit');
  assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/admin/packages/fixture');
  assert.deepEqual(writes[0].body.permissions.callingSheet,readOnly);
  assert.deepEqual(writes[0].body.permissions.callingSheetNotion,{...readOnly,write:true,export:true});
  assert.deepEqual(pkg.permissions.callingSheetNotion,readOnly);
  const notionAccess=input('콜링시트(노션) 접근');notionAccess.checked=false;await notionAccess.dispatch('change');
  assert.equal(input('콜링시트 접근').checked,true);
  assert.equal(input('콜링시트(노션) 저장').disabled,true);
  await container.querySelector('form').dispatch('submit');
  assert.equal(writes.length,2);assert.deepEqual(writes[1].body.permissions,{callingSheet:readOnly});
});
