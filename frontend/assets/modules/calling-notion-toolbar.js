import { clear, field, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod } from './report-view.js';
import { notionRuleFields, notionRuleOperators, notionDateField, readNotionRules, readNotionSorts } from './calling-notion-preferences.js';

function action(label, click, glyph, compact = false) {
  return h('button', { type: 'button', class: 'notion-action', 'aria-label': label, title: label, onclick: click },
    glyph && icon(glyph), !compact && label);
}

// A native dialog keeps the popover above sticky table headers and makes Escape
// and keyboard focus work identically on desktop and on a touch screen.
function popup(root, trigger, title, content) {
  const dialog = h('dialog', { class: 'notion-popup', 'aria-label': title });
  const close = () => { if (!dialog.querySelector('[aria-busy="true"]')) dialog.close(); };
  const body = content(close);
  if (body.classList.contains('notion-rule-editor')) dialog.classList.add('notion-popup-wide');
  dialog.append(h('div', { class: 'notion-popup-head' }, h('strong', { text: title }), action('닫기', close, 'close', true)), body);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
  });
  dialog.addEventListener('cancel',event=>{if(dialog.querySelector('[aria-busy="true"]'))event.preventDefault();});
  const position = () => {
    const anchor = trigger.getBoundingClientRect();
    const box = dialog.getBoundingClientRect();
    dialog.style.left = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8)) + 'px';
    dialog.style.top = Math.max(8, Math.min(anchor.bottom + 4, innerHeight - box.height - 8)) + 'px';
  };
  const observer = new ResizeObserver(position);
  dialog.addEventListener('close', () => {
    window.removeEventListener('resize', position);
    observer.disconnect();
    dialog.remove();
    if (trigger?.isConnected) trigger.focus({preventScroll:true});
  }, { once: true });
  root.append(dialog);
  dialog.showModal();
  position();
  observer.observe(dialog);
  window.addEventListener('resize', position);
  body.querySelector('input[type="search"], input[type="text"], select')?.focus({ preventScroll: true });
}

function picker(root, trigger, title, options) {
  popup(root, trigger, title, close => {
    const items = options.map(([label, glyph, pick, active]) => {
      const item = action(label, () => { close(); pick(trigger); }, glyph);
      if (active) item.append(icon('check'));
      return item;
    });
    const search = h('input', { type: 'search', autocomplete: 'off', placeholder: title + ' 검색', 'aria-label': title + ' 검색' });
    const empty = h('small', { class: 'muted', hidden: true, text: '검색 결과가 없습니다.' });
    search.addEventListener('input', () => {
      const query = search.value.trim().toLocaleLowerCase();
      for (const item of items) item.hidden = !item.textContent.toLocaleLowerCase().includes(query);
      empty.hidden = items.some(item => !item.hidden);
    });
    search.addEventListener('keydown', event => {
      if (event.isComposing) return;
      const first = items.find(item => !item.hidden);
      if (event.key === 'Enter') first?.click();
      if (event.key === 'ArrowDown') first?.focus();
    });
    return h('div', { class: 'notion-choices' }, search, h('div', { class: 'notion-options' }, items, empty));
  });
}

const quickKeys = ['foundDate', 'callResult', 'district', 'introducerName'];
const filterKeys = {
  foundDate: ['찾기일', 'foundFrom', 'foundTo'],
  introducerName: ['인도자', 'introducerName'],
  targetName: ['대상자', 'targetName'],
  callResultText: ['콜링 결과 포함', 'callResult'],
  assigned: ['콜링 담당 지정 여부', 'assigned'],
  manpik: ['만픽 확정 여부', 'manpik'],
  round: ['회차별 담당', 'roundCode', 'roundState'],
  member: ['콜링자', 'callerEmployeeId'],
  phoneLast4: ['연락처 끝 4자리', 'phoneLast4'],
  createdFrom: ['등록일 시작', 'createdFrom'],
  trash: ['휴지통만 조회', 'trash'],
  sort: ['정렬', 'sort', 'dir'],
};
const glyphOf = key => key === 'foundDate' || key === 'createdFrom' ? 'clock'
  : key === 'member' || key.startsWith('round-') ? 'people' : 'filter';
