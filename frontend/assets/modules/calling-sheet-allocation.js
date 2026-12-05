import { clear, errorMessage, field, h, select, table } from '../js/ui.js';
const button=(label,onclick,cls='btn')=>h('button',{type:'button',class:cls,text:label,onclick});
export function allocationPlan(rows,callers,code,skipAssigned=true) {
  const eligible=[],skipped=[];
  for(const row of rows){
    const assigned=row.rounds?.find(r=>r.code===code);
    if(row.deleted || row.roundResults?.[code] || skipAssigned&&(assigned?.callerEmployeeId||assigned?.callerUserId||assigned?.callerName))skipped.push(row);
    else eligible.push(row);
  }
  return {skipped,items:callers.length?eligible.map((row,index)=>({row,caller:callers[index%callers.length]})):[]};
}
export function createSheetAllocation({ctx,opts,lookup,hasDraft,onToggle,reload}) {
  let active=false,selected=new Map(),callers=new Map(),currentRows=[],revision=0,reviewed,busy=false;
  const round=select(opts.defaultRounds.map(r=>[r.code,r.label]),opts.defaultRounds[0]?.code,{'aria-label':'배분 차수'});
  const skip=h('input',{type:'checkbox',checked:true});
  const status=h('div',{role:'status',tabindex:-1}),preview=h('div',{class:'calling-allocation-preview'}),chips=h('div',{class:'calling-allocation-callers'});
  const count=h('span'),all=h('input',{type:'checkbox','aria-label':'현재 페이지 전체 선택'});
  const picker=lookup('members','',()=>{}, {empty:'콜링자 선택'});
  function changed(){revision++;reviewed=null;clear(preview);count.textContent=`선택 ${selected.size}건 · 콜링자 ${callers.size}명`;}
  function drawCallers(){clear(chips).append(...[...callers.values()].map(c=>button(c.name+' ×',()=>{callers.delete(String(c.id));drawCallers();changed()},'btn small')));}
  all.addEventListener('change',()=>{selected=new Map(all.checked?currentRows.map(r=>[String(r.id),r]):[]);changed();onToggle();});
  round.addEventListener('change',changed);skip.addEventListener('change',changed);
  const toggle=button('콜링 배분',()=>{if(hasDraft()){ctx.toast('표의 변경 내용을 먼저 저장해 주세요.','warn');return;}active=!active;changed();toggle.setAttribute('aria-pressed',String(active));onToggle();},'btn small');
  toggle.setAttribute('aria-pressed','false');
  function showPreview(){
    if(busy)return;
    if(hasDraft()){status.textContent='표의 변경 내용을 먼저 저장해 주세요.';return;}
    if(!selected.size||!callers.size){status.textContent='배분할 대상자와 콜링자를 선택해 주세요.';return;}
    const plan=allocationPlan([...selected.values()],[...callers.values()],round.value,skip.checked);
    if(!plan.items.length){status.textContent='배분 가능한 대상자가 없습니다. 차수와 기존 배분 여부를 확인해 주세요.';return;}
    reviewed={...plan,revision,code:round.value};
    status.textContent=`배분 ${plan.items.length}건 · 기존 담당/결과 제외 ${plan.skipped.length}건`;
    const totals=[...callers.values()].map(c=>({name:c.name,count:plan.items.filter(p=>String(p.caller.id)===String(c.id)).length}));
    const save=button('배분 확정',async()=>{
      if(!reviewed||reviewed.revision!==revision||save.disabled||busy)return;
      if(hasDraft()){status.textContent='표의 변경 내용을 먼저 저장해 주세요.';return;}
      busy=true;save.disabled=true;toggle.disabled=true;
      const enabled=[...panel.querySelectorAll("input,select,button")].filter(c=>!c.disabled);enabled.forEach(c=>{c.disabled=true});
      try{
        const items=reviewed.items.map(({row,caller})=>({id:row.id,rowVersion:row.rowVersion,rounds:[{code:reviewed.code,callerEmployeeId:String(caller.id)}]}));
        await ctx.api.post('/api/programs/callingSheet/assignments/batch',{items});
        ctx.toast(`${items.length}건을 배분했습니다.`,'success');selected.clear();changed();await reload();
      }catch(e){reviewed=null;clear(preview);status.textContent=errorMessage(e)+' 조회 후 다시 미리보기해 주세요.';status.focus();}
      finally{busy=false;save.disabled=false;toggle.disabled=false;enabled.forEach(c=>{c.disabled=false})}
    },'btn primary');
    clear(preview).append(table([{key:'name',label:'콜링자'},{key:'count',label:'배분 건수'}],totals),
      table([{key:'target',label:'대상자'},{key:'current',label:'기존 담당'},{key:'next',label:'새 담당'}],plan.items.map(({row,caller})=>({target:row.targetName,current:row.rounds?.find(r=>r.code===round.value)?.callerName||'미배정',next:caller.name}))),save);
  }
  const panel=h('section',{class:'calling-allocation panel','aria-label':'콜링 배분 관리'},
    h('h3',{text:'콜링 배분 관리'}),h('p',{class:'muted',text:'현재 페이지에서 최대 100건을 선택해 배분합니다. 결과가 있는 차수는 유지하며, 선택한 콜링자에게 순서대로 균등 배분합니다.'}),
    h('div',{class:'calling-allocation-controls'},field('배분 차수',round),h('label',{},skip,' 기존 담당이 있는 건 제외'),h('label',{},all,' 현재 페이지 전체 선택'),count),
    h('div',{class:'calling-allocation-picker'},field('콜링자 검색',picker.search),field('검색 결과',picker.results),button('콜링자 추가',()=>{const person=picker.match();if(!person){status.textContent='검색 결과에서 콜링자를 선택해 주세요.';return;}callers.set(String(person.id),person);drawCallers();changed();})),chips,
    button('배분 미리보기',showPreview),status,preview);
  return {toggle,get active(){return active},panel(rows){currentRows=rows;const ids=new Set(rows.map(r=>String(r.id)));selected=new Map([...selected].filter(([id])=>ids.has(id)).map(([id])=>[id,rows.find(r=>String(r.id)===id)]));all.checked=!!rows.length&&selected.size===rows.length;all.indeterminate=selected.size>0&&selected.size<rows.length;changed();return panel;},
    nameCell(row,name){if(!active)return name;const check=h('input',{type:'checkbox',checked:selected.has(String(row.id)),'aria-label':row.targetName+' 배분 선택'});check.addEventListener('change',()=>{if(check.checked)selected.set(String(row.id),row);else selected.delete(String(row.id));all.checked=selected.size===currentRows.length;all.indeterminate=selected.size>0&&!all.checked;changed();});return h('div',{class:'calling-allocation-name'},check,name);}};
}
