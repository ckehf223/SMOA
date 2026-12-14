import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { activityButtons } from '../frontend/assets/modules/daily-activity-buttons.js';

class FakeNode {}
class TextNode extends FakeNode { constructor(value) { super();this.textContent=String(value); } }
class Element extends FakeNode {
  constructor(tag) { super();this.tagName=tag;this.children=[];this.attrs=new Map();this.handlers=new Map();this.disabled=false; }
  set textContent(value) { this.text=String(value);this.children=[]; }
  get textContent() { return this.text || this.children.map(child=>child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  setAttribute(key,value) { this.attrs.set(key,String(value)); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  addEventListener(key,handler) { this.handlers.set(key,handler); }
  click() { this.handlers.get('click')?.({currentTarget:this}); }
}
const original=Object.fromEntries(['Node','document'].map(key=>[key,globalThis[key]]));
after(()=>{for(const [key,value] of Object.entries(original))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
globalThis.Node=FakeNode;
globalThis.document={createElement:tag=>new Element(tag),createTextNode:value=>new TextNode(value)};
const options=[['1','적극적 활동자'],['2','전도비 후원자'],['3','소극적 활동자'],['4','비활동자']];
const button=(control,code)=>control.element.children.find(row=>row.getAttribute('data-activity-status')===code);
const selected=control=>control.element.children.filter(row=>row.getAttribute('aria-pressed')==='true');

test('one tap selects one of four activities and does not offer an unrecorded choice',()=>{
  const changes=[],control=activityButtons({name:'가상 구성원',options,value:'4',onchange:value=>changes.push(value)});
  assert.equal(control.element.children.length,4);assert.equal(button(control,''),undefined);
  assert.deepEqual(selected(control),[button(control,'4')]);
  assert.equal(button(control,'1').getAttribute('type'),'button');
  assert.equal(button(control,'1').getAttribute('aria-label'),'가상 구성원 · 1 · 적극적 활동자');
  button(control,'1').click();assert.deepEqual(changes,['1']);assert.deepEqual(selected(control),[button(control,'1')]);
  button(control,'1').click();assert.deepEqual(changes,['1']);
  button(control,'4').click();assert.deepEqual(changes,['1','4']);assert.deepEqual(selected(control),[button(control,'4')]);
});

test('batch updates synchronize the selection without double applying and pending saves block every choice',()=>{
  const changes=[],control=activityButtons({name:'가상 구성원',options,value:'4',onchange:value=>changes.push(value)});
  control.setValue('2');assert.deepEqual(selected(control),[button(control,'2')]);assert.deepEqual(changes,[]);
  control.setDisabled(true);assert.ok(control.element.children.every(row=>row.disabled));
  button(control,'3').click();assert.deepEqual(changes,[]);assert.deepEqual(selected(control),[button(control,'2')]);
  control.setDisabled(false);button(control,'3').click();assert.deepEqual(changes,['3']);
});

test('different members stay independent and custom names remain visible rather than being renamed by their code',()=>{
  const first=activityButtons({name:'가상 첫째',options,value:'1',onchange(){}});
  const second=activityButtons({name:'가상 둘째',options:[['1','맞춤 활동']],value:'',onchange(){}});
  button(second,'1').click();assert.deepEqual(selected(first),[button(first,'1')]);
  assert.match(button(second,'1').textContent,/맞춤 활동/);assert.match(button(second,'1').getAttribute('aria-label'),/가상 둘째.*맞춤 활동/);
});
