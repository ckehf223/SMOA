import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createResultOptions, createResultSelect } from '../frontend/assets/modules/calling-result-select.js';

function server({options=['부재'],writable=true}={}) {
  let state={revision:'r1',options:[...options],writable},writes=[];
  return {
    api:{get:async path=>{assert.equal(path,'/api/programs/callingSheetNotion/notion/result-options');return structuredClone(state);},put:async(path,body)=>{
      writes.push({path,body:structuredClone(body)});
      assert.equal(body.revision,state.revision);
      state={...state,revision:'r'+(Number(state.revision.slice(1))+1),options:[...body.options]};
      return structuredClone(state);
    }}, writes, set:next=>{state=next;}, get:()=>state,
  };
}

test('existing row labels stay selectable without publishing them when a new shared option is added',async()=>{
  const fake=server();
  const store=await createResultOptions({api:fake.api,initial:['기존 원문 결과','부재']});
  assert.deepEqual(store.list(),['부재','기존 원문 결과']);
  assert.equal(await store.add('  새 옵션  '),'새 옵션');
  assert.equal(fake.writes[0].path,'/api/programs/callingSheetNotion/notion/result-options');
  assert.deepEqual(fake.writes[0].body.options,['부재','새 옵션']);
  assert.deepEqual(store.list(),['부재','새 옵션','기존 원문 결과']);
});

test('queued duplicate and concurrent additions do not lose options or reuse stale revisions',async()=>{
  const fake=server(),store=await createResultOptions({api:fake.api});
  await Promise.all([store.add('재통화'),store.add('재통화'),store.add('만픽')]);
  assert.equal(fake.writes.length,2);
  assert.deepEqual(fake.writes.map(write=>write.body.revision),['r1','r2']);
  assert.deepEqual(fake.get().options,['부재','재통화','만픽']);
});

test('a shared revision conflict refreshes and merges another user addition before one retry',async()=>{
  const fake=server();let count=0;
  const api={get:fake.api.get,put:async(path,body)=>{
    if(++count===1){fake.set({revision:'r2',options:['부재','다른 사용자 옵션'],writable:true});throw Object.assign(Error('다른 사용자가 변경했습니다.'),{status:409});}
    return fake.api.put(path,body);
  }};
  const store=await createResultOptions({api,initial:['기존 원문']});
  await store.add('내 새 옵션');
  assert.equal(count,2);
  assert.deepEqual(fake.writes[0].body,{revision:'r2',options:['부재','다른 사용자 옵션','내 새 옵션']});
});

test('a failed add leaves displayed options unchanged and a later retry still works',async()=>{
  const fake=server();let fail=true;
  const api={get:fake.api.get,put:async(...args)=>{if(fail)throw Error('가상 저장 실패');return fake.api.put(...args);}};
  const store=await createResultOptions({api});
  await assert.rejects(store.add('추가할 옵션'),/가상 저장 실패/);
  assert.deepEqual(store.list(),['부재']);
  fail=false;await store.add('추가할 옵션');
  assert.deepEqual(store.list(),['부재','추가할 옵션']);
});

test('read-only users can read options but cannot add or silently change shared settings',async()=>{
  const fake=server({writable:false}),store=await createResultOptions({api:fake.api});
  assert.equal(store.writable,false);
  await assert.rejects(store.add('새 옵션'),/권한/);
  assert.equal(fake.writes.length,0);
});

test('invalid option lengths and full shared lists fail before writes',async()=>{
  const fake=server({options:Array.from({length:100},(_,i)=>'옵션'+i)}),store=await createResultOptions({api:fake.api});
  await assert.rejects(store.add('   '),/1~100/);
  await assert.rejects(store.add('가'.repeat(101)),/1~100/);
  await assert.rejects(store.add('101번째'),/100개/);
  assert.equal(fake.writes.length,0);
});

test('a malformed or failed options load does not pretend that browser defaults were saved',async()=>{
  await assert.rejects(createResultOptions({api:{get:async()=>({options:['부재']})},initial:['부재']}),/불러오지/);
  await assert.rejects(createResultOptions({api:{get:async()=>{throw Error('가상 조회 오류');}}}),/조회 오류/);
});

