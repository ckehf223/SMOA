import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { activityButtons } from '../frontend/assets/modules/daily-activity-buttons.js';
import { mount } from '../frontend/assets/modules/daily-evangelism.js';

class FakeNode {}
class TextNode extends FakeNode { constructor(value) { super();this.textContent=String(value); } }
class Element extends FakeNode {
  constructor(tag) { super();this.tagName=tag;this.children=[];this.attrs=new Map();this.handlers=new Map();this.disabled=false;this.classList=new Set();this.dataset={};
    this.classList.contains=key=>this.classList.has(key)||(this.className||'').split(' ').includes(key);
  }
  set textContent(value) { this.text=String(value);this.children=[]; }
  get textContent() { return this.text || this.children.map(child=>child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children=children; }
  querySelector() { return null; }
  *descendants() {
    for (const child of this.children) if (child instanceof Element) {
      yield child;
      yield* child.descendants();
    }
  }
  setAttribute(key,value) { this.attrs.set(key,String(value)); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  addEventListener(key,handler) { this.handlers.set(key,handler); }
  click() { this.handlers.get('click')?.({currentTarget:this}); }
}
const original=Object.fromEntries(['Node','document','window'].map(key=>[key,globalThis[key]]));
after(()=>{for(const [key,value] of Object.entries(original))if(value===undefined)delete globalThis[key];else globalThis[key]=value;});
globalThis.Node=FakeNode;
globalThis.document={createElement:tag=>new Element(tag),createTextNode:value=>new TextNode(value),
  getElementById:()=>null,head:new Element('head'),createElementNS:(_,tag)=>new Element(tag)};
const options=[['1','적극적 활동자'],['2','전도비 후원자'],['3','소극적 활동자'],['4','비활동자']];
const button=(control,code)=>control.element.children.find(row=>row.getAttribute('data-activity-status')===code);
const selected=control=>control.element.children.filter(row=>row.getAttribute('aria-pressed')==='true');

test('신카접수·센터등록은 일보 인원과 신규·유지·탈락에서 제외하고 이름으로 후속 상신할 수 있다',async()=>{
  const container=new Element('main');
  const date='2026-12-21',scope={regionCode:'R',districtCode:'1'};
  const districts=[{...scope,name:'가상 구역'}];
  const stages=[{code:'CB',name:'찾B'},{code:'SC',name:'신카접수'},{code:'SD',name:'센터등록'}];
  const targets=stages.flatMap(stage=>['NEW','KEEP','DROP'].map(kind=>({
    personId:stage.code+kind,name:'가상'+stage.code+kind,stageCode:stage.code,stageName:stage.name,
    status:kind==='DROP'?'DROPPED':'ACTIVE',reportGroup:kind
  })));
  targets.push({personId:'other',name:'가상기타',stageCode:'OTHER',stageName:'센터 등록',reportGroup:'KEEP'});
  const api={get:async url=>url.includes('/confirmations?')?{regions:[{regionCode:'R',districts,name:'지역'}]}
    :{date,districts,members:[],targets,stages}};
  await mount({container,api,permissions:{write:true},me:{admin:true},
    initialQuery:new URLSearchParams({...scope,date,tab:'targets'})});
  const find=predicate=>[...container.descendants()].find(predicate);
  const groups=()=>[...container.descendants()].filter(el=>el.className==='daily-stage-results');
  assert.equal(groups().length,1,container.textContent);
  assert.match(groups()[0].textContent,/찾B전체 3명신규 1명유지 1명탈락 1명/);
  assert.doesNotMatch(container.textContent,/신카접수|센터등록|가상SC|가상SD|가상기타/);
  const search=find(el=>el.getAttribute('name')==='q');
  function filter(value){search.value=value;search.handlers.get('input')();}
  filter('가상SC');
  assert.equal(groups().length,0);
  assert.doesNotMatch(container.textContent,/가상SC/);
  filter('가상SCKEEP');
  assert.equal(groups().length,0);
  assert.match(container.textContent,/가상SCKEEP · 신카접수 단계 변경/);
  filter('가상SDDROP');
  assert.doesNotMatch(container.textContent,/가상SDDROP/);
  filter('');
  assert.equal(groups().length,1);
  assert.deepEqual(stages.map(stage=>stage.code),['CB','SC','SD']);
});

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

test('전도 일보 구역 버튼은 기본값과 수정한 활동을 확인창이나 저장 없이 버리고 새 구역을 조회한다',async()=>{
  const container=new Element('main'), prompts=[], writes=[];
  globalThis.window={confirm:message=>{prompts.push(message);return false;}};
  const districts=['1','2'].map(code=>({regionCode:'R',districtCode:code,name:code+'구역'}));
  const date='2026-12-15';
  let failNextLoad=false;
  const api={
    get:async url=>{
      if(failNextLoad){failNextLoad=false;throw new Error('조회 실패');}
      if(url.includes('/confirmations?'))return {regions:[{regionCode:'R',districts,name:'지역'}]};
      const code=new URL(url,'https://example.test').searchParams.get('districtCode');
      return {date,districts,members:[{employeeId:'M',name:'가상 구성원',status:code==='1'?null:2}]};
    },
    put:async (url,body)=>{writes.push(body);return {date,districts,members:body.activities};},
    post:async (url,body)=>{writes.push(body);},
  };
  await mount({container,api,permissions:{write:true},me:{admin:true},
    initialQuery:new URLSearchParams({date,regionCode:'R',districtCode:'1'})});
  const find=predicate=>[...container.descendants()].find(predicate);
  const choice=code=>find(node=>node.getAttribute('data-activity-status')===code);
  const check=code=>assert.equal(choice(code).getAttribute('aria-pressed'),'true');
  async function switchTo(code,expected=code) {
    find(node=>node.tagName==='button'&&node.textContent===code+'구역 · 미확정').click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(prompts,[]);
    assert.deepEqual(writes,[]);
    assert.equal(find(node=>node.className==='daily-save-scope').textContent,date+' · '+expected+'구역');
  }
  check('4');
  await switchTo('2');
  check('2');
  choice('1').click();
  check('1');
  failNextLoad=true;
  await switchTo('1','2');
  check('1');
  await switchTo('1');
  check('4');
  await switchTo('2');
  check('2');

  // 같은 구역에서 일자만 변경하면 기존 취소 기능은 유지한다.
  choice('3').click();
  const dateInput=find(node=>node.getAttribute('name')==='date');
  dateInput.value='2026-12-14';
  find(node=>node.getAttribute('aria-label')==='일보 조회 조건').handlers.get('submit')({preventDefault(){}});
  assert.equal(prompts.length,1);
  assert.equal(dateInput.value,date);
  check('3');
  assert.deepEqual(writes,[]);
  await find(node=>node.className==='daily-activity-form').handlers.get('submit')({preventDefault(){}});
  assert.deepEqual(writes,[{date,regionCode:'R',districtCode:'2',activities:[{employeeId:'M',status:3}]}]);
});
