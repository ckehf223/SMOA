import { clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod } from './report-view.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { createRoundAttempts } from './calling-sheet-attempts.js';
import { createColumnFilters } from './calling-sheet-filters.js';

const BASE = '/api/programs/callingSheet';
const REMARKS_LABEL = '비고(수정 불가)';
const SORT_LABELS = {
  id: '번호', foundDate: '찾기일', callStatus: '콜링 상태', callResult: '콜링 결과', targetName: '대상자',
  introducerName: '인도자', district: '구역', assignedUserName: '콜링 담당',
  manpikConfirmedAt: '만픽 확정 날짜', createdAt: '등록일', updatedAt: '수정일',
};
const DISTRICT_SEPARATOR = '\u001f';
const STATUSES = [['NEW', '신규'], ['1차', '1차'], ['2차', '2차'], ['3차', '3차'], ['4차', '4차'], ['5차', '5차']];
const STATUS_LABELS = new Map(STATUSES);
const short = (key, label, width) => ({ key, label, width });
const button = (label, action, cls = 'btn') => h('button', { type: 'button', class: cls, text: label, onclick: action });
const input = (type = 'text', attrs = {}) => h('input', { type, ...attrs });
const named = (value) => value?.trim() || null;
const pair = (region, district) => [region, district].join(DISTRICT_SEPARATOR);
const displayPhone = (row) => row.phone || (row.phoneLast4 ? `끝 ${row.phoneLast4} · 원문 확인 불가`
  : row.phoneUnavailable ? '원문 확인 불가' : '');
const phoneCell = (row) => {
  const value = displayPhone(row);
  if (!row.phone) return value ? h('span', { class: 'calling-sheet-phone-unavailable', text: value }) : '';
  return h('span', { class: 'calling-sheet-phone-list' }, value.split(' / ').map(phone =>
    h('span', { class: 'calling-sheet-phone', text: phone })));
};
const notesInput = (value = '') => h('textarea', { class: 'calling-sheet-notes-input', rows: 2, maxlength: 2000, value });
const readonlyRemarks = (value) => h('div', { class: 'field calling-sheet-remarks' },
  h('span', { class: 'field-label', text: REMARKS_LABEL }), h('div', { text: value || '—' }));
const displayName = (round) => round?.callerName || '';
const roundHeading = ({ code, label }) => code === '0' ? `${label} 콜링` : label;
const statusValue = (value = '') => (value === '신규' || value === '0차') ? 'NEW' : (value || '');
const statusLabel = (value) => STATUS_LABELS.get(statusValue(value)) || value;

function statusSelect(value = 'NEW') {
  const current = statusValue(value) || 'NEW';
  const options = STATUS_LABELS.has(current) ? STATUSES : [...STATUSES, [current, current]];
  return select(options, current);
}

function parameters(values) {
  return new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '' && value !== false && value != null));
}

function dayInKorea() {
  const parts = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Seoul' });
  return parts.format(new Date());
}

function choice(values, empty, current = '') {
  return select([['', empty], ...values], current);
}

function sheetTable(columns, rows, emptyText, sortKeys, applied, sort, headerFilters) {
  const head = h('thead', {}, h('tr', {}, columns.map(({ key, label, width }) => {
    const active = applied.sort === key && key;
    return h('th', { scope: 'col', 'data-grid-column-key': key,
      'data-width': width, 'data-calling-target': key === 'targetName' ? '' : null,
      'aria-sort': active ? (applied.dir === 'desc' ? 'descending' : 'ascending') : null },
      h('div', { class:'calling-sheet-column-head' },
        sortKeys.includes(key) ? h('button', { type: 'button', class: 'grid-sort-button', 'data-sort-key': key,
          text: label, title:label, 'aria-label': label + ' 정렬', onclick: () => sort(key) }) : h('span',{text:label,title:label}),
        headerFilters.button(key,label)));
  })));
  const body = h('tbody');
  for (const row of rows) {
    body.append(h('tr', {}, columns.map(({ key, label, render, width }, index) => {
      const value = render ? render(row) : row[key];
      return h(index === 0 ? 'th' : 'td', { scope: index === 0 ? 'row' : null,
        'data-label': label, 'data-width': width, 'data-calling-target': key === 'targetName' ? '' : null }, value == null || value === ''
        ? h('span', { class: 'muted', text: '—' }) : h('div', { class: 'calling-sheet-cell' }, value));
    })));
  }
  if (!rows.length) body.append(h('tr', {}, h('td', {
    colspan: columns.length, class: 'calling-sheet-empty muted', text: emptyText,
  })));
  return h('div', { class: 'calling-sheet-scroll', role: 'region', 'data-table-paging': 'external', 'data-table-key': 'calling-sheet-grid-v3',
    'aria-label': '콜링시트 조회 결과', tabindex: 0 },
  h('table', { class: 'data calling-sheet-grid', 'data-grid-pin-first': '' }, head, body));
}