class NodeDouble {}
class TextDouble extends NodeDouble {constructor(value){super();this.textContent=String(value);}}
class ElementDouble extends NodeDouble {
  constructor(tag){super();this.tagName=tag;this.children=[];this.attrs=new Map();this.handlers=new Map();this.value='';this.disabled=false;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text||this.children.map(n=>n.textContent).join('');}
  append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){this.text='';this.children=[];this.append(...nodes);}
  setAttribute(key,value){this.attrs.set(key,String(value));}
  getAttribute(key){return this.attrs.get(key)??null;}
  addEventListener(type,handler){if(!this.handlers.has(type))this.handlers.set(type,[]);this.handlers.get(type).push(handler);}
  dispatchEvent(event){for(const handler of this.handlers.get(event.type)||[])handler(event);return true;}
  focus(){this.focused=true;}
}
const originals={Node:globalThis.Node,document:globalThis.document};
after(()=>{for(const[key,value]of Object.entries(originals)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});

test('picker preserves an unknown stored label and exposes native required validation without free typing',()=>{
  globalThis.Node=NodeDouble;globalThis.document={createElement:tag=>new ElementDouble(tag),
    createElementNS:(_,tag)=>new ElementDouble(tag),createTextNode:text=>new TextDouble(text)};
  const root=new ElementDouble('main');
  const picker=createResultSelect({root,store:{list:()=>['부재'],writable:false},value:'과거 특수 결과',label:'가상 결과',required:true});
  assert.equal(picker.control.tagName,'select');
  assert.equal(picker.control.getAttribute('required'),'');
  assert.equal(picker.control.value,'과거 특수 결과');
  assert.ok(picker.control.children.some(node=>node.value==='과거 특수 결과'));
  assert.deepEqual(picker.control.children.map(node=>node.value),['','과거 특수 결과']);
  assert.match(picker.button.textContent,/과거 특수 결과/);
  picker.value='부재';assert.equal(picker.control.value,'부재');
  picker.setDisabled(true);assert.equal(picker.button.disabled,true);assert.equal(picker.control.disabled,true);
  picker.focus();assert.equal(picker.button.focused,true);
});

test('an empty grid result has no visible placeholder or icon and a selected result shows only its tag',()=>{
  globalThis.Node=NodeDouble;globalThis.document={createElement:tag=>new ElementDouble(tag),
    createElementNS:(_,tag)=>new ElementDouble(tag),createTextNode:text=>new TextDouble(text)};
  const picker=createResultSelect({root:new ElementDouble('main'),store:{list:()=>['부재','만픽'],writable:true},
    label:'가상 대상자 콜링 결과',gridCell:true});
  assert.match(picker.button.className,/calling-result-grid-select/);
  assert.match(picker.element.className,/calling-result-grid-control/);
  assert.equal(picker.button.textContent,'');
  assert.equal(picker.button.children.length,0);
  assert.equal(picker.button.getAttribute('role'),'combobox');
  assert.match(picker.button.getAttribute('aria-label'),/가상 대상자 콜링 결과/);
  assert.equal(typeof picker.open,'function');
  picker.value='부재';
  assert.equal(picker.button.children.length,1);
  assert.equal(picker.button.children[0].tagName,'span');
  assert.equal(picker.button.textContent,'부재');
  assert.equal(picker.control.value,'부재');
  picker.value='';
  assert.equal(picker.button.children.length,0);
  assert.deepEqual(picker.control.children.map(node=>node.value),['']);
});

test('empty form and mobile result fields show just the dropdown icon',()=>{
  globalThis.Node=NodeDouble;globalThis.document={createElement:tag=>new ElementDouble(tag),
    createElementNS:(_,tag)=>new ElementDouble(tag),createTextNode:text=>new TextDouble(text)};
  const picker=createResultSelect({root:new ElementDouble('main'),store:{list:()=>['부재'],writable:true},label:'콜링 결과'});
  assert.equal(picker.button.textContent,'');
  assert.equal(picker.button.children.length,1);
  assert.equal(picker.button.children[0].tagName,'svg');
  assert.doesNotMatch(picker.button.className,/calling-result-grid-select/);
});

test('a fixed property picker uses the imported option color and keeps legacy text without free typing',()=>{
  globalThis.Node=NodeDouble;globalThis.document={createElement:tag=>new ElementDouble(tag),
    createElementNS:(_,tag)=>new ElementDouble(tag),createTextNode:text=>new TextDouble(text)};
  const picker=createResultSelect({root:new ElementDouble('main'),
    store:{list:()=>['아이덴티티','아우라'],writable:false},value:'아이덴티티',label:'컨설팅 주제',
    colorOf:value=>value==='아이덴티티'?'blue':'gray'});
  assert.equal(picker.control.tagName,'select');
  assert.equal(picker.control.value,'아이덴티티');
  assert.equal(picker.button.children[0].className,'calling-notion-tag blue');
  picker.value='기존 주제 원문';
  assert.equal(picker.control.value,'기존 주제 원문');
  assert.equal(picker.button.children[0].className,'calling-notion-tag gray');
});