const selectedText = control => control.selectedOptions?.[0]?.textContent || control.value.trim();

export function createNotionToolbar({ root, controls, columns, headerFilters, apply, resetFilters, getMember,
    chooseMember, clearMember, views, getView, activate, today, calendar, canDelete, viewLibrary }) {
  const labels = new Map(columns.map(column => [column.key, column.label]));
  const writableViews = () => viewLibrary && (typeof viewLibrary.writable === 'function'
    ? viewLibrary.writable() : viewLibrary.writable !== false);
  let timer, settingsBody;
  const { q } = controls;
  const openSearch = value => {
    searchBar.hidden = !value;
    searchButton.setAttribute('aria-expanded', String(value));
    if (value) q.focus();
    else {
      searchButton.focus();
      if (q.value) { q.value = ''; apply(); }
    }
  };
  const searchButton = action('검색', () => openSearch(searchBar.hidden), 'search', true);
  searchButton.setAttribute('aria-expanded', 'false');
  const searchBar = h('div', { class: 'notion-search', role: 'search', hidden: true }, icon('search'), q,
    action('검색 닫기', () => openSearch(false), 'close', true));
  q.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { event.preventDefault(); apply(); }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); openSearch(false); }
  });
  function schedule(event) {
    clearTimeout(timer);
    if (!event.isComposing) timer = setTimeout(() => { if (root.isConnected) apply(); }, 280);
  }
  q.addEventListener('input', schedule);
  q.addEventListener('compositionend', schedule);

  function clearFilter(key) {
    if (key === 'member') clearMember();
    for (const name of filterKeys[key].slice(1)) {
      const control = controls[name];
      if (control.type === 'checkbox') control.checked = false;
      else control.value = { sort: 'foundDate', dir: 'desc', roundState: 'has' }[name] || '';
    }
    if (key === 'sort' && controls.sortBy) controls.sortBy.value = '';
    apply();
  }
  function editFilter(key, trigger) {
    if (key === 'sort' && controls.sortBy) return editSorts(trigger);
    if (key === 'member') return chooseMember(trigger);
    if (key === 'trash') { controls.trash.checked = !controls.trash.checked; apply(); return; }
    const [label, ...names] = filterKeys[key];
    popup(root, trigger, label, close => {
      // Work on temporary controls until Apply. Closing a popup cannot mutate
      // the active query that pagination, download and other filters share.
      const drafts = names.map(name => {
        const original = controls[name];
        const copy = original.cloneNode(true);
        copy.value = original.value;
        copy.removeAttribute('aria-labelledby');
        return copy;
      });
      const commit = () => {
        names.forEach((name, i) => { controls[name].value = drafts[i].value; });
        close();
        apply();
      };
      const labels = { foundFrom: '시작일', foundTo: '종료일', roundCode: '회차', roundState: '담당 여부',
        sort: '정렬 기준', dir: '정렬 방향', targetName: '다음 포함', introducerName: '다음 포함' };
      const warning = h('small', { role: 'alert', class: 'notion-warning', hidden: true });
      const form = h('form', { class: 'notion-filter-form', onsubmit: event => {
        event.preventDefault();
        if (key === 'foundDate' && drafts[1].value && drafts[0].value > drafts[1].value) {
          warning.hidden = false;
          warning.textContent = '종료일은 시작일과 같거나 이후여야 합니다.';
          return;
        }
        commit();
      } }, names.map((name, i) => field(labels[name] || label, drafts[i])), warning);
      if (key === 'foundDate') {
        form.append(h('div', { class: 'notion-periods' }, [['yesterday','어제'], ['today','오늘'], ['week','금주'], ['all','전체 기간']]
          .map(([kind, text]) => action(text, () => {
            [drafts[0].value, drafts[1].value] = calendarPeriod(kind, calendar.weekStart, today);
            commit();
          }))));
      }
      form.append(h('div', { class: 'notion-filter-footer' },
        action(key === 'sort' ? '기본 정렬' : '필터 삭제', () => { close(); clearFilter(key); }),
        h('button', { type: 'submit', class: 'btn small primary', text: '적용' })));
      return form;
    });
  }
  function displayFilter(key) {
    if (key === 'member') return getMember()?.name;
    if (key === 'trash') return controls.trash.checked ? '사용' : '';
    if (key === 'foundDate') {
      const from = controls.foundFrom.value, to = controls.foundTo.value;
      return from === to ? from : (from || '') + ' ~ ' + (to || '');
    }
    const names = filterKeys[key].slice(1);
    if (!controls[names[0]].value) return '';
    return names.map(name => selectedText(controls[name])).join(' · ');
  }
  function displayColumn(key, condition) {
    if (!condition) return '';
    const { values, exclude } = condition;
    if (getView().key === 'unassigned' && key === 'district' && !values.length && !exclude) return '미지정';
    if (values.length === 1 && !values[0]) return exclude ? '비어 있지 않음' : '비어 있음';
    return (values.map(value => headerFilters.labelValue(key, value)).join(', ') || '선택 없음') + (exclude ? ' 제외' : '');
  }
  const columnOptions = columns.filter(({ key }) => headerFilters.supports(key));
  function editRules(trigger) {
    if (!controls.rules) return addFilter(trigger);
    popup(root, trigger, '고급 필터', close => {
      const initial = readNotionRules(controls.rules.value);
      const rows = initial.conditions.map(rule => ({...rule}));
      const mode = select([['and','모든 조건 충족 (AND)'],['or','하나 이상 충족 (OR)']], initial.mode,
        {'aria-label':'조건 결합 방식'});
      const host = h('div', {class:'notion-rule-list'});
      const add = action('조건 추가', () => {
        if (rows.length < 20) {rows.push({key:'targetName',operator:'contains',value:''});paint();}
      }, 'plus');
      const paint = () => {
        clear(host);
        rows.forEach((row,index) => {
          const key = select(notionRuleFields.map(([key,label])=>[key,label]),row.key,{'aria-label':`조건 ${index+1} 속성`});
          const operator = select(notionRuleOperators(row.key),row.operator,{'aria-label':`조건 ${index+1} 비교`});
          const empty = ['empty','notEmpty'].includes(row.operator);
          let value;
          if (['is','isNot'].includes(row.operator) && ['district','callStatus'].includes(row.key)) {
            value = controls[row.key].cloneNode(true);
            value.removeAttribute('aria-labelledby');value.value=row.value;
          } else value = h('input',{type:notionDateField(row.key)?'date':'text',value:row.value,
            maxlength:row.key==='phone'?4:200,placeholder:row.key==='phone'?'끝 4자리':'값 입력',autocomplete:'off'});
          value.setAttribute('aria-label',`조건 ${index+1} 값`);value.required=!empty;value.hidden=empty;value.disabled=empty;
          value.addEventListener('input',()=>{row.value=value.value;});
          value.addEventListener('change',()=>{row.value=value.value;});
          const to = h('input',{type:'date',value:row.valueTo||'',required:row.operator==='between',
            hidden:row.operator!=='between',disabled:row.operator!=='between','aria-label':`조건 ${index+1} 종료일`,
            oninput:()=>{row.valueTo=to.value;}});
          key.addEventListener('change',()=>{
            const changedType=notionDateField(row.key)!==notionDateField(key.value);
            row.key=key.value;if(changedType){row.value='';delete row.valueTo;}
            if(!notionRuleOperators(row.key).some(([value])=>value===row.operator))row.operator='is';paint();
          });
          operator.addEventListener('change',()=>{row.operator=operator.value;paint();});
          host.append(h('div',{class:'notion-rule-row'},h('span',{class:'notion-rule-number',text:String(index+1)}),key,operator,value,to,
            action(`조건 ${index+1} 삭제`,()=>{rows.splice(index,1);paint();},'close',true)));
        });
        if(!rows.length)host.append(h('p',{class:'muted',text:'조건을 추가하면 현재 보기의 열 필터와 함께 적용합니다.'}));
        add.disabled=rows.length>=20;
      };
      const warning=h('small',{class:'notion-warning',role:'alert',hidden:true});
      const form=h('form',{class:'notion-rule-editor',onsubmit:event=>{
        event.preventDefault();warning.hidden=true;
        if(rows.some(row=>row.operator==='between'&&row.value>row.valueTo)){
          warning.textContent='기간의 종료일은 시작일과 같거나 이후여야 합니다.';warning.hidden=false;return;
        }
        controls.rules.value=rows.length?JSON.stringify({mode:mode.value,conditions:rows.map(row=>({key:row.key,operator:row.operator,
          value:['empty','notEmpty'].includes(row.operator)?'':row.value,...(row.operator==='between'&&{valueTo:row.valueTo})}))}):'';
        close();apply();
      }},field('조건 결합',mode),host,add,h('small',{class:'muted',text:'회차 담당자 조건은 담당자 이름만 비교합니다. 결과입력 버튼의 결과는 포함하지 않습니다.'}),warning,
      h('div',{class:'notion-filter-footer'},action('모든 고급 조건 삭제',()=>{controls.rules.value='';close();apply();}),
        h('button',{type:'submit',class:'btn small primary',text:'필터 적용'})));
      paint();return form;
    });
  }
  function editSorts(trigger) {
    popup(root,trigger,'정렬',close=>{
      const allowed=[...controls.sort.options].map(option=>option.value);
      const draft=readNotionSorts(controls.sortBy.value,allowed);
      if(!draft.length)draft.push({key:controls.sort.value,dir:controls.dir.value});
      const host=h('div',{class:'notion-sort-list'});
      const warning=h('small',{class:'notion-warning',role:'alert',hidden:true});
      const add=action('정렬 추가',()=>{
        const key=allowed.find(key=>!draft.some(row=>row.key===key));if(draft.length<3&&key){draft.push({key,dir:'asc'});paint();}
      },'plus');
      const paint=()=>{
        clear(host);
        draft.forEach((row,index)=>{
          const key=controls.sort.cloneNode(true);key.value=row.key;key.removeAttribute('aria-labelledby');key.setAttribute('aria-label',`정렬 ${index+1} 속성`);
          key.addEventListener('change',()=>{row.key=key.value;});
          const dir=select([['asc','오름차순'],['desc','내림차순']],row.dir,{'aria-label':`정렬 ${index+1} 방향`});
          dir.addEventListener('change',()=>{row.dir=dir.value;});
          host.append(h('div',{class:'notion-sort-row'},h('span',{text:`${index+1}순위`}),key,dir,
            action(`정렬 ${index+1} 위로`,()=>{if(index){[draft[index-1],draft[index]]=[draft[index],draft[index-1]];paint();}},'up',true),
            action(`정렬 ${index+1} 삭제`,()=>{draft.splice(index,1);paint();},'close',true)));
        });
        add.disabled=draft.length>=3;
      };
      const form=h('form',{class:'notion-rule-editor',onsubmit:event=>{
        event.preventDefault();warning.hidden=true;
        if(new Set(draft.map(row=>row.key)).size!==draft.length){warning.textContent='같은 속성을 중복 정렬할 수 없습니다.';warning.hidden=false;return;}
        controls.sortBy.value=draft.length?JSON.stringify(draft):'';
        controls.sort.value=draft[0]?.key||'foundDate';controls.dir.value=draft[0]?.dir||'desc';
        close();apply();
      }},h('p',{class:'muted',text:'위에서부터 순서대로 정렬합니다. 최대 3개 속성을 선택할 수 있습니다.'}),host,add,warning,
        h('div',{class:'notion-filter-footer'},action('기본 정렬',()=>{close();clearFilter('sort');}),h('button',{type:'submit',class:'btn small primary',text:'정렬 적용'})));
      paint();return form;
    });
  }
  function viewName(trigger,title,asNew=false) {
    popup(root,trigger,title,close=>{
      const current=getView();
      const name=h('input',{type:'text',maxlength:50,required:true,value:asNew?current.label+' 복사':current.custom?current.label:'',autocomplete:'off'});
      const warning=h('small',{class:'notion-warning',role:'alert',hidden:true});
      const form=h('form',{class:'notion-filter-form',onsubmit:async event=>{
        event.preventDefault();
        await saveViewForm(form,warning,()=>title==='보기 이름 변경'
          ? viewLibrary.renameCurrent(name.value) : viewLibrary.saveCurrent(name.value,asNew),close);
      }},field('보기 이름',name),h('small',{class:'muted',text:'현재 필터·정렬·표시열을 자료실 공용 보기로 저장합니다. 다른 사용자와 기기에서도 사용할 수 있습니다.'}),warning,
        h('div',{class:'notion-filter-footer'},action('취소',close),h('button',{type:'submit',class:'btn small primary',text:'저장'})));
      return form;
    });
  }
  async function saveViewForm(form,warning,save,close) {
    if(form.getAttribute('aria-busy')==='true')return;
    warning.hidden=true;
    const enabled=[...form.querySelectorAll('button,input,select,textarea')].filter(control=>!control.disabled);
    enabled.forEach(control=>{control.disabled=true;});form.setAttribute('aria-busy','true');
    try{await save();form.removeAttribute('aria-busy');close();}
    catch(error){warning.textContent=error.message;warning.hidden=false;}
    finally{form.removeAttribute('aria-busy');enabled.forEach(control=>{control.disabled=false;});}
  }
  async function reloadSharedViews(trigger) {
    if(!viewLibrary?.refreshViews)return;
    trigger.disabled=true;
    try{await viewLibrary.refreshViews();}
    catch(error){popup(root,trigger,'공용 보기 조회 실패',close=>h('div',{class:'notion-filter-form'},
      h('p',{role:'alert',text:error.message}),action('다시 조회',()=>{close();void reloadSharedViews(trigger);}),action('닫기',close)));}
    finally{trigger.disabled=false;}
  }
  function viewOptions(trigger) {
    const current=getView();
    const options=(viewLibrary?.getViews()||views).map(view=>[view.label,'databaseTable',()=>activate(view),view.key===current.key]);
    if(viewLibrary?.refreshViews)options.push(['공용 보기 새로고침','refresh',trigger=>{void reloadSharedViews(trigger);}]);
    if(writableViews()){
      options.push(['새 보기로 저장','plus',trigger=>viewName(trigger,'새 보기로 저장',true)]);
      if(current.custom)options.push(['보기 이름 변경','edit',trigger=>viewName(trigger,'보기 이름 변경')],
        ['현재 보기 삭제','close',trigger=>popup(root,trigger,'보기 삭제',close=>{
          const warning=h('small',{role:'alert',class:'notion-warning',hidden:true});
          const form=h('form',{class:'notion-filter-form',onsubmit:async event=>{
            event.preventDefault();await saveViewForm(form,warning,()=>viewLibrary.deleteCurrent(),close);
          }},h('p',{text:`${current.label} 공용 보기를 삭제하시겠습니까?`}),
            h('small',{class:'muted',text:'이 자료실의 모든 사용자에게 적용됩니다. 콜링 자료는 보존됩니다.'}),warning,
            h('button',{type:'submit',class:'btn small danger',text:'삭제'}),action('취소',close));
          return form;
        })]);
    }
    picker(root,trigger,'보기',options);
  }
  function editProperties(trigger) {
    const config=viewLibrary.getColumns();
    const available=config.columns;
    const order=[...config.visible,...available.map(column=>column.key).filter(key=>!config.visible.includes(key))];
    const shown=new Set(config.visible);
    shown.add('targetName');
    popup(root,trigger,'표시 속성',close=>{
      const host=h('div',{class:'notion-property-list'});
      const paint=()=>{
        clear(host);
        order.forEach((key,index)=>{
          const column=available.find(column=>column.key===key);if(!column)return;
          const checked=h('input',{type:'checkbox',checked:shown.has(key),disabled:key==='targetName',
            onchange:()=>{if(checked.checked)shown.add(key);else shown.delete(key);}});
          const up=action(`${column.label} 위로`,()=>{[order[index-1],order[index]]=[order[index],order[index-1]];paint();},'up',true);up.disabled=index===0;
          const down=action(`${column.label} 아래로`,()=>{[order[index+1],order[index]]=[order[index],order[index+1]];paint();},'down',true);down.disabled=index===order.length-1;
          host.append(h('div',{class:'notion-property-row'},h('label',{},checked,h('span',{text:column.label})),up,down));
        });
      };
      const warning=h('small',{class:'notion-warning',role:'alert',hidden:true});
      const form=h('form',{class:'notion-property-editor',onsubmit:async event=>{
        event.preventDefault();shown.add('targetName');
        await saveViewForm(form,warning,()=>viewLibrary.setColumns(order.filter(key=>shown.has(key))),close);
      }},h('small',{class:'muted',text:'속성을 숨기거나 순서를 바꿉니다. 공용 보기를 저장하면 다른 사용자도 이 구성을 사용할 수 있습니다.'}),host,warning,
        h('div',{class:'notion-filter-footer'},action('모두 표시',()=>{available.forEach(column=>shown.add(column.key));paint();}),
          h('button',{type:'submit',class:'btn small primary',text:'속성 적용'})));
      paint();return form;
    });
  }
  function addFilter(trigger) {
    const snapshot = headerFilters.snapshot();
    const options = Object.entries(filterKeys)
      .filter(([key]) => key !== 'sort' && (key !== 'trash' || canDelete))
      .map(([key, [label]]) => [label, glyphOf(key), button => editFilter(key, button), displayFilter(key)]);
    if(controls.rules)options.unshift(['고급 필터 (AND / OR)','filterLines',editRules]);
    for (const { key, label } of columnOptions) options.push([
      label + (filterKeys[key] ? ' 값 선택' : ''), glyphOf(key), button => headerFilters.open(key, label, button), snapshot[key],
    ]);
    picker(root, trigger, '필터 추가', options);
  }
  const viewMenu = action('보기 목록', event => viewOptions(event.currentTarget), 'down', true);
  const filterButton = action('필터', event => controls.rules ? editRules(event.currentTarget) : addFilter(event.currentTarget), 'filterLines', true);
  const sortButton = action('정렬', event => editFilter('sort', event.currentTarget), 'sortArrows', true);
  sortButton.classList.add('notion-sort');
  const settings = action('보기 설정', event => {
    if (settingsBody) popup(root, event.currentTarget, '보기 설정', () => h('div',{},
      viewLibrary&&action('표시 속성',event=>{event.currentTarget.closest('dialog').close();editProperties(settings);},'sliders'),settingsBody));
  }, 'sliders', true);
  settings.disabled = true;
  const saveViewButton=viewLibrary&&action('보기 저장',event=>viewName(event.currentTarget,'보기 저장'),'databaseTable');
  if(saveViewButton)saveViewButton.hidden=!writableViews();
  const tools = h('div', { class: 'notion-tools', role: 'group', 'aria-label': '데이터베이스 도구' },
    viewMenu, filterButton, sortButton, searchButton, settings,
    saveViewButton);
  const chips = h('div', { class: 'notion-chips', role: 'group', 'aria-label': '조회 조건' });
  const count = h('span', { class: 'notion-count', role: 'status' });
  const bar = h('div', { class: 'notion-filter-bar' }, searchBar, chips, count);
  function chip(key, label, value, edit, remove, glyph = glyphOf(key)) {
    const caption = value ? label + ' · ' + value : label;
    const button = action(caption, event => edit(event.currentTarget), glyph);
    if (key === 'sort') {
      button.title = displayFilter('sort') + ' 정렬';
      button.setAttribute('aria-label', button.title);
    }
    button.lastChild.replaceWith(h('span', { text: caption }));
    button.append(icon('down'));
    return h('span', { class: 'notion-chip', 'data-active': String(!!value) }, button,
      value && remove && action(label + ' 필터 삭제', remove, 'close', true));
  }
  function refresh() {
    clearTimeout(timer);
    const view = getView();
    if(saveViewButton)saveViewButton.hidden=!writableViews();
    const columns = headerFilters.snapshot();
    const custom = Object.keys(filterKeys).filter(key => key !== 'sort' && displayFilter(key));
    const rules=readNotionRules(controls.rules?.value), sorts=readNotionSorts(controls.sortBy?.value,[...controls.sort.options].map(option=>option.value));
    const changed = custom.length || q.value || controls.sort.value !== 'foundDate' || controls.dir.value !== 'desc'
      || rules.conditions.length || sorts.length>1 || JSON.stringify(columns) !== JSON.stringify(view.columns || {});
    filterButton.setAttribute('aria-pressed', String(!!(custom.length || Object.keys(columns).length || rules.conditions.length)));
    sortButton.title = '정렬 · ' + displayFilter('sort');
    if (q.value) { searchBar.hidden = false; searchButton.setAttribute('aria-expanded', 'true'); }
    clear(chips);
    chips.append(chip('sort', selectedText(controls.sort), '', t => editFilter('sort', t),
      null, controls.dir.value === 'desc' ? 'down' : 'up'));
    if(sorts.length>1)chips.append(chip('multi-sort','정렬',sorts.length+'개',editSorts,()=>{controls.sortBy.value='';apply();},'sortArrows'));
    if(rules.conditions.length)chips.append(chip('advanced','고급 필터',`${rules.mode==='and'?'모두':'하나 이상'} · ${rules.conditions.length}개`,editRules,
      ()=>{controls.rules.value='';apply();},'filterLines'));
    const keys = new Set([...(view.key === 'all' ? quickKeys : view.key === 'unassigned' || view.key.startsWith('recall-') ? [] : ['foundDate']), ...custom, ...Object.keys(columns)]);
    for (const key of keys) {
      if (filterKeys[key] && (custom.includes(key) || !columns[key])) {
        chips.append(chip(key, filterKeys[key][0], displayFilter(key), t => editFilter(key, t), () => clearFilter(key)));
      }
      if (columns[key] || !filterKeys[key]) {
        const label = labels.get(key) || key;
        chips.append(chip(key, label, displayColumn(key, columns[key]), t => headerFilters.open(key, label, t),
          () => headerFilters.remove(key)));
      }
    }
    chips.append(action('필터 추가', event => addFilter(event.currentTarget), 'plus'));
    if (changed) chips.append(action('초기화', resetFilters));
    count.textContent = '';
    settings.disabled = true;
  }
  function showList(total, ...elements) {
    count.textContent = total.toLocaleString('ko-KR') + '건';
    settings.disabled = false;
    const panel = h('div', { class: 'notion-settings' }, elements);
    settingsBody = panel;
    const close = () => panel.closest('dialog')?.close();
    panel.addEventListener('change', close);
    panel.addEventListener('click', event => { if (event.target.closest('button')) close(); });
  }
  return { tools, bar, refresh, showList };
}
