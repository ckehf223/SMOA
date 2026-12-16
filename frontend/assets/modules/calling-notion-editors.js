import { clear, field, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';
import { createResultSelect } from './calling-result-select.js';
import { showCallingPopover } from './calling-popover.js';

export const notionEditableFields = [
  ['callStatus','콜링 상태',60],['targetName','대상자',100],['phone','연락처',40],
  ['introducerName','인도자',100],['district','구역'],['sexCode','성별',20],['ageText','나이',60],
  ['residence','거주지',200],['preferredPlace','선호 장소',200],['consultTopic','컨설팅 주제',200],
  ['assignedUserName','콜링 담당'],['callResult','콜링 결과',100],['manpikConfirmedAt','만픽 확정 날짜'],
  ['manpikInfo','만픽 정보',1000],['notes','특이사항',2000],
];
const fields=new Map(notionEditableFields.map(([key,label,max])=>[key,{label,max}]));
const own=(value,key)=>Object.hasOwn(value||{},key);
const text=value=>value==null?'':String(value);
const status=value=>['0차','신규','0'].includes(value)?'NEW':value||'NEW';
const pair=row=>row.districtCode?[row.regionCode,row.districtCode].join('\u001f'):'';
const action=(label,onclick)=>h('button',{type:'button',class:'btn small',text:label,onclick});

/** Patch only the selected sheet property. Relationships and source notes are never rewritten. */
export function notionCellPatch(row,key,value) {
  if(!fields.has(key))throw Error('수정할 수 없는 속성입니다.');
  if(key==='notes')return {notesAppend:text(value)};
  if(key==='district'){
    const [regionCode,districtCode]=text(value).split('\u001f');
    return {regionCode:regionCode||null,districtCode:districtCode||null};
  }
  if(key==='assignedUserName')return {assignedUserId:value||null};
  if(key==='callStatus')return {callStatus:value===null?null:status(value)};
  if(key==='manpikConfirmedAt')return {manpikConfirmedAt:value?value.slice(0,10)+'T00:00:00':null};
  return {[key]:key==='phone'&&!value?null:text(value)};
}

export function createNotionEditors({root,opts,districts,resultOptions,getDraft,draftFor,changed,isSaving=()=>false,
    showDetails,showPopup=showCallingPopover}) {
  const rendered=new Set();let pruneQueued=false;
  const canEdit=(row,key)=>opts.canWrite&&!row.deleted&&(key!=='phone'||opts.contactKeyAvailable!==false);
  const value=(row,key)=>{
    const draft=getDraft(row)?.fields||{};
    if(key==='notes')return text(draft.notesAppend);
    if(key==='district')return pair({...row,...draft});
    if(key==='assignedUserName')return own(draft,'assignedUserId')
      ? (opts.accounts||[]).find(account=>account.id===draft.assignedUserId)?.name||'' : text(row.assignedUserName);
    return own(draft,key)?draft[key]:row[key];
  };
  const display=(row,key)=>key==='callStatus'?(value(row,key)===null?'자동 계산':status(value(row,key))==='NEW'?'0차':text(value(row,key)))
    :key==='district'?districts.find(([id])=>id===value(row,key))?.[1]||text(value(row,key)).replace('\u001f',' · ')
    :key==='manpikConfirmedAt'?text(value(row,key)).slice(0,10)
    :key==='phone'&&!own(getDraft(row)?.fields,'phone')&&!row.phone&&row.phoneLast4?'끝 '+row.phoneLast4+' · 원문 확인 불가':text(value(row,key));
  function watch(row,node,paint){
    paint();rendered.add({id:row.id,node,paint});
    if(!pruneQueued){pruneQueued=true;queueMicrotask(()=>{pruneQueued=false;for(const entry of rendered)if(!entry.node.isConnected)rendered.delete(entry);});}
    return node;
  }
  function refresh(row){for(const entry of rendered){if(!entry.node.isConnected)rendered.delete(entry);else if(entry.id===row.id)entry.paint();}}
  function commit(row,key,next){
    if(!fields.has(key)||isSaving()||!canEdit(row,key))return false;
    const draft=draftFor(row);if(!draft)return false;
    const patch=notionCellPatch(row,key,next);
    if(key==='district'){
      if(text(next)===pair(row)){delete draft.fields.regionCode;delete draft.fields.districtCode;}
      else Object.assign(draft.fields,patch);
      changed(row,draft);refresh(row);return true;
    }
    for(const [name,item]of Object.entries(patch)){
      const original=key==='notes'?'':key==='district'?(row[name]||null)
        :key==='manpikConfirmedAt'?text(row[name]).slice(0,10):row[name]??'';
      const compared=key==='manpikConfirmedAt'?text(item).slice(0,10):item;
      // Null status/owner explicitly restores automatic status / clears the current owner.
      const explicit=(key==='callStatus'&&next===null)||(key==='assignedUserName'&&!next&&row.assignedUserName)
        ||(key==='phone'&&next===null&&row.phoneLast4);
      if(!explicit&&(compared===original||(compared==null&&original==='')))delete draft.fields[name];
      else draft.fields[name]=item;
    }
    changed(row,draft);refresh(row);return true;
  }
  function makeControl(row,key,onChange){
    const {label,max}=fields.get(key),current=value(row,key);
    let control;
    if(key==='callStatus'){
      const choices=[['__auto__','자동 계산'],['NEW','0차'],...['1차','2차','3차','4차','5차','당일콜링'].map(item=>[item,item])];
      for(const item of [...(opts.statuses||[]),current])if(item&& !choices.some(([id])=>id===status(item)))choices.push([status(item),text(item)]);
      control=select(choices,current===null?'__auto__':status(current));
    }else if(key==='district'){
      const choices=[['',opts.unassignedAllowed?'미지정':'구역 선택'],...districts];
      if(current&&!choices.some(([id])=>id===current))choices.push([current,display(row,key)]);
      control=select(choices,current);control.required=!opts.unassignedAllowed;
    }else if(key==='assignedUserName'){
      const draft=getDraft(row)?.fields||{},id=own(draft,'assignedUserId')?draft.assignedUserId:row.assignedUserId;
      const choices=[['','미배정'],...(opts.accounts||[]).map(account=>[account.id,account.name])];
      let selected=id||'';
      if(id&&!choices.some(([value])=>value===id))choices.push([id,row.assignedUserName||'기존 담당']);
      if(!id&&display(row,key)){selected='__existing__';choices.push([selected,display(row,key)+' (기존 담당)']);}
      control=select(choices,selected);
      for(const option of control.options||[])if(option.value==='__existing__'||id&&option.value===id&&!(opts.accounts||[]).some(account=>account.id===id))option.disabled=true;
    }else control=h(key==='manpikInfo'?'textarea':'input',{type:key==='phone'?'tel':key==='manpikConfirmedAt'?'date':'text',
      class:key==='manpikInfo'?'notion-cell-textarea':'',rows:key==='manpikInfo'?2:null,maxlength:max,
      value:key==='manpikConfirmedAt'?text(current).slice(0,10):text(current),autocomplete:'off',
      required:key==='targetName',wrap:key==='manpikInfo'?'soft':null});
    control.setAttribute('aria-label',row.targetName+' '+label);
    control.setAttribute('data-notion-field',key);
    const event=control.tagName.toLowerCase()==='select'?'change':'input';
    control.addEventListener(event,()=>{
      const next=key==='callStatus'&&control.value==='__auto__'?null:control.value;
      if(control.value!=='__existing__')onChange(next);
    });
    return control;
  }
  function notes(row){
    const originals=[row.applicationRemarks,row.notes].filter((item,index,all)=>item&&all.indexOf(item)===index);
    const original=h('div',{class:'notion-original-notes'},originals.map(item=>h('div',{text:item,title:item})));
    const wrapper=h('div',{class:'notion-notes-append'},original);
    if(canEdit(row,'notes')){
      const append=h('textarea',{class:'notion-cell-textarea notion-note-add',rows:1,maxlength:2000,wrap:'soft',
        placeholder:'메모 추가',value:value(row,'notes'),'aria-label':row.targetName+' 메모 추가','data-notion-field':'notesAppend'});
      append.addEventListener('input',()=>{commit(row,'notes',append.value);grow(append);});
      wrapper.append(watch(row,append,()=>{if(append!==document.activeElement)append.value=value(row,'notes');grow(append);}));
      requestAnimationFrame(()=>grow(append));
    }
    return wrapper;
  }
  function grow(control){if(control.isConnected){control.style.height='auto';control.style.height=control.scrollHeight+'px';}}
  function open(row,key,trigger){
    let next=value(row,key);
    if(key==='assignedUserName'){const draft=getDraft(row)?.fields||{};next=own(draft,'assignedUserId')?draft.assignedUserId:row.assignedUserId;
      if(!next&&display(row,key))next='__existing__';}
    const control=makeControl(row,key,value=>{next=value;});
    const dialog=h('dialog',{class:'notion-popup notion-cell-popup','aria-label':fields.get(key).label+' 수정'});
    const close=()=>dialog.close();
    const form=h('form',{class:'notion-cell-form',onsubmit:event=>{
      event.preventDefault();if(!form.reportValidity())return;
      if(next==='__existing__'){close();return;}
      if(commit(row,key,next))close();
    }},field(fields.get(key).label,control,key==='phone'?'수정할 연락처 한 개를 입력하세요.':undefined),h('div',{class:'notion-cell-footer'},
      showDetails?action('모든 속성',()=>{close();showDetails(row,trigger);}):null,
      key==='phone'?action('연락처 지우기',()=>{if(commit(row,key,null))close();}):null,
      action('취소',close),h('button',{type:'submit',class:'btn small primary',text:'적용'})));
    dialog.append(form);dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
    dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();}});
    root.append(dialog);showPopup(dialog,trigger);control.focus({preventScroll:true});
  }
  function render(row,key,{gridCell=false}={}){
    if(key==='foundDate')return h('time',{datetime:row.foundDate||'',text:row.foundDate||'',title:row.foundDate||''});
    if(!fields.has(key))throw Error('표시할 수 없는 속성입니다.');
    if(key==='notes')return notes(row);
    if(!canEdit(row,key))return h('span',{class:'notion-cell-readonly'+(['callStatus','callResult','sexCode','preferredPlace','consultTopic'].includes(key)&&display(row,key)
      ?' calling-notion-tag '+notionColor(display(row,key)):''),text:display(row,key),
      title:key==='phone'&&opts.contactKeyAvailable===false?'연락처 암호화 설정을 확인한 뒤 수정할 수 있습니다.':display(row,key)});
    if(key==='callResult'){
      const picker=createResultSelect({root,store:resultOptions,value:text(value(row,key)),gridCell,
        label:row.targetName+' 콜링 결과',onChange:next=>commit(row,key,next)});
      return watch(row,picker.element,()=>{const current=text(value(row,key));if(picker.value!==current)picker.value=current;});
    }
    if(!gridCell||key==='manpikInfo'){
      const control=makeControl(row,key,next=>{commit(row,key,next);if(key==='manpikInfo'){control.title=control.value;grow(control);}});
      if(key==='manpikInfo'){control.title=control.value;requestAnimationFrame(()=>grow(control));}
      return watch(row,control,()=>{
        if(control===document.activeElement)return;
        let current=value(row,key);
        if(key==='assignedUserName'){
          const draft=getDraft(row)?.fields||{},id=own(draft,'assignedUserId')?draft.assignedUserId:row.assignedUserId;
          current=id||display(row,key)&&'__existing__'||'';
        }else if(key==='callStatus')current=current===null?'__auto__':status(current);
        else if(key==='manpikConfirmedAt')current=text(current).slice(0,10);
        control.value=text(current);
        if(key==='manpikInfo'){control.title=control.value;grow(control);}
      });
    }
    const trigger=h('button',{type:'button',class:'notion-cell-edit','data-notion-edit':key,
      'aria-label':row.targetName+' '+fields.get(key).label+' 수정',onclick:()=>open(row,key,trigger)});
    return watch(row,trigger,()=>{
      const current=display(row,key);clear(trigger);
      if(key==='targetName')trigger.append(icon('file'));
      trigger.append(h('span',{class:['callStatus','sexCode','preferredPlace','consultTopic'].includes(key)&&current
        ?'calling-notion-tag '+notionColor(current):'notion-cell-value',text:current||'비어 있음'}));
      trigger.title=current;trigger.setAttribute('aria-label',text(value(row,'targetName'))+' '+fields.get(key).label+' 수정');
    });
  }
  return {render,commit,refresh,value,display,displayRow:row=>({...row,...getDraft(row)?.fields,assignedUserName:value(row,'assignedUserName')})};
}
