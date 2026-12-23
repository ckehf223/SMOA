import { clear, errorMessage, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { showCallingPopover } from './calling-popover.js';
import { callingSheetApiBase } from './calling-sheet-api.js';

const KEYS = new Set(['targetName','phone','callStatus','callResult','district','introducerName','foundDate',
  'manpikConfirmedAt','sexCode','ageText','residence','preferredPlace']);
const btn = (text, action, cls='btn small') => h('button',{type:'button',class:cls,text,onclick:action});
const propertyIcons = {
  callStatus:'sum', foundDate:'calendar', callResult:'enumChoice', targetName:'file', district:'sum',
  sexCode:'enumChoice', ageText:'number', preferredPlace:'enumChoice', consultTopic:'enumChoice',
  manpikConfirmedAt:'calendar',
};

export function createColumnFilters({ctx,root,getQuery,onChange,labelValue,initial,notion=false,defaultSearch=()=>''}) {
  const filters = new Map(), labels = new Map();
  const supports = key => KEYS.has(key) || (notion && key === 'consultTopic') || (key.startsWith('round-') && key.length < 100);
  const params = () => filters.size ? {columns:JSON.stringify(Object.fromEntries(filters))} : {};
  const snapshot=()=>Object.fromEntries([...filters].map(([key,value])=>[key,{exclude:value.exclude,values:[...value.values]}]));
  function restore(value){
    filters.clear();
    if(!value||typeof value!=='object'||Array.isArray(value))return;
    for(const[key,item]of Object.entries(value)){
      if(!supports(key)||!item||typeof item.exclude!=='boolean'||!Array.isArray(item.values)
        ||item.values.some(v=>typeof v!=='string'||v.length>1000))continue;
      const values=[...new Set(item.values)];if(item.exclude&&!values.length)continue;
      filters.set(key,{exclude:item.exclude,values});
      if(new URLSearchParams(params()).toString().length>6000)filters.delete(key);
    }
  }
  restore(initial);
  const changed = key => onChange(key);
  const remove = key => {filters.delete(key);changed(key);};

  function open(key,label,trigger) {
    const current = filters.get(key) || {exclude:!notion,values:[]};
    const byLabel = notion && (key === 'district' || key === 'callStatus');
    let exclude = current.exclude, selected = new Set(current.values), sequence = 0, timer, disposed = false, cached;
    let valuesRequest, completeList;
    const title = h('h3',{id:'calling-column-filter-title',text:label+' 필터'});
    const search = h('input',{type:'search',placeholder:'값 검색',maxlength:100,'aria-label':label+' 필터 값 검색',autocomplete:'off'});
    if (byLabel && filters.has(key) && !current.exclude && !selected.size) search.value=defaultSearch(key);
    const status = h('p',{class:'muted',role:'status'}), list = h('div',{class:'calling-sheet-filter-values'});
    const selection = h('p',{class:'muted calling-sheet-filter-selection',role:'status'});
    const apply = btn('적용',()=>{
      const next = {exclude,values:[...selected]};
      const all = (notion || exclude) && !selected.size && !(mode?.value === 'contains' && search.value.trim());
      const query = {...getQuery(),columns:JSON.stringify({...Object.fromEntries(filters),[key]:next})};
      if (selected.size>200 || new URLSearchParams(query).toString().length>6000) {selection.textContent='선택한 값이 너무 많습니다. 선택 범위를 줄여 주세요.';return;}
      if (all) filters.delete(key); else filters.set(key,next);
      dialog.close();changed(key);
    },'btn small primary');
    function describe() {
      selection.textContent=mode?.value==='contains' ? (search.value.trim() ? '일치하는 값 '+selected.size+'개' : '검색어를 입력하면 일치하는 값을 모두 선택합니다.')
        : notion && !selected.size ? '선택하지 않으면 전체 값이 표시됩니다.'
        : exclude ? (selected.size ? selected.size+'개 값 제외' : '전체 값 선택') : selected.size+'개 값 선택';
    }
    const mode = notion ? select([...(byLabel ? [['contains','다음 포함']] : []), ['is','다음 중 하나와 일치'],
      ['isNot','다음 모두 제외'],['empty','비어 있음'],['filled','비어 있지 않음']],
      selected.size===1 && selected.has('') ? (exclude?'filled':'empty') : exclude?'isNot':byLabel && !selected.size?'contains':'is',
      {'aria-label':label+' 조건'}) : null;
    function syncMode() {
      const blank = ['empty','filled'].includes(mode.value);
      exclude = ['isNot','filled'].includes(mode.value);
      if (blank) selected = new Set(['']);
      else if (search.hidden) selected.clear();
      list.hidden = search.hidden = status.hidden = selection.hidden = blank;
      if (byLabel && cached) { drawLabels(); return; }
      for (const check of list.querySelectorAll('input')) check.checked=selected.has(check.value);
      describe();
    }
    mode?.addEventListener('change',syncMode);
    function draw(items) {
      clear(list);
      for (const {value,count} of items) {
        const inverted = !notion && exclude;
        const check=h('input',{type:'checkbox',value,checked:selected.has(value)!==inverted});
        check.addEventListener('change',()=>{
          if (mode?.value === 'contains') mode.value='is';
          if(check.checked!==inverted)selected.add(value);else selected.delete(value);describe();
        });
        const display=labelValue(key,value);
        list.append(h('label',{class:'calling-sheet-filter-value',title:display},check,
          h('span',{text:display}),h('small',{class:'muted',text:Number(count).toLocaleString('ko-KR')})));
      }
    }
    function drawLabels() {
      // District values are scope-qualified keys, not searchable names. The
      // server still supplies counts across all pages for the other filters.
      const term = search.value.trim().toLocaleLowerCase();
      const items = cached.filter(({value}) => labelValue(key,value).toLocaleLowerCase().includes(term));
      if (mode.value === 'contains') selected = new Set(term ? items.map(item => item.value) : []);
      draw(items);
      describe();
      status.textContent=items.length?'값 옆의 숫자는 다른 조회 조건에 맞는 건수입니다.':'조건에 맞는 값이 없습니다.';
    }
    async function fetchValues() {
      const token=++sequence;
      valuesRequest?.abort();
      valuesRequest = new AbortController();
      const term = byLabel ? '' : search.value.trim();
      status.textContent='전체 조회 결과에서 값을 불러오는 중…';list.setAttribute('aria-busy','true');
      try {
        const result=await ctx.api.get(callingSheetApiBase(ctx.programId)+'/column-values?'+new URLSearchParams({...getQuery(),column:key,valueSearch:term}),{signal:valuesRequest.signal});
        if(disposed||token!==sequence)return;
        const items = [...result.items];
        // The complete list belongs to this open dialog only. Reopening it always reads fresh counts.
        if (!term && !result.truncated && !byLabel) completeList = result.items;
        if (notion && (byLabel || !search.value.trim())) {
          for (const value of selected) if (!items.some(item=>item.value===value)) items.unshift({value,count:0});
        }
        if (byLabel) { cached = items; drawLabels(); } else draw(items);
        if(!notion)requestAnimationFrame(position);
        if (!byLabel) status.textContent=result.truncated ? '일부 값만 표시됩니다. 검색어로 원하는 값을 찾아주세요.' : result.items.length ? '값 옆의 숫자는 다른 조회 조건에 맞는 건수입니다.' : '조건에 맞는 값이 없습니다.';
        apply.disabled=false;
      } catch(error) {
        if(disposed||token!==sequence)return;
        clear(list).append(btn('다시 불러오기',fetchValues));status.textContent=errorMessage(error);apply.disabled=true;
      } finally {if(!disposed&&token===sequence)list.removeAttribute('aria-busy');}
    }
    search.addEventListener('input',()=>{
      if (byLabel) { if (cached) drawLabels(); return; }
      clearTimeout(timer);
      if (completeList) {
        const term = search.value.trim().toLocaleLowerCase();
        const items = completeList.filter(item=>item.value.toLocaleLowerCase().includes(term));
        if (!term && notion) for (const value of selected)
          if (!items.some(item=>item.value===value)) items.unshift({value,count:0});
        draw(items);
        status.textContent=items.length?'값 옆의 숫자는 다른 조회 조건에 맞는 건수입니다.':'조건에 맞는 값이 없습니다.';
        return;
      }
      ++sequence;valuesRequest?.abort();timer=setTimeout(fetchValues,200);
    });
    if (byLabel) search.addEventListener('keydown',event=>{
      if (event.key==='Enter' && !event.isComposing) { event.preventDefault(); apply.click(); }
    });
    const dialog=h('dialog',{class:'calling-sheet-filter-menu','aria-labelledby':title.id},
      h('div',{class:'calling-sheet-filter-menu-head'},title,btn('닫기',()=>dialog.close())),
      key==='phone' ? h('p',{class:'muted',text:'연락처는 끝 4자리로 필터링합니다.'}) : key.startsWith('round-') ? h('p',{class:'muted',text:'이 차수의 현재 담당자로 필터링합니다.'}) : null,
      mode, search,notion ? null : h('div',{class:'row calling-sheet-filter-choices'},
        btn('전체 선택',()=>{exclude=true;selected.clear();describe();void fetchValues();}),
        btn('전체 해제',()=>{exclude=false;selected.clear();describe();void fetchValues();})),
      selection,status,list,
      h('div',{class:'row calling-sheet-filter-menu-actions'},btn('이 열 필터 해제',()=>{dialog.close();remove(key);}),apply));
    dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dialog.close();}});
    dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
    function position() {
      if(disposed)return;
      const anchor=trigger.getBoundingClientRect(),box=dialog.getBoundingClientRect();
      dialog.style.left=Math.max(8,Math.min(anchor.right-box.width,innerWidth-box.width-8))+'px';
      dialog.style.top=Math.max(8,Math.min(anchor.bottom+4,innerHeight-box.height-8))+'px';
    }
    dialog.addEventListener('close',()=>{disposed=true;++sequence;valuesRequest?.abort();clearTimeout(timer);window.removeEventListener('resize',position);dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
    root.append(dialog);describe();if(mode)syncMode();apply.disabled=true;
    if(notion)showCallingPopover(dialog,trigger);
    else {dialog.showModal();position();requestAnimationFrame(position);window.addEventListener('resize',position);}
    (search.hidden ? mode : search).focus();void fetchValues();
  }

  return {
    params,snapshot,restore,open,remove,labelValue,
    supports,
    reset(){filters.clear();},
    button(key,label) {
      if(!supports(key))return null;
      labels.set(key,label);
      const active=filters.has(key),control=btn('',event=>open(key,label,event.currentTarget),'calling-sheet-column-filter');
      if (notion && !active) control.append(icon(propertyIcons[key] || (key.startsWith('round-') ? 'people' : 'textLines')));
      control.append(icon('filter'));
      control.dataset.columnFilterKey=key;
      control.setAttribute('aria-label',label+' 필터');control.setAttribute('aria-haspopup','dialog');
      control.setAttribute('aria-pressed',String(active));control.title=label+(active?' · 필터 적용 중':' 필터');
      return control;
    },
    summary() {
      if(!filters.size)return null;
      return h('div',{class:'calling-sheet-filter-summary','aria-label':'적용 중인 열 필터'},
        [...filters].map(([key,value])=>btn((labels.get(key)||key)+' · '+(value.exclude ? value.values.length+'개 제외' : value.values.length+'개 선택')+' ×',()=>remove(key))),
        btn('열 필터 전체 해제',()=>{filters.clear();changed();}));
    },
  };
}
