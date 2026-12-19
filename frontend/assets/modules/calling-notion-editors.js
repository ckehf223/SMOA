import { clear, field, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';
import { createResultSelect } from './calling-result-select.js';
import { showCallingPopover } from './calling-popover.js';
import { flattenNoteInput, inlineSheetNotes, notionCallingStatus } from './calling-sheet-state.js';

export const notionEditableFields = [
  ['targetName','대상자',100],['phone','연락처',40],
  ['introducerName','인도자',100],['district','구역'],['sexCode','성별',20],['ageText','나이',60],
  ['residence','거주지',200],['preferredPlace','선호 장소',200],['consultTopic','컨설팅 주제',200],
  ['assignedUserName','콜링 담당'],['callResult','콜링 결과',100],['manpikConfirmedAt','만픽 확정 날짜'],
  ['manpikInfo','만픽 정보',1000],['notes','특이사항',2000],
];
const fields=new Map(notionEditableFields.map(([key,label,max])=>[key,{label,max}]));
const own=(value,key)=>Object.hasOwn(value||{},key);
const text=value=>value==null?'':String(value);
const pair=row=>row.districtCode?[row.regionCode,row.districtCode].join('\u001f'):'';
const action=(label,onclick)=>h('button',{type:'button',class:'btn small',text:label,onclick});
const optionFields=new Set(['sexCode','preferredPlace','consultTopic']);
const optionColor=(opts,key,value)=>{
  const color=opts.propertyOptions?.[key]?.find(option=>option.value===value)?.color;
  return ['gray','brown','orange','yellow','green','blue','purple','pink','red'].includes(color)?color:notionColor(value);
};

/** A fixed, server-provided Notion select. The current legacy value remains visible. */
export function createNotionPropertySelect({root,opts,key,value='',label,gridCell=false,onChange}) {
  const options=opts.propertyOptions?.[key]||[];
  return createResultSelect({root,value,label,gridCell,onChange,colorOf:value=>optionColor(opts,key,value),
    store:{list:()=>options.map(option=>option.value),writable:false}});
}

/** Patch only the selected sheet property. Relationships and source notes are never rewritten. */
export function notionCellPatch(row,key,value) {
  if(!fields.has(key))throw Error('수정할 수 없는 속성입니다.');
  if(key==='notes')return {notesAppend:inlineSheetNotes(value)};
  if(key==='district'){
    const [regionCode,districtCode]=text(value).split('\u001f');
    return {regionCode:regionCode||null,districtCode:districtCode||null};
  }
  if(key==='assignedUserName')return {assignedUserId:value||null};
  if(key==='manpikConfirmedAt')return {manpikConfirmedAt:value?value.slice(0,10)+'T00:00:00':null};
  return {[key]:key==='phone'&&!value?null:text(value)};
}

export function createNotionEditors({root,opts,districts,resultOptions,getDraft,draftFor,changed,isSaving=()=>false,
    isPendingField=()=>false,showDetails,showPopup=showCallingPopover}) {
  const rendered=new WeakMap();
  const canEdit=(row,key)=>opts.canWrite&&!row.deleted&&(key!=='phone'||opts.contactKeyAvailable!==false);
  const value=(row,key)=>{
    const draft=getDraft(row)?.fields||{};
    if(key==='callStatus')return notionCallingStatus(row,getDraft(row));
    if(key==='notes')return text(draft.notesAppend);
    if(key==='district')return pair({...row,...draft});
    if(key==='assignedUserName')return own(draft,'assignedUserId')
      ? (opts.accounts||[]).find(account=>account.id===draft.assignedUserId)?.name||'' : text(row.assignedUserName);
    return own(draft,key)?draft[key]:row[key];
  };
  const display=(row,key)=>key==='district'?districts.find(([id])=>id===value(row,key))?.[1]||text(value(row,key)).replace('\u001f',' · ')
    :key==='manpikConfirmedAt'?text(value(row,key)).slice(0,10)
    :key==='phone'&&!own(getDraft(row)?.fields,'phone')&&!row.phone&&row.phoneLast4?'끝 '+row.phoneLast4+' · 원문 확인 불가':text(value(row,key));
  function watch(row,node,paint){
    if(!rendered.has(row))rendered.set(row,new Set());
    const controls=rendered.get(row);
    paint();controls.add({node,paint});
    if(!controls.pruneQueued){controls.pruneQueued=true;queueMicrotask(()=>{
      controls.pruneQueued=false;for(const entry of controls)if(!entry.node.isConnected)controls.delete(entry);
    });}
    return node;
  }
  function refresh(row){
    const controls=rendered.get(row);
    if(controls)for(const entry of controls){if(!entry.node.isConnected)controls.delete(entry);else entry.paint();}
  }
  function commit(row,key,next,mode='now'){
    if(!fields.has(key)||isSaving()||!canEdit(row,key))return false;
    const draft=draftFor(row);if(!draft)return false;
    const patch=notionCellPatch(row,key,next),keys=Object.keys(patch);
    // Reverting a field while a previous value is on the wire is itself an edit.
    if(key==='district'){
      if(text(next)===pair(row)&&!keys.some(name=>isPendingField(row,name))){delete draft.fields.regionCode;delete draft.fields.districtCode;}
      else Object.assign(draft.fields,patch);
    }else for(const [name,item]of Object.entries(patch)){
      const original=key==='notes'?''
        :key==='manpikConfirmedAt'?text(row[name]).slice(0,10):row[name]??'';
      const compared=key==='manpikConfirmedAt'?text(item).slice(0,10):item;
      // An explicit empty owner clears an unlinked historical name.
      const explicit=(key==='assignedUserName'&&!next&&row.assignedUserName)
        ||(key==='phone'&&next===null&&row.phoneLast4);
      if(!explicit&&!isPendingField(row,name)&&(compared===original||(compared==null&&original==='')))delete draft.fields[name];
      else draft.fields[name]=item;
    }
    changed(row,draft,{mode,keys});refresh(row);return true;
  }
  function makeControl(row,key,gridCell=false){
    const {label,max}=fields.get(key),current=value(row,key);
    let control;
    if(key==='district'){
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
      class:key==='manpikInfo'?'notion-cell-textarea':'',rows:key==='manpikInfo'?(gridCell?1:2):null,maxlength:max,
      value:key==='manpikConfirmedAt'?text(current).slice(0,10):text(current),autocomplete:'off',
      required:key==='targetName',wrap:key==='manpikInfo'?'soft':null});
    control.setAttribute('aria-label',row.targetName+' '+label);
    control.setAttribute('data-notion-field',key);
    return control;
  }
  const discrete=(control,key)=>control.tagName.toLowerCase()==='select'||key==='manpikConfirmedAt';
  const read=control=>control.value;
  function bindInline(row,key,control,shouldBlur=()=>true){
    if(discrete(control,key)){
      control.addEventListener('change',()=>{
        if(control.value!=='__existing__'&&control.reportValidity())commit(row,key,read(control,key));
      });
      return;
    }
    const append=key==='notes',name=append?'notesAppend':key;
    let composing=false,dirty=false,flushOnEnd=false;
    const update=event=>{
      if(control.disabled)return;
      dirty=true;
      const hold=append||composing||event.isComposing;
      commit(row,key,control.value,hold?'hold':'debounce');
      if(key==='manpikInfo')control.title=control.value;
      if(append||key==='manpikInfo')grow(control);
    };
    const flush=()=>{
      if(composing){flushOnEnd=true;return;}
      if(!dirty||control.disabled)return;
      dirty=false;
      const draft=getDraft(row);
      // A completed autosave may have already normalised the value on the server.
      if(own(draft?.fields,name))changed(row,draft,{mode:'now',keys:[name]});
      else refresh(row);
    };
    control.addEventListener('compositionstart',event=>{composing=true;update(event);});
    control.addEventListener('compositionend',event=>{
      composing=false;update(event);
      if(flushOnEnd){flushOnEnd=false;queueMicrotask(flush);}
    });
    control.addEventListener('input',update);
    control.addEventListener('blur',event=>{if(shouldBlur(event))flush();});
    control.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&event.keyCode!==229&&!event.isComposing&&!composing&&(event.ctrlKey||event.metaKey||control.tagName.toLowerCase()==='input')){
        event.preventDefault();flush();
      }
    });
    return flush;
  }
  function notes(row){
    const original=h('div',{class:'notion-original-notes'});
    let previous;
    const wrapper=h('div',{class:'notion-notes-append'},watch(row,original,()=>{
      const source=inlineSheetNotes(row.applicationRemarks).trim(),memo=inlineSheetNotes(row.notes);
      const content=!source||source===memo.trim()?memo:[source,memo].filter(Boolean).join('  ');
      if(previous===content)return;
      previous=content;
      original.textContent=content;
      original.title=content;
    }));
    if(canEdit(row,'notes')){
      const append=h('textarea',{class:'notion-cell-textarea notion-note-add',rows:1,maxlength:2000,wrap:'soft',oninput:flattenNoteInput,
        placeholder:'메모 추가',value:value(row,'notes'),'aria-label':row.targetName+' 메모 추가','data-notion-field':'notesAppend'});
      bindInline(row,'notes',append);
      wrapper.append(watch(row,append,()=>{
        const pending=isPendingField(row,'notesAppend'),current=value(row,'notes');
        append.setAttribute('aria-label',text(value(row,'targetName'))+' 메모 추가');
        if((append.disabled||append!==document.activeElement)&&append.value!==current){append.value=current;grow(append);}
        append.disabled=pending;
      }));
      requestAnimationFrame(()=>grow(append));
    }
    return wrapper;
  }
  function grow(control){if(control.isConnected){control.style.height='auto';control.style.height=control.scrollHeight+'px';}}
  function open(row,key,trigger){
    const control=makeControl(row,key),initial=control.value,immediate=discrete(control,key);
    const dialog=h('dialog',{class:'notion-popup notion-cell-popup','aria-label':fields.get(key).label+' 수정'});
    const close=()=>{if(dialog.open)dialog.close();};
    let flush,cancelable=!immediate&&!own(getDraft(row)?.fields,key)&&!isPendingField(row,key);
    const dismiss=action(cancelable?'취소':'닫기',()=>{
      if(immediate)return close();
      if(!cancelable)return finish();
      if(control.value!==initial)commit(row,key,initial);
      close();
    });
    function finish(){
      if(!dialog.open)return false;
      if(immediate){
        if(control.value!==initial&&control.value!=='__existing__'&&(!form.reportValidity()||!commit(row,key,read(control,key))))return false;
      }else flush();
      close();return true;
    }
    const form=h('form',{class:'notion-cell-form',onsubmit:event=>{event.preventDefault();finish();}},
      field(fields.get(key).label,control,key==='phone'?'수정할 연락처 한 개를 입력하세요.':undefined),h('div',{class:'notion-cell-footer'},
      showDetails?action('모든 속성',()=>{if(finish())showDetails(row,trigger);}):null,
      key==='phone'?action('연락처 지우기',()=>{if(commit(row,key,null))close();}):null,
      dismiss));
    if(immediate)control.addEventListener('change',finish);
    else {
      // A pointer inside the form can blur a text field before the cancel button gets its click.
      let inside=false;
      form.addEventListener('pointerdown',()=>{inside=true;});
      form.addEventListener('pointerup',()=>{inside=false;});
      form.addEventListener('pointercancel',()=>{inside=false;});
      flush=bindInline(row,key,control,event=>!inside&&!form.contains?.(event.relatedTarget));
      control.addEventListener('keydown',event=>{
        if(event.key==='Enter'&&event.keyCode!==229&&!event.isComposing)finish();
      });
      watch(row,control,()=>{
        if(cancelable&&(isPendingField(row,key)||text(row[key])!==initial)){
          cancelable=false;dismiss.textContent='닫기';
        }
      });
    }
    dialog.append(form);dialog.addEventListener('close',()=>{
      dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});
    },{once:true});
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish();});
    dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)finish();}});
    root.append(dialog);showPopup(dialog,trigger);control.focus({preventScroll:true});
  }
  function render(row,key,{gridCell=false}={}){
    if(key==='foundDate')return h('time',{datetime:row.foundDate||'',text:row.foundDate||'',title:row.foundDate||''});
    if(key==='callStatus'){
      const statusNode=h('span',{title:'담당자가 배정된 가장 높은 차수로 자동 표시됩니다.'});
      return watch(row,statusNode,()=>{
        const current=value(row,key);
        statusNode.textContent=current;
        statusNode.className='notion-cell-readonly calling-notion-tag '+notionColor(current);
      });
    }
    if(!fields.has(key))throw Error('표시할 수 없는 속성입니다.');
    if(key==='notes')return notes(row);
    if(!canEdit(row,key))return h('span',{class:'notion-cell-readonly'+(['callResult','sexCode','preferredPlace','consultTopic'].includes(key)&&display(row,key)
      ?' calling-notion-tag '+optionColor(opts,key,display(row,key)):''),text:display(row,key),
      title:key==='phone'&&opts.contactKeyAvailable===false?'연락처 암호화 설정을 확인한 뒤 수정할 수 있습니다.':display(row,key)});
    if(key==='callResult'||optionFields.has(key)){
      const label=fields.get(key).label;
      const picker=optionFields.has(key)?createNotionPropertySelect({root,opts,key,value:text(value(row,key)),gridCell,
        label:row.targetName+' '+label,onChange:next=>commit(row,key,next)}):
        createResultSelect({root,store:resultOptions,value:text(value(row,key)),gridCell,
          label:row.targetName+' '+label,onChange:next=>commit(row,key,next)});
      picker.control.setAttribute('data-notion-field',key);
      return watch(row,picker.element,()=>{
        const current=text(value(row,key)),currentLabel=text(value(row,'targetName'))+' '+label;
        if(picker.value!==current)picker.value=current;
        picker.button.setAttribute('aria-label',currentLabel+' · '+(current||'선택 안 됨'));
        picker.control.setAttribute('aria-label',currentLabel);
      });
    }
    if(!gridCell||key==='manpikInfo'){
      const control=makeControl(row,key,gridCell);
      bindInline(row,key,control);
      if(key==='manpikInfo'){control.title=control.value;requestAnimationFrame(()=>grow(control));}
      return watch(row,control,()=>{
        control.setAttribute('aria-label',text(value(row,'targetName'))+' '+fields.get(key).label);
        if(!discrete(control,key)&&control===document.activeElement)return;
        if(key==='manpikConfirmedAt'&&control.closest?.('.smoa-date-control')?.contains(document.activeElement))return;
        let current=value(row,key);
        if(key==='assignedUserName'){
          const draft=getDraft(row)?.fields||{},id=own(draft,'assignedUserId')?draft.assignedUserId:row.assignedUserId;
          current=id||display(row,key)&&'__existing__'||'';
        }else if(key==='manpikConfirmedAt')current=text(current).slice(0,10);
        if(control.value===text(current))return;
        control.value=text(current);
        if(key==='manpikInfo'){control.title=control.value;grow(control);}
      });
    }
    const trigger=h('button',{type:'button',class:'notion-cell-edit','data-notion-edit':key,
      'aria-label':row.targetName+' '+fields.get(key).label+' 수정',onclick:()=>open(row,key,trigger)});
    let previous;
    return watch(row,trigger,()=>{
      trigger.setAttribute('aria-label',text(value(row,'targetName'))+' '+fields.get(key).label+' 수정');
      const current=display(row,key);
      if(previous===current)return;
      previous=current;clear(trigger);
      if(key==='targetName')trigger.append(icon('file'));
      trigger.append(h('span',{class:'notion-cell-value',text:current||'비어 있음'}));
      trigger.title=current;
    });
  }
  return {render,commit,refresh,value,display,displayRow:row=>({...row,...getDraft(row)?.fields,
    callStatus:value(row,'callStatus'),assignedUserName:value(row,'assignedUserName')})};
}