export async function mount(ctx) {
  const root = ctx.container;
  root.classList.add('calling-sheet-module');
  if (!document.querySelector('link[href="/assets/css/calling-sheet.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/calling-sheet.css' }));
  }
  root.append(notice('info', '콜링시트 설정을 불러오는 중입니다.'));
  const [opts,calendar] = await Promise.all([ctx.api.get(`${BASE}/options`),ctx.api.get('/api/auth/calendar').catch(()=>({}))]);
  const today = opts.today || dayInKorea();
  let myMember = ctx.viewState?.get('sheet-my-member',null) || opts.myMember;
  let selectedMember = ctx.viewState?.get('sheet-selected-member',null);
  if (!root.isConnected) return;
  root.classList.toggle('calling-sheet-round-preview', opts.roundResultsEnabled === true);
  const assignmentOnly = opts.assignmentOnly === true;
  const canDelete = opts.canDelete === true || (opts.canDelete == null && opts.canWrite && !assignmentOnly);
  const deletionPending = new Set();
  root.classList.toggle('calling-sheet-assignment-mode', assignmentOnly);
  const otherStatuses = [...new Set((opts.statuses || []).map(statusValue))]
    .filter((value) => value && !STATUS_LABELS.has(value)).map((value) => [value, value]);
  const roundOptions = opts.rounds || opts.defaultRounds;

  const nameCounts = new Map();
  for (const { name } of opts.districts) nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
  const districts = opts.districts.map((d) => [pair(d.regionCode, d.districtCode),
    nameCounts.get(d.name) > 1 ? `${d.name} (${d.regionCode})` : d.name]);
  const districtNames = new Map(districts);
  const districtName = (r) => r.districtCode ? districtNames.get(pair(r.regionCode, r.districtCode)) ?? r.districtCode : '미지정';
  const accounts = (opts.accounts || []).map(({ id, name }) => [id, name]);
  const accountChoices = (current, empty = '미연결') => choice(
    current && !accounts.some(([id]) => id === current) ? [...accounts, [current, '기존 연결']] : accounts, empty, current);
  const listHost = h('div');
  const editorHost = h('div');
  const viewButtons = new Map();
  const controls = {
    targetName: input('search', { placeholder: '대상자 이름', maxlength: 100 }),
    introducerName: input('search',{placeholder:'인도자 이름',maxlength:100}),
    callerEmployeeId: input('text',{hidden:true}), mine:input('checkbox',{hidden:true}),
    assignedFrom:input('date',{value:today}),assignedTo:input('date',{value:today}),
    district: choice(districts, '전체'),
    callStatus: choice([...STATUSES, ...otherStatuses], '전체'),
    callResult: input('text', { maxlength: 100, autocomplete: 'off', placeholder: '결과 내용 일부로 검색' }),
    foundFrom: input('date'), foundTo: input('date'), createdFrom: input('date'),
    assignedUserId: accountChoices(null, '전체'),
    assigned: choice([['none', '미지정'], ['any', '지정됨']], '전체'),
    manpik: choice([['any', '있음'], ['none', '없음']], '전체'),
    roundCode: choice(roundOptions.map(({ code, label }) => [code, roundHeading({ code, label })]), '전체'),
    roundState: select([['has', '담당 있음'], ['none', '담당 없음']], 'has'),
    phoneLast4: input('text', { inputmode: 'numeric', maxlength: 4, pattern: '[0-9]{4}', autocomplete: 'off' }),
    sort: select(opts.sortKeys.map((key) => [key, SORT_LABELS[key] || key]), 'foundDate'),
    dir: select([['desc', '내림차순'], ['asc', '오름차순']], 'desc'),
    trash: input('checkbox'),
  };

  const mainViews = [
    { key:'all',label:'전체 배정' }, {key:'todayMine',label:'오늘 내 배정'}, {key:'mine',label:'내 배정'},
    {key:'manpik',label:'만픽',values:{manpik:'any'}},
    { key:'chart',label: '차트', mode: 'chart' },
  ];

  let activeView = mainViews.find(view=>view.key===ctx.viewState?.get('sheet-activev2','all'))||mainViews[0];
  const viewMemories=new Map();
  const storedQuery=ctx.viewState?.get('sheet-queryv2',null);
  const remembered=ctx.viewState?.bind('sheet-queryv2',controls);
  const storedPresentation=ctx.viewState?.get('sheet-card-view',null);
  let cardView = typeof storedPresentation==='boolean'?storedPresentation:matchMedia('(max-width: 600px)').matches;
  let visibleResult;
  let page = 1;
  const pageSizeKey = 'callingSheet.items';
  let pageSize = readTablePageSize(pageSizeKey);
  let request = 0;
  let applied = {};
  const headerFilters=createColumnFilters({ctx,root,getQuery:()=>applied,initial:ctx.viewState?.get('sheet-columns',{}),
    labelValue:(key,value)=>!value ? '(빈칸)' : key==='district' ? districtNames.get(value)||value.replace(DISTRICT_SEPARATOR,' · ')
      : key==='callStatus' ? statusLabel(value) : key==='phone' ? '끝 '+value : value,
    onChange:key=>{
      delete applied.columns;
      applied={...applied,...headerFilters.params()};page=1;
      rememberView();
      void load(key?'filter:'+key:undefined,keepGridColumn());
    }});

  function rawFilters(){return Object.fromEntries(Object.entries(controls).map(([key,control])=>[key,control.type==='checkbox'?control.checked:control.value]));}
  function rememberView(){
    const state={controls:rawFilters(),columns:headerFilters.snapshot(),member:selectedMember};viewMemories.set(activeView.key,state);
    ctx.viewState?.set('sheet-selected-member',selectedMember);
    remembered?.capture();ctx.viewState?.set('sheet-activev2',activeView.key);ctx.viewState?.set('sheet-columns',state.columns);
    ctx.viewState?.set('sheet-view-v2'+activeView.key,state);
  }
  function restoreView(view){
    const state=viewMemories.get(view.key)||ctx.viewState?.get('sheet-view-v2'+view.key,null);
    if(!state||typeof state!=='object'||!state.controls||typeof state.controls!=='object')return false;
    for(const[key,control]of Object.entries(controls)){
      const value=state.controls[key];
      if(control.type==='checkbox'){if(typeof value==='boolean')control.checked=value;}
      else if(typeof value==='string'&&value.length<=4000&&(!(control instanceof HTMLSelectElement)||[...control.options].some(o=>!o.disabled&&o.value===value)))control.value=value;
    }
    selectedMember=state.member || (controls.callerEmployeeId.value===myMember?.id?myMember:null);
    headerFilters.restore(state.columns);return true;
  }

  function readFilters() {
    const values = {};
    for (const [key, control] of Object.entries(controls)) {
      values[key] = control.type === 'checkbox' ? control.checked : control.value.trim();
    }
    const [regionCode, districtCode] = values.district.split(DISTRICT_SEPARATOR);
    delete values.district;
    if (districtCode) Object.assign(values, { regionCode, districtCode });
    if (!values.roundCode) delete values.roundState;
    values.callStatus = statusValue(values.callStatus);
    return {...values,...headerFilters.params()};
  }

  function apply() {
    if(['todayMine','mine'].includes(activeView.key)&&!controls.mine.checked)activeView=mainViews[0];
    if(activeView.key==='todayMine'&&(controls.assignedFrom.value!==today||controls.assignedTo.value!==today))activeView=mainViews.find(view=>view.key==='mine');
    controls.assignedTo.setCustomValidity(controls.assignedFrom.value && controls.assignedTo.value && controls.assignedFrom.value>controls.assignedTo.value?'배정기간 종료일을 확인하세요.':'');
    assigneeButton.textContent = selectedMember?.name || (controls.mine.checked ? myMember?.name || '내 담당자 선택' : '전체 담당자');
    querySummary.textContent = (controls.mine.checked?'내 배정 · ':'')+(controls.assignedFrom.value||'전체')+' ~ '+(controls.assignedTo.value||'전체');
    controls.foundTo.setCustomValidity(controls.foundFrom.value && controls.foundTo.value && controls.foundFrom.value > controls.foundTo.value
      ? '찾기일 종료는 시작과 같거나 이후여야 합니다.' : '');
    if (filterDetails.querySelector(':invalid')) filterDetails.open = true;
    if (!filters.reportValidity()) return;
    rememberView();
    applied = readFilters();
    for (const [view, tab] of viewButtons) {
      const selected = view.filter ? !activeView.mode && controls[view.filter].value === view.value : view === activeView;
      tab.setAttribute('aria-pressed', String(selected));
    }
    page = 1;
    void load();
  }

  function activate(view) {
    if(['todayMine','mine'].includes(view.key) && !myMember){ chooseAssignee(true,()=>activate(view)); return; }
    let restored=false;
    if (view.filter) {
      if (activeView.mode){rememberView();activeView=mainViews[0];restoreView(activeView);}
      controls[view.filter].value = view.value;
    } else {
      rememberView();
      activeView = view;
      restored=restoreView(view);
      if (!restored&&!view.mode) {
        controls.createdFrom.value=controls.assigned.value=controls.manpik.value='';
        const values = typeof view.values === 'function' ? view.values() : view.values || {};
        for (const [key, value] of Object.entries(values)) controls[key].value = value;
      }
    }
    if(!view.mode){
      controls.mine.checked=['todayMine','mine'].includes(view.key);
      if(controls.mine.checked){
        for(const key of ['targetName','introducerName','district','callStatus','callResult','phoneLast4','foundFrom','foundTo','createdFrom','assignedUserId','assigned','manpik','roundCode'])controls[key].value='';
        controls.trash.checked=false;headerFilters.reset();
        selectedMember=myMember;controls.callerEmployeeId.value=myMember.id;
      }
      else if(!restored){selectedMember=null;controls.callerEmployeeId.value='';}
      if(view.key==='todayMine')controls.assignedFrom.value=controls.assignedTo.value=today;
      if(view.key==='mine'&&!restored)[controls.assignedFrom.value,controls.assignedTo.value]=calendarPeriod('week',calendar.weekStart,today);
    }
    for(const control of [controls.assignedFrom,controls.assignedTo])control.dispatchEvent(new Event('input',{bubbles:true}));
    apply();
  }
  function resetFilters(){
    for(const view of mainViews){viewMemories.delete(view.key);ctx.viewState?.set('sheet-view-v2'+view.key,null);}
    activeView=mainViews[0];filters.reset();
    for(const c of Object.values(controls))if(c.type==='checkbox')c.checked=false;else c.value='';
    controls.assignedFrom.value=controls.assignedTo.value=today;controls.sort.value='foundDate';controls.dir.value='desc';controls.roundState.value='has';
    selectedMember=null;headerFilters.reset();
    for(const control of [controls.assignedFrom,controls.assignedTo])control.dispatchEvent(new Event('input',{bubbles:true}));
    apply();
  }

  function viewGroup(title, views, showTitle = true) {
    if (!views.length) return null;
    return h('div', { class: 'calling-sheet-view-group' },
      showTitle ? h('span', { class: 'calling-sheet-view-label', text: title }) : null,
      h('div', { class: 'calling-sheet-view-tabs', role: 'group', 'aria-label': title },
        views.map((view) => {
          const tab = button(view.label, () => activate(view), 'btn small');
          viewButtons.set(view, tab);
          return tab;
        })));
  }

  const basicFields = [['대상자명','targetName'],['구역','district'],['콜링 상태','callStatus']];
  const querySummary=h('small',{class:'muted',role:'status'});
  const assigneeButton=button('전체 담당자',()=>chooseAssignee(false),'btn calling-sheet-assignee-choice');
  assigneeButton.setAttribute('aria-label','콜링 담당자 선택');
  function chooseAssignee(asMe,done){
    const picker=lookup('members',asMe?myMember?.id:controls.callerEmployeeId.value,()=>{},{currentName:asMe?myMember?.name:selectedMember?.name,empty:'전체 담당자'});
    const dialog=h('dialog',{class:'panel calling-sheet-assignee-dialog','aria-label':asMe?'내 담당자 선택':'콜링 담당자 선택',onclose:()=>dialog.remove()},
      h('h3',{text:asMe?'내 담당자 선택':'콜링 담당자 선택'}),picker.search,field('담당자',picker.results),
      h('div',{class:'actions'},button('선택',()=>{const member=picker.match() || (picker.results.value===(asMe?myMember?.id:selectedMember?.id)?asMe?myMember:selectedMember:null);if(asMe&&!member)return;selectedMember=member||null;ctx.viewState?.set('sheet-selected-member',selectedMember);controls.callerEmployeeId.value=member?.id||'';controls.mine.checked=asMe;
        if(asMe){myMember=member;ctx.viewState?.set('sheet-my-member',member);}dialog.close();done?done():apply();},'btn primary'),
        button('전체 담당자',()=>{controls.callerEmployeeId.value='';controls.mine.checked=false;selectedMember=null;dialog.close();apply();}),button('닫기',()=>dialog.close())));
    root.append(dialog);dialog.showModal();picker.term.value=asMe?(ctx.me?.displayName||''):'';picker.term.focus();
  }
  const periodButtons=h('div',{class:'calling-sheet-periods',role:'group','aria-label':'배정기간 빠른 선택'},
    ...[['today','오늘'],['yesterday','어제'],['week','금주'],['all','전체 기간']].map(([kind,label])=>button(label,()=>{[controls.assignedFrom.value,controls.assignedTo.value]=calendarPeriod(kind,calendar.weekStart,today);for(const c of [controls.assignedFrom,controls.assignedTo])c.dispatchEvent(new Event('input',{bubbles:true}));apply();},'btn small')));
  const assignedPeriod=h('fieldset',{class:'calling-sheet-assigned-period'},h('legend',{text:'배정기간'}),h('div',{class:'calling-sheet-date-pair'},field('배정 시작일',controls.assignedFrom),field('배정 종료일',controls.assignedTo)),periodButtons);
  const advancedFields = [
    ['인도자명','introducerName'],['콜링 결과','callResult'],
    ['찾기일 시작', 'foundFrom'], ['찾기일 종료', 'foundTo'], ['등록일 시작', 'createdFrom'],
    ...(accounts.length ? [['콜링 담당 계정', 'assignedUserId']] : []), ['콜링 담당', 'assigned'],
    ['만픽 확정', 'manpik'], ['회차', 'roundCode'], ['회차 담당', 'roundState'], ['연락처 끝 4자리', 'phoneLast4'],
    ['정렬 기준', 'sort'], ['정렬 방향', 'dir'],
  ];
  const filterDetails = h('details', { class: 'calling-sheet-more-filters' },
    h('summary', { text: '상세 조회조건' }), h('div', { class: 'calling-sheet-advanced-fields' },
      field('콜링 담당자',assigneeButton),advancedFields.map(([label, key]) => field(label, controls[key]))));
  const exportResults = opts.canExport ? button('엑셀 내보내기', () => guarded(async () => {
    await ctx.api.download(`${BASE}/export/items.xlsx?${parameters(applied)}`, '콜링시트.xlsx');
  })) : null;
  const filters = h('form', { class: 'panel calling-sheet-filters', novalidate: true,
    onsubmit: (event) => { event.preventDefault(); apply(); } },
    h('div', { class: 'calling-sheet-basic-fields' }, basicFields.map(([label, key]) => field(label, controls[key]))),
    assignedPeriod,filterDetails,controls.callerEmployeeId,controls.mine,
    h('div', { class: 'row calling-sheet-filter-actions' }, h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회'),
      button('초기화', resetFilters),querySummary,
      canDelete ? h('label', { class: 'calling-sheet-trash' }, controls.trash, ' 휴지통만 조회') : null));
  controls.callStatus.addEventListener('change', apply);
  controls.trash.addEventListener('change', apply);
  filters.addEventListener('input',rememberView);filters.addEventListener('change',rememberView);
  const actions = ctx.pageActions || filters.querySelector('.calling-sheet-filter-actions');
  if (exportResults) {
    exportResults.prepend(icon('download'));
    actions.append(exportResults);
  }
  const drafts = new Map();
  const attempts = opts.roundResultsEnabled ? createRoundAttempts({ ctx, opts, root,
    hasDraft: id => drafts.has(id), reload: () => load(undefined, gridPosition()) }) : null;
  let saving = false;
  const saveChanges = button('저장', () => persist(), 'btn primary');
  const discardChanges = button('변경 취소', () => {
    if (drafts.size && !saving && confirmAction('저장하지 않은 변경을 취소하시겠습니까?')) {
      drafts.clear();
      updateActions();
      void load();
    }
  });
  function updateActions() {
    saveChanges.disabled = !drafts.size || saving;
    saveChanges.textContent = saving ? '저장 중…' : drafts.size ? '저장 (' + drafts.size + '건)' : '저장';
    discardChanges.hidden = !drafts.size;
  }
  async function persist() {
    if (saving || !drafts.size) return;
    const scroll = gridPosition();
    saving = true;
    listHost.inert = true;
    updateActions();
    const items = [...drafts.values()].map(({ id, rowVersion, fields, rounds }) => ({
      id, rowVersion, ...fields, ...(rounds.size ? { rounds: [...rounds.values()].map(({ callerName, ...change }) => change) } : {}),
    }));
    try {
      await ctx.api.post(BASE + '/items/batch', { items });
      drafts.clear();
      ctx.toast('콜링시트 변경을 저장했습니다.', 'success');
      await load(undefined, scroll);
    } catch (err) {
      ctx.toast(errorMessage(err), 'error');
    } finally {
      saving = false;
      listHost.inert = false;
      updateActions();
    }
  }
  function draftFor(row) {
    if (saving) return null;
    if (!drafts.has(row.id)) {
      if (drafts.size >= 100) {
        ctx.toast('변경한 100개 행을 먼저 저장하세요.', 'warn');
        return null;
      }
      drafts.set(row.id, { id: row.id, rowVersion: row.rowVersion, fields: {}, rounds: new Map() });
    }
    return drafts.get(row.id);
  }
  function changed(row, draft) {
    if (!Object.keys(draft.fields).length && !draft.rounds.size) drafts.delete(row.id);
    updateActions();
  }
  const register = opts.canWrite ? button('대상자 등록', (event) => {
      editorTrigger = event.currentTarget;
      if (assignmentOnly || attempts) showNewSheet(); else showEditor(null);
    }) : null;
  if (register) {
    register.prepend(icon('plus'));
    updateActions();
  }
  const listOptions = (id, values) => h('datalist', { id }, values.map((value) => h('option', { value })));
  let editorTrigger = null;
  clear(root).append(h('nav', { class: 'panel calling-sheet-views', 'aria-label': '콜링시트 보기' },
    viewGroup('빠른 조회', mainViews, false)),
    filters, editorHost, listHost,
    listOptions('calling-sheet-results', opts.results));
  if (attempts && opts.roundResultsPreview) root.prepend(notice('info', '개발 미리보기 · 가상 데이터 전용입니다. 차수별 결과 입력을 확인할 수 있으며 서버를 종료하면 초기화됩니다.'));

  async function guarded(operation, host = null) {
    try {
      await operation();
    } catch (err) {
      if (host) clear(host).append(notice('error', errorMessage(err)));
      else ctx.toast(errorMessage(err), 'error');
    }
  }

  function gridPosition() {
    const scroll = listHost.querySelector('.calling-sheet-scroll');
    return scroll ? { left: scroll.scrollLeft, top: scroll.scrollTop } : null;
  }

  function keepGridColumn() {
    const scroll = gridPosition();
    return scroll && { ...scroll, top: 0 };
  }

  async function load(focusTarget, scroll) {
    const token = ++request;
    const chart = activeView.mode === 'chart';
    const preserveList = Boolean((focusTarget === 'sort' || focusTarget?.startsWith('filter:')) && !chart && visibleResult);
    const summary = preserveList ? listHost.querySelector('.calling-sheet-list-summary p[role="status"]') : null;
    const previousSummary = summary?.textContent.replace(/ · (정렬|필터 적용) 중…$/, '');
    listHost.querySelector('[data-calling-refresh-error]')?.remove();
    const query = parameters(chart ? applied : { ...applied, page, size: pageSize });
    if (exportResults) exportResults.disabled = true;
    listHost.setAttribute('aria-busy', 'true');
    if (preserveList) {
      if (summary) summary.textContent = previousSummary + (focusTarget==='sort' ? ' · 정렬 중…' : ' · 필터 적용 중…');
    } else {
      visibleResult = null;
      clear(listHost).append(h('div', { role: 'status' }, notice('info', '콜링시트를 조회하고 있습니다.')));
    }
    try {
      const result = await ctx.api.get(`${BASE}/${chart ? 'stats' : 'worksheet'}?${query}`);
      if (token !== request || !root.isConnected) return;
      if (chart) renderStats(result);
      else if (page > 1 && !result.items.length) {
        page = Math.min(page - 1, Math.max(1, Math.ceil(result.total / result.size)));
        await load(focusTarget, scroll);
      } else renderList(result, focusTarget, scroll);
      if (token === request && exportResults) exportResults.disabled = false;
    } catch (err) {
      if (token === request && root.isConnected) {
        const failure = h('div', { class: 'calling-sheet-retry', 'data-calling-refresh-error': '' },
          notice('error', errorMessage(err)), button('다시 조회', () => load(focusTarget, scroll)));
        if (preserveList) {
          if (summary?.isConnected) summary.textContent = previousSummary;
          listHost.prepend(failure);
        } else clear(listHost).append(failure);
      }
    } finally {
      if (token === request) listHost.setAttribute('aria-busy', 'false');
    }
  }

  function renderStats(stats) {
    const byStatus = new Map();
    for (const { key, count } of stats.byStatus) {
      const label = statusLabel(key) || '미기재';
      byStatus.set(label, (byStatus.get(label) || 0) + count);
    }
    const panels = [
      ['콜링 상태', [...byStatus]],
      ['콜링 결과', stats.byResult.map(({ key, count }) => [key || '미기재', count])],
      ['구역', stats.byDistrict.map((d) => [districtName(d), d.count])],
    ];
    clear(listHost).append(h('p', { text: `전체 ${stats.total}건 · 담당 미지정 ${stats.unassigned}건 · 만픽 확정 ${stats.manpik}건` }),
      h('div', { class: 'grid2' }, panels.map(([title, rows]) => {
        const chartRows = rows.map(([label, count]) => ({ label, count }));
        return h('section', { class: 'panel' }, h('h3', { text: title }), table([
          short('label', '항목'), short('count', '건수'),
          { label: '비율', render: ({ count }) => h('progress', { value: count, max: Math.max(1, stats.total), 'aria-label': `전체 ${stats.total}건 중 ${count}건` }) },
        ], chartRows));
      })));
  }

  const primary = [
    { key: 'targetName', label: '대상자', width: 'name', render: (r) => button(r.targetName, (event) => {
      editorTrigger = event.currentTarget;
      void showDetail(r);
    }, 'calling-sheet-target-button') },
    { key: 'phone', label: '연락처', width: 'phone', render: phoneCell },
    attempts ? { key: 'callStatus', label: '콜링 상태', width: 'status', render: r => statusLabel(r.callStatus) } : editable('callStatus', '콜링 상태', 'status', 20),
    attempts ? { key: 'callResult', label: '최신 콜링 결과', width: 'text', render: attempts.resultCell } : editable('callResult', '콜링 결과', 'text', 100),
    { key: 'district', label: '구역', width: 'district', render: districtName },
    short('introducerName', '인도자', 'name'), short('foundDate', '찾기일', 'date'),
    short('applicationRemarks', REMARKS_LABEL, 'long'),
    editable('manpikConfirmedAt', '만픽 확정 날짜', 'date'), editable('manpikInfo', '만픽 정보', 'long', 1000),
    editable('notes', '콜링 특이사항', 'long', 2000),
  ];
  const extra = [
    ...opts.defaultRounds.map(round => ({ key: `round-${round.code}`, label: roundHeading(round), width: 'round', render: row => roundCell(row, round) })),
    short('assignedUserName', '콜링 담당', 'owner'),
    short('sexCode', '성별', 'number'), short('ageText', '나이', 'number'), short('residence', '거주지', 'text'),
    short('preferredPlace', '선호 장소', 'text'),
    { key: 'consultTopic', label: '컨설팅 주제', width: 'long', render: r => r.consultTopic || (r.topicUnavailable ? '신청 원문 확인 불가' : '') },
  ];

  const management=canDelete?[{key:'management',label:'관리',width:'manage',render:r=>h('button',{type:'button',class:r.deleted?'btn small':'btn small danger',text:r.deleted?'복구':'삭제','aria-label':r.targetName+(r.deleted?' 콜링시트 복구':' 콜링시트 삭제'),onclick:event=>void changeDeletion(r,event.currentTarget)})}]:[];

  function editable(key, label, width, max) {
    const date = key === 'manpikConfirmedAt';
    const status = key === 'callStatus';
    const list = key === 'callResult' ? 'calling-sheet-results' : null;
    const display = value => date ? (value || '').slice(0, 10) : (status ? statusLabel(value) : value) || '';
    return { key, label, width, render: row => {
      if (!opts.canWrite || row.deleted) return display(row[key]);
      const controlValue = value => status ? statusValue(value) || 'NEW' : display(value);
      const original = controlValue(row[key]);
      const currentValue = () => {
        const fields = drafts.get(row.id)?.fields;
        if (!fields || !Object.hasOwn(fields, key)) return original;
        return controlValue(fields[key]);
      };
      const control = status ? statusSelect(row[key])
        : date ? input('date') : key === 'notes' ? notesInput() : input('text', { maxlength: max, list, autocomplete: 'off' });
      control.classList.add('calling-sheet-inline-input');
      control.setAttribute('aria-label', row.targetName + ' ' + label);
      control.value = currentValue();
      control.addEventListener(status ? 'change' : 'input', () => {
        const draft = draftFor(row);
        if (!draft) {
          control.value = currentValue();
          return;
        }
        const next = control.value;
        if (next === original) delete draft.fields[key];
        else draft.fields[key] = date && next ? next + 'T00:00:00' : next || null;
        changed(row, draft);
      });
      return control;
    }};
  }

  function roundCell(row, round) {
    const assignment = roundAssignmentCell(row, round);
    return attempts ? attempts.roundCell(row, round, assignment) : assignment;
  }

  function roundAssignmentCell(row, round) {
    const { code } = round;
    const label = roundHeading(round);
    const pickerLabel = `${round.label} 콜링자`;
    const emptyLabel = attempts ? '담당' : '입력';
    const original = row.rounds.find(entry => entry.code === code);
    const draftRound = () => drafts.get(row.id)?.rounds.get(code) || original;
    const draftName = () => displayName(draftRound());
    if (!opts.canWrite || row.deleted) return displayName(original);
    const edit = button(draftName() || emptyLabel, () => {
      if (saving) return;
      const current = draftRound();
      const selected = current?.callerEmployeeId || (displayName(current) ? 'existing' : '');
      const picker = lookup('members', selected, () => {}, { currentName: displayName(current), empty: '미배정' });
      const dialog = h('dialog', { class: 'panel calling-sheet-dialog', 'aria-label': pickerLabel + ' 입력' });
      const dismiss = () => dialog.close();
      const form = h('form', { onsubmit: event => {
        event.preventDefault();
        const value = picker.results.value;
        if (value === 'existing') {
          dismiss();
          return;
        }
        const next = picker.match();
        const draft = draftFor(row);
        if (!draft) return;
        if (value === (original?.callerEmployeeId || (displayName(original) ? 'existing' : ''))) {
          draft.rounds.delete(code);
        } else if (!value || next) {
          draft.rounds.set(code, next ? { code, callerName: next.name, callerEmployeeId: next.id } : { code, remove: true });
        }
        changed(row, draft);
        for (const cell of root.querySelectorAll('[data-calling-round]')) {
          if (cell.dataset.callingRound === code && cell.dataset.callingRow === row.id) {
            cell.textContent = draftName() || emptyLabel;
            cell.title = draftName() || '담당자 선택';
          }
        }
        dismiss();
      } }, h('h3', { text: row.targetName + ' · ' + label }), picker.search, field('조직 명부', picker.results),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn primary', text: '적용' }), button('취소', dismiss)));
      dialog.append(form);
      root.append(dialog);
      dialog.addEventListener('close', () => {
        dialog.remove();
        edit.focus();
      }, { once: true });
      dialog.showModal();
      picker.term.focus();
    }, 'btn small');
    edit.dataset.callingRound = code;
    edit.dataset.callingRow = row.id;
    edit.setAttribute('aria-label', row.targetName + ' ' + pickerLabel);
    edit.title = draftName() || '담당자 선택';
    return edit;
  }

  function renderList(result, focusTarget, scroll) {
    visibleResult = result;
    const columns = [...primary, ...extra,...management];
    const pageCount = Math.max(1, Math.ceil(result.total / result.size));
    const narrowed = Object.entries(applied).some(([key, value]) => key !== 'sort' && key !== 'dir' && Boolean(value));
    const emptyText = applied.trash ? '휴지통에서 조회 조건에 맞는 항목이 없습니다.'
      : narrowed ? '조회 조건에 맞는 콜링시트가 없습니다.' : '콜링시트에 등록된 항목이 없습니다.';
    const first = result.total ? (page - 1) * result.size + 1 : 0;
    const last = result.total ? first + result.items.length - 1 : 0;
    const resultRange = result.total ? ` · ${first}~${last}번째` : '';
    const resultLabel = [activeView === mainViews[0] ? '' : activeView.label,
      applied.callStatus ? statusLabel(applied.callStatus) : '', applied.districtCode ? districtName(applied) : '']
      .filter(Boolean).join(' · ') || mainViews[0].label;
    const sortLabel = `${SORT_LABELS[applied.sort] || applied.sort} ${applied.dir === 'asc' ? '오름차순' : '내림차순'}`;
    const sizeControl = tablePageSizeSelect(pageSizeKey, pageSize, (size) => {
      pageSize = size;
      page = 1;
      void load('size', keepGridColumn());
    });
    const grid = cardView ? sheetCards(result.items, emptyText) : sheetTable(columns, result.items, emptyText, opts.sortKeys, applied, key => {
      const dir = applied.sort === key && applied.dir === 'asc' ? 'desc' : 'asc';
      controls.sort.value = key;
      controls.dir.value = dir;
      applied = { ...applied, sort: key, dir };
      rememberView();
      page = 1;
      void load('sort', gridPosition());
    }, headerFilters);
    grid.id = ctx.programId + '-sheet-rows';
    const presentation = h('div', { class: 'calling-sheet-presentation', role: 'group', 'aria-label': '콜링시트 표시 방식' },
      ...[['표 보기', false, 'table'], ['카드 보기', true, 'cards']].map(([label, cards, key]) => {
        const control = button(label, () => {
          if (cardView === cards || !visibleResult) return;
          cardView = cards;
          ctx.viewState?.set('sheet-card-view',cards);
          renderList(visibleResult, key);
        }, 'btn small');
        control.dataset.presentation = key;
        control.setAttribute('aria-pressed', String(cardView === cards));
        return control;
      }));
    const pager = tablePagination({ page, pages: pageCount, controls: grid.id, label: '콜링시트 목록 페이지',
      onPage: value => { page = value; void load('page', keepGridColumn()); } });
    clear(listHost).append(h('section', { class: 'panel calling-sheet-results', 'aria-label': '콜링시트 결과' },
      h('div', { class: 'list-summary calling-sheet-list-summary' },
        h('div',{},h('div',{class:'table-section-title'},h('h3',{text:resultLabel}),h('span',{class:'table-title-count',role:'status',text:result.total.toLocaleString('ko-KR')+'건'})),
          h('small',{class:'muted',text:`${resultRange.replace(/^ · /,'')} ${sortLabel}`.trim()})),
        h('div', { class: 'row calling-sheet-list-actions' }, presentation, sizeControl)),
      headerFilters.summary(),
      opts.canWrite && !applied.trash ? h('div', { class: 'row calling-sheet-grid-actions' }, saveChanges, discardChanges, register) : null,
      !cardView && result.items.length ? h('p', { class: 'calling-sheet-scroll-hint muted', text: '표를 좌우로 밀면 더 많은 열을 볼 수 있습니다.' }) : null,
      grid, pager,
      narrowed && !result.items.length ? h('div', { class: 'calling-sheet-retry' }, button('조회 조건 초기화', resetFilters)) : null));
    if (scroll && !cardView) requestAnimationFrame(() => {
      if (grid.isConnected) grid.scrollTo(scroll.left, scroll.top);
    });
    if (focusTarget && document.activeElement === document.body) {
      const pageButton = focusTarget === 'page' && !pager.hidden && pager.querySelector('[aria-current="page"]');
      const sortButton = focusTarget === 'sort' && [...grid.querySelectorAll('[data-sort-key]')].find(el => el.dataset.sortKey === applied.sort);
      const viewButton = [...presentation.children].find(el => el.dataset.presentation === focusTarget);
      const filterButton = focusTarget.startsWith('filter:') && [...grid.querySelectorAll('[data-column-filter-key]')].find(el=>el.dataset.columnFilterKey===focusTarget.slice(7));
      (pageButton || sortButton || viewButton || filterButton || sizeControl.querySelector('select')).focus({ preventScroll: true });
    }
  }

  function sheetCards(rows, emptyText) {
    return h('div', { class: 'calling-sheet-cards', 'aria-label': '콜링시트 조회 결과' }, rows.length ? rows.map(row => {
      const editableKeys = ['callStatus', 'callResult', 'notes', 'manpikConfirmedAt', 'manpikInfo'];
      const editableFields = [...primary, ...extra].filter(col => editableKeys.includes(col.key));
      const detailLine = [districtName(row), row.introducerName, row.foundDate].filter(Boolean).join(' · ');
      return h('article', { class: 'calling-sheet-card' },
        h('header', {}, primary[0].render(row), h('span', { class: 'muted', text: detailLine })),
        displayPhone(row) ? h('p', { class: 'calling-sheet-card-phone' }, phoneCell(row)) : null,
        row.applicationRemarks ? readonlyRemarks(row.applicationRemarks) : null,
        h('div', { class: 'calling-sheet-card-fields' }, editableFields.map(col => {
          const value = col.render(row);
          return value instanceof Node && value.matches('input, select, textarea') ? field(col.label, value) : h('div', {},
            h('span', { class: 'field-label', text: col.label }), value instanceof Node ? value : h('span', { text: value || '—' }));
        })),
        h('div', { class: 'calling-sheet-card-rounds' }, opts.defaultRounds.map(round =>
          h('div', {}, h('span', { class: 'field-label', text: roundHeading(round) }), roundCell(row, round) || '—'))),
        management.length?h('footer',{class:'calling-sheet-card-management'},h('span',{class:'field-label',text:'관리'}),management[0].render(row)):null);
    }) : h('p', { class: 'muted', text: emptyText }));
  }

  function closeEditor() {
    editorHost.querySelector('dialog')?.close();
  }

  function openEditor(title, ...body) {
    let dialog = editorHost.querySelector('dialog');
    if (!dialog) {
      const opener = editorTrigger;
      dialog = h('dialog', { class: 'panel calling-sheet-dialog calling-sheet-editor' });
      dialog.addEventListener('cancel', event => {
        if (dialog.querySelector('form[aria-busy="true"]')) event.preventDefault();
      });
      dialog.addEventListener('close', () => {
        dialog.remove();
        if (opener?.isConnected) opener.focus({ preventScroll: true });
        if (editorTrigger === opener) editorTrigger = null;
      }, { once: true });
      editorHost.append(dialog);
    }
    dialog.setAttribute('aria-label', title);
    const heading = h('h3', { text: title, tabindex: '-1' });
    dialog.replaceChildren(heading, ...body.filter(part => part != null));
    if (!dialog.open) dialog.showModal();
    heading.focus({ preventScroll: true });
  }

  async function showDetail(row) {
    const pending = notice('info', '상세 정보를 불러오는 중입니다.');
    openEditor('콜링시트 상세', pending, button('닫기', closeEditor));
    try {
      const r = await ctx.api.get(`${BASE}/items/${row.id}${row.deleted ? '?includeDeleted=true' : ''}`);
      if (!pending.isConnected) return;
      if (attempts) Object.assign(r, { roundResults: row.roundResults, latestAttempt: row.latestAttempt, attemptCount: row.attemptCount });
      if (row.consultTopic && !r.consultTopic) r.consultTopic = row.consultTopic;
      const details = opts.fields.filter(({ key }) => key !== 'regionCode' && key !== 'districtCode')
        .map(({ key, label }) => [label, key === 'callStatus' ? statusLabel(r[key]) : r[key]]);
      details.push([REMARKS_LABEL, r.applicationRemarks ?? row.applicationRemarks]);
      details.push(['구역', districtName(r)], ['연락처', displayPhone(row)], ['등록일', r.createdAt], ['수정일', r.updatedAt]);
      const historicalRounds = r.rounds.filter(entry => !roundOptions.some(option => option.code === entry.code));
      openEditor(`${r.targetName} 상세`, h('dl', { class: 'grid2' }, details.map(([label, value]) => h('div', {},
        h('dt', { class: 'field-label', text: label }), h('dd', { text: value || '—' })))),
      h('div', { class: 'calling-sheet-card-rounds' }, roundOptions.map(round =>
        h('div', {}, h('span', { class: 'field-label', text: roundHeading(round) }), roundCell(r, round) || '—'))),
      historicalRounds.length ? table([short('label', '이전 회차'), { label: '콜링자', render: displayName }], historicalRounds) : null,
      attempts ? button('전체 콜링 이력 보기', event => attempts.history(r, event.currentTarget)) : null,
      h('div', { class: 'row' },
        opts.canWrite && !r.deleted ? button('상세 수정', () => {
          if (drafts.has(r.id)) {
            closeEditor();
            ctx.toast('이 행의 표 변경을 먼저 저장하세요.', 'warn');
          } else if (assignmentOnly || attempts) showAssignments(r);
          else showEditor(r);
        }, 'btn primary') : null,
        canDelete ? button(r.deleted ? '복구' : '삭제', event => void changeDeletion(r,event.currentTarget,true), r.deleted ? 'btn' : 'btn danger') : null,
        button('닫기', closeEditor)));
    } catch (err) {
      if (pending.isConnected) pending.replaceWith(h('div', {}, notice('error', errorMessage(err)), button('다시 조회', () => showDetail(row))));
    }
  }

  async function changeDeletion(row,trigger,inDetail=false) {
    if(!canDelete || deletionPending.has(row.id))return;
    if(drafts.has(row.id)) {ctx.toast('이 행의 수정 내용을 먼저 저장하거나 되돌린 뒤 삭제해 주세요.','warn');return;}
    const restore=Boolean(row.deleted);
    if(!confirmAction(restore?`${row.targetName} 콜링시트를 복구하시겠습니까?`:
      `${row.targetName} 콜링시트를 휴지통으로 이동하시겠습니까? 원신청서·대상자·콜링 이력은 보관되며, 휴지통에서 복구할 수 있습니다.`))return;
    deletionPending.add(row.id);trigger.disabled=true;
    try{
      const version='?rowVersion='+encodeURIComponent(row.rowVersion);
      if(restore)await ctx.api.post(`${BASE}/items/${encodeURIComponent(row.id)}/undelete${version}`);
      else await ctx.api.del(`${BASE}/items/${encodeURIComponent(row.id)}${version}`);
      if(inDetail)closeEditor();
      ctx.toast(restore?'콜링시트를 복구했습니다.':'콜링시트를 휴지통으로 이동했습니다.','success');
      await load();
    }catch(error){
      ctx.toast(errorMessage(error),'error');
      if(error.status===409){
        if(inDetail)closeEditor();
        await load();
      }
    }
    finally{deletionPending.delete(row.id);if(trigger.isConnected)trigger.disabled=false;}
  }

  function assignmentForm(title, fields, save) {
    const messages = h('div', { role: 'status', tabindex: '-1' });
    const submit = h('button', { type: 'submit', class: 'btn primary', text: '저장' });
    const cancel = button('취소', closeEditor);
    const form = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const enabled = [...form.querySelectorAll('select, input, textarea, button')].filter(control => !control.disabled);
      enabled.forEach(control => { control.disabled = true; });
      submit.textContent = '저장 중…';
      messages.textContent = '콜링시트를 저장하고 있습니다.';
      form.setAttribute('aria-busy', 'true');
      try {
        await save();
      } catch (err) {
        clear(messages).append(notice('error', errorMessage(err)));
        messages.focus();
        return;
      } finally {
        form.removeAttribute('aria-busy');
        enabled.forEach(control => { control.disabled = false; });
        submit.textContent = '저장';
      }
      if (form.isConnected) closeEditor();
      ctx.toast('콜링시트를 저장했습니다.', 'success');
      await load();
    } }, messages, h('div', { class: 'grid2' }, fields),
    h('div', { class: 'row' }, submit, cancel));
    openEditor(title, form);
  }

  function showNewSheet() {
    const name = input('text', { maxlength: 100, required: true });
    const status = statusSelect();
    const phone = input('tel', { maxlength: 40, autocomplete: 'off', disabled: !opts.contactKeyAvailable });
    const district = choice(districts, opts.unassignedAllowed ? '미지정' : '구역 선택');
    district.required = !opts.unassignedAllowed;
    const introducer = input('text', { maxlength: 100 });
    const found = input('date');
    const topic = input('text', { maxlength: 200 });
    const confirmed = input('date');
    const info = input('text', { maxlength: 1000 });
    const notes = notesInput();
    assignmentForm('콜링시트 신규 등록', [
      field('대상자명', name), field('구역', district), field('콜링 상태', status),
      field('연락처', phone, opts.contactKeyAvailable ? '' : '암호화 키를 사용할 수 없습니다.'),
      field('인도자', introducer), field('찾기일', found), field('컨설팅 주제', topic),
      field('만픽 확정 날짜', confirmed), field('만픽 정보', info), field('콜링 특이사항', notes),
    ], async () => {
      const [regionCode, districtCode] = district.value.split(DISTRICT_SEPARATOR);
      const body = {
        targetName: name.value.trim(), regionCode: regionCode || null, districtCode: districtCode || null,
        callStatus: status.value,
        introducerName: introducer.value.trim(), foundDate: found.value || null, consultTopic: topic.value.trim(),
        manpikConfirmedAt: confirmed.value ? confirmed.value + 'T00:00:00' : null,
        manpikInfo: info.value, notes: notes.value,
      };
      if (phone.value.trim()) body.phone = phone.value.trim();
      await ctx.api.post(BASE + '/items', body);
      phone.value = '';
    });
  }

  function showAssignments(row) {
    const owner = accountChoices(row.assignedUserId, '미배정');
    const status = statusSelect(row.callStatus);
    const result = input('text', { maxlength: 100, list: 'calling-sheet-results', value: row.callResult || '' });
    const notes = notesInput(row.notes || '');
    const confirmed = input('date', { value: (row.manpikConfirmedAt || '').slice(0, 10) });
    const info = input('text', { maxlength: 1000, value: row.manpikInfo || '' });
    assignmentForm(`${row.targetName} 상세 수정`, [...(attempts ? [] : [field('콜링 상태', status), field('콜링 결과', result)]),
      field('콜링 담당', owner), readonlyRemarks(row.applicationRemarks), field('콜링 특이사항', notes),
      field('만픽 확정 날짜', confirmed), field('만픽 정보', info)], async () => {
      const patch = { rowVersion: row.rowVersion };
      if (owner.value !== (row.assignedUserId || '')) patch.assignedUserId = owner.value || null;
      if (!attempts && status.value !== (statusValue(row.callStatus) || 'NEW')) patch.callStatus = status.value;
      if (!attempts && result.value !== (row.callResult || '')) patch.callResult = result.value;
      if (notes.value !== (row.notes || '')) patch.notes = notes.value;
      if (confirmed.value !== (row.manpikConfirmedAt || '').slice(0, 10)) {
        patch.manpikConfirmedAt = confirmed.value ? confirmed.value + 'T00:00:00' : null;
      }
      if (info.value !== (row.manpikInfo || '')) patch.manpikInfo = info.value;
      await ctx.api.patch(`${BASE}/items/${row.id}`, patch);
    });
  }

  function lookup(endpoint, current, setName, { currentName, empty = '미연결' } = {}) {
    const term = input('search', { maxlength: 100, placeholder: '이름 검색', 'aria-label': '이름 검색' });
    const results = choice([], empty);
    const status = h('div', { role: 'status' });
    let matches = new Map();
    let token = 0;
    const label = r => `${r.name} · ${districtName(r)} · ${r.code || '#' + r.id}`;
    function setChoices(rows, value) {
      const selected = matches.get(value);
      matches = new Map(rows.map((r) => [r.id, r]));
      const choices = rows.map(r => [r.id, label(r)]);
      if (value && !matches.has(value)) {
        if (selected) matches.set(value, selected);
        choices.unshift([value, selected ? label(selected) : currentName || `기존 연결 #${value}`]);
      }
      results.replaceChildren(...choice(choices, empty, value).children);
      results.value = value || '';
    }
    setChoices([], current);
    const search = async () => {
      const sequence = ++token;
      try {
        const rows = await ctx.api.get(`${BASE}/${endpoint}?${parameters({ q: term.value, limit: 30 })}`);
        if (sequence !== token || !results.isConnected) return;
        setChoices(rows, results.value);
        status.textContent = rows.length ? `${rows.length}건` : '일치하는 자료가 없습니다.';
      } catch (err) {
        if (sequence === token) clear(status).append(notice('error', errorMessage(err)));
      }
    };
    term.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); void search(); }
    });
    results.addEventListener('change', () => {
      const item = matches.get(results.value);
      if (item) setName(item.name);
    });
    return { term, results, match: () => matches.get(results.value),
      search: h('div', { class: 'calling-sheet-person-search' }, term, button('찾기', search, 'btn'), status) };
  }

  function showEditor(record) {
    const editing = record != null;
    const previous = record || {};
    const messages = h('div', { role: 'status' });
    const excluded = new Set(['targetId', 'introducerId', 'regionCode', 'districtCode', 'assignedUserId']);
    const fields = new Map();
    for (const { key, kind, max } of opts.fields.filter(({ key }) => !excluded.has(key))) {
      const value = previous[key] ?? '';
      fields.set(key, key === 'callStatus' ? statusSelect(value)
        : kind === 'TEXT' ? h('textarea', { rows: 3, maxlength: max, text: value })
        : input({ DATE: 'date', DATETIME: 'datetime-local' }[kind] || 'text', {
          value, maxlength: max, step: kind === 'DATETIME' ? 1 : null, required: key === 'targetName',
          list: key === 'callResult' ? 'calling-sheet-results' : null,
        }));
    }
    const target = lookup('targets', previous.targetId, (name) => {
      if (!fields.get('targetName').value.trim()) fields.get('targetName').value = name;
    });
    const introducer = lookup('members', previous.introducerId, (name) => {
      if (!fields.get('introducerName').value.trim()) fields.get('introducerName').value = name;
    });
    const district = choice(districts, opts.unassignedAllowed ? '미지정' : '구역 선택',
      previous.districtCode ? pair(previous.regionCode, previous.districtCode) : '');
    district.required = !opts.unassignedAllowed;
    const assignee = accountChoices(previous.assignedUserId);
    assignee.addEventListener('change', () => {
      if (assignee.value && !fields.get('assignedUserName').value.trim()) {
        fields.get('assignedUserName').value = accounts.find(([id]) => id === assignee.value)?.[1] || '';
      }
    });
    const phone = input('tel', { maxlength: 40, autocomplete: 'off', disabled: !opts.contactKeyAvailable });
    const erasePhone = input('checkbox');
    erasePhone.addEventListener('change', () => { phone.disabled = erasePhone.checked || !opts.contactKeyAvailable; });
    const roundHost = h('div');
    const roundEditors = new Map();
    const oldRounds = new Map((previous.rounds || []).map((r) => [r.code, r]));
    for (const round of roundOptions) {
      const old = oldRounds.get(round.code);
      const current = old?.callerEmployeeId || (displayName(old) ? 'existing' : '');
      const picker = lookup('members', current, () => {}, { currentName: displayName(old), empty: '미배정' });
      roundEditors.set(round.code, { picker, current });
      roundHost.append(h('fieldset', {}, h('legend', { text: roundHeading(round) }),
        picker.search, field('조직 명부', picker.results)));
    }
    const submit = h('button', { type: 'submit', class: 'btn primary', text: '저장' });
    const form = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      submit.disabled = true;
      clear(messages);
      await guarded(async () => {
        const [regionCode, districtCode] = district.value.split(DISTRICT_SEPARATOR);
        const body = {
          ...Object.fromEntries(Array.from(fields, ([key, control]) =>
            [key, named(control.value)])),
          regionCode: regionCode || null, districtCode: districtCode || null,
          targetId: target.results.value || null, introducerId: introducer.results.value || null,
          assignedUserId: assignee.value || null,
        };
        if (editing) {
          for (const key of Object.keys(body)) {
            const original = key === 'callStatus' ? statusValue(previous[key]) || 'NEW' : previous[key] || null;
            if (original === body[key]) delete body[key];
          }
          body.rowVersion = record.rowVersion;
        }
        if (erasePhone.checked) body.phone = null;
        else if (phone.value.trim()) body.phone = phone.value.trim();
        const rounds = [];
        for (const [code, { picker, current }] of roundEditors) {
          if (picker.results.value !== current) {
            const member = picker.match();
            rounds.push(member ? { code, callerEmployeeId: member.id } : { code, remove: true });
          }
        }
        if (rounds.length) body.rounds = rounds;
        if (editing) await ctx.api.patch(`${BASE}/items/${record.id}`, body);
        else await ctx.api.post(`${BASE}/items`, body);
        phone.value = '';
        closeEditor();
        ctx.toast('저장했습니다.', 'success');
        if (applied.trash){controls.trash.checked=false;apply();}
        else await load();
      }, messages);
      submit.disabled = false;
    } }, messages,
    h('div', { class: 'grid2' },
      field('구역', district), ...opts.fields.filter(({ key }) => fields.has(key)).map(({ key, label }) => field(label, fields.get(key))),
      editing ? readonlyRemarks(previous.applicationRemarks) : null,
      field('콜링 담당 계정 연결', assignee),
      field('새 연락처', phone, opts.contactKeyAvailable ? (displayPhone(previous) || '암호화해 저장합니다.') : '연락처 암호화 키가 필요합니다.'),
      editing && previous.hasPhone ? field('저장한 연락처 삭제', erasePhone) : null),
    h('details', {}, h('summary', { text: '대상자·인도자 연결' }),
      h('div', { class: 'grid2' }, target.search, field('대상자 선택', target.results), introducer.search, field('인도자 선택', introducer.results))),
    h('details', {}, h('summary', { text: '회차별 콜링자' }), roundHost),
    h('div', { class: 'row' }, submit, button('취소', () => { phone.value = ''; closeEditor(); })));
    openEditor(editing ? '콜링시트 수정' : '콜링시트 대상자 등록', form);
  }

  if(!storedQuery||typeof storedQuery!=='object'||Array.isArray(storedQuery)){const values=typeof activeView.values==='function'?activeView.values():activeView.values||{};for(const[key,value]of Object.entries(values))controls[key].value=value;}
  apply();
}
