import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createResultOptions, createResultSelect } from '../frontend/assets/modules/calling-result-select.js';

test('최초 설정의 공통코드만 사용하며 이전 값과 수기 입력은 선택지에 추가되지 않는다', async()=>{
  const store=await createResultOptions({codes:['부재','거절','만픽','부재','  ']});
  const options=store.list();options.push('예전 값');
  assert.deepEqual(store.list(),['부재','거절','만픽']);
  assert.equal(store.codesOnly,true);assert.equal(store.writable,false);assert.equal(store.add,undefined);
});

test('이전 서버 응답은 한 번만 읽고 쓰기 권한이 있어도 입력 폼에서 추가할 수 없다',async()=>{
  let reads=0;
  const store=await createResultOptions({api:{get:async()=>{reads++;return {options:['차단','기타'],writable:true};}}});
  assert.equal(reads,1);assert.deepEqual(store.list(),['차단','기타']);assert.equal(store.writable,false);
});

test('공통코드 조회 실패 시 과거 결과 또는 직접 입력으로 우회하지 않는다',async()=>{
  await assert.rejects(createResultOptions({codes:[]}),/공통코드/);
  await assert.rejects(createResultOptions({api:{get:async()=>{throw Error('연결 오류');}}}),/연결 오류/);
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
