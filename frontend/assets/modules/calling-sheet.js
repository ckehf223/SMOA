import { clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod } from './report-view.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { preserveScrollDuring, preserveScrollPosition } from '../js/scroll-position.js';
import { createRoundAttempts } from './calling-sheet-attempts.js';
import { createColumnFilters } from './calling-sheet-filters.js';
import { openMemberPicker, useMemberPickerStyles } from './member-picker.js';
import { createCallingMobile } from './calling-sheet-mobile.js';
import { ROUND_CODES, roundDone } from './calling-distribute-model.js';
import { rowMenuButton, duplicateValues } from './calling-row-menu.js';
import { migrateRowMenuLayout, appendManagementColumn, createNotionState, loadNotionViewLibrary, moveManagementLast, notionColumnsFor, notionViews, notionColor, withSheetManagement } from './calling-notion-views.js';
import { createNotionToolbar } from './calling-notion-toolbar.js';
import { createResultOptions, createResultSelect, fixedResultSelect } from './calling-result-select.js';
import { showCallingPopover } from './calling-popover.js';
import { callingSheetApiBase } from './calling-sheet-api.js';
import { flattenNoteInput, inlineSheetNotes } from './calling-sheet-state.js';
import { createNotionEditors, createNotionPropertySelect, notionEditableFields } from './calling-notion-editors.js';
import { createNotionAutosave, replaceWorksheetRow, callsChanged } from './calling-notion-autosave.js';
import { createSaveStatus } from './calling-autosave-status.js';

const REMARKS_LABEL = '비고';
const PIN_STORAGE_KEY = 'smoa.calling-sheet.pin-through.v1';
const LAYOUT_STORAGE_KEY = 'smoa.calling-sheet.layout.v1';
const DENSITY_STORAGE_KEY = 'smoa.calling-sheet.density.v1';
const NOTION_COLUMN_KEYS = ['callStatus','foundDate','callResult','history','targetName','phone','introducerName','district',
  'sexCode','ageText','residence','preferredPlace','notes','consultTopic','manpikConfirmedAt','manpikInfo',
  'round-1','round-2','round-3','round-4','round-5'];
const SORT_LABELS = {
  id: '번호', foundDate: '찾기일', callStatus: '콜링 상태', callResult: '콜링 결과', targetName: '대상자',
  introducerName: '인도자', district: '구역',
  manpikConfirmedAt: '만픽 확정 날짜', createdAt: '등록일', updatedAt: '수정일',
};
const DISTRICT_SEPARATOR = '\u001f';
const STATUSES = [['NEW', '신규'], ['1차', '1차'], ['2차', '2차'], ['3차', '3차'], ['4차', '4차'], ['5차', '5차'], ['당일콜링', '당일콜링']];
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
const notesInput = (value = '') => h('textarea', { class: 'calling-sheet-notes-input', rows: 2, maxlength: 2000,
  value: inlineSheetNotes(value), oninput: flattenNoteInput });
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
  const head = h('thead', {}, h('tr', {}, columns.map(({ key, label, width, pixels, action }) => {
    const active = applied.sort === key && key;
    const header = h('th', { scope: 'col', 'data-grid-column-key': key, tabindex: action && key!=='rowMenu' ? 0 : null,
      'aria-label':key==='rowMenu' ? '행 메뉴' : null,
      'data-width': width, 'data-calling-target': key === 'targetName' ? '' : null, 'data-grid-no-sort': action,
      'aria-sort': active ? (applied.dir === 'desc' ? 'descending' : 'ascending') : null },
      h('div', { class:'calling-sheet-column-head' },
        !action && sortKeys.includes(key) ? h('button', { type: 'button', class: 'grid-sort-button', 'data-sort-key': key,
          text: label, title:label, 'aria-label': label + ' 정렬', onclick: () => sort(key) }) : h('span',{text:label,title:label}),
        !action && headerFilters.button(key,label)));
    if (pixels) header.style.setProperty('--grid-default-width', String(pixels));
    return header;
  })));
  const body = h('tbody');
  for (const row of rows) {
    body.append(h('tr', { 'data-sheet-row-id':row.id }, columns.map(({ key, label, render, width }, index) => {
      const value = render ? render(row) : row[key];
      return h(key === 'targetName' ? 'th' : 'td', { scope: key === 'targetName' ? 'row' : null,
        'data-label': label, 'data-width': width, 'data-calling-target': key === 'targetName' ? '' : null }, value == null || value === ''
        ? h('span', { class: 'muted', text: '—' }) : h('div', { class: 'calling-sheet-cell' }, value));
    })));
  }
  if (!rows.length) body.append(h('tr', {}, h('td', {
    colspan: columns.length, class: 'calling-sheet-empty muted', text: emptyText,
  })));
  return h('div', { class: 'calling-sheet-scroll', role: 'region', 'data-table-paging': 'external', 'data-table-key': 'calling-sheet-grid-v6',
    'aria-label': '콜링시트 조회 결과', tabindex: 0 },
  h('table', { class: 'data calling-sheet-grid', 'data-grid-fill': true }, head, body));
}

/**
 * 다른 메뉴가 같은 화면을 쓸 때만 넘기는 선택 사항(콜링시트는 쓰지 않는다).
 * onWorksheet: 조회 조건·건수·현재 페이지 행을 받는다. selection: {has(id), set(rows, checked)}로 행 선택 칸을 붙인다.
 * allowCreate: false면 새로 만들기 버튼을 두지 않는다.
 */
export function loadSheetSettings(ctx, notion) {
  const base = callingSheetApiBase(ctx.programId);
  return Promise.all([
    ctx.api.get(base + '/options'),
    ctx.api.get('/api/auth/calendar').catch(() => ({})),
    notion ? loadNotionViewLibrary({ api:ctx.api, columnKeys:NOTION_COLUMN_KEYS, endpoint:base + '/notion/views' }) : null,
  ]);
}

export async function mount(ctx, { notion = false, initialSettings = null, onWorksheet = null, onRoundsSaved = null, selection = null, allowCreate = true, allowExport = true, refreshHost = null } = {}) {
  const BASE=callingSheetApiBase(ctx.programId);
  const root = ctx.container;
  const showSheetPopup = notion ? showCallingPopover : undefined;
  root.classList.add('calling-sheet-module');
  root.classList.toggle('calling-sheet-notion', notion);
  const preference = ctx.programId === 'callingAssign' ? 'smoa.calling-assign' : 'smoa.calling-sheet-notion';
  const pinStorageKey = notion ? preference + '.pin-through.v1' : PIN_STORAGE_KEY;
  const layoutStorageKey = notion ? preference + '.layout.v1' : LAYOUT_STORAGE_KEY;
  const densityStorageKey = notion ? preference + '.density.v1' : DENSITY_STORAGE_KEY;
  if (!document.querySelector('link[href="/assets/css/calling-sheet.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/calling-sheet.css' }));
  }
  root.append(notice('info', '콜링시트 설정을 불러오는 중입니다.'));
  const [opts,calendar,viewLibrary] = initialSettings ?? await loadSheetSettings(ctx, notion);
  const resultOptions = await createResultOptions({api:ctx.api,codes:opts.resultCodes,base:BASE+'/notion/result-options',
    colors:notion ? opts.resultColors : null,root,signal:ctx.signal});
  const resultControl = (value, label, required = false, gridCell = false) => notion
    ? createResultSelect({root,store:resultOptions,value,label,required,gridCell})
    : fixedResultSelect(resultOptions,value,label,required);
  opts.sortKeys = opts.sortKeys.filter(key => key !== 'assignedUserName');
  opts.fields = opts.fields.filter(({key}) => key !== 'assignedUserId' && key !== 'assignedUserName');
  const sameDayFirst = rounds => [...rounds].sort((a,b) => Number(b.code === '001') - Number(a.code === '001'));
  opts.defaultRounds = sameDayFirst(opts.defaultRounds);
  if (opts.rounds) opts.rounds = sameDayFirst(opts.rounds);
  const today = opts.today || dayInKorea();
  function pinKey(view) {
    return notion && view.key !== 'all' ? pinStorageKey + '.' + encodeURIComponent(view.key) : pinStorageKey;
  }
  function savedPin(view) {
    let value = notion ? '' : 'callResult';
    try { value = localStorage.getItem(pinKey(view)) ?? value; } catch {}
    return value === 'round-6' ? 'round-001' : value;
  }
  const narrowScreen = window.matchMedia('(max-width: 760px)');
  let layoutPreference = notion ? 'table' : 'auto', density = notion || narrowScreen.matches ? 'compact' : 'normal';
  try {
    const savedLayout = localStorage.getItem(layoutStorageKey);
    if (['auto', 'summary', 'table'].includes(savedLayout)) layoutPreference = savedLayout;
    const savedDensity = localStorage.getItem(densityStorageKey);
    if (['normal', 'compact'].includes(savedDensity)) density = savedDensity;
  } catch {}
  const summaryLayout = () => layoutPreference === 'summary' || (layoutPreference === 'auto' && narrowScreen.matches);
  let lastSummaryLayout = summaryLayout(), lastNarrowScreen = narrowScreen.matches;
  root.dataset.callingDensity = density;
  let selectedMember = ctx.viewState?.get('sheet-selected-member', null);
  let recentCallers = ctx.viewState?.get('sheet-recent-callers-v1', []) || [];
  recentCallers = Array.isArray(recentCallers) ? [...new Set(recentCallers.filter(id => typeof id === 'string'))].slice(0, 5) : [];
  function rememberCallers(rows) {
    for (const row of rows) {
      const id = row.callerEmployeeId;
      if (!id || row.remove) continue;
      recentCallers = [String(id), ...recentCallers.filter(value => value !== String(id))].slice(0, 5);
    }
    ctx.viewState?.set('sheet-recent-callers-v1', recentCallers);
  }
  if (!root.isConnected) return;
  root.classList.toggle('calling-sheet-round-preview', opts.roundResultsEnabled === true);
  const assignmentOnly = opts.assignmentOnly === true;
  const canDelete = opts.canDelete === true || (opts.canDelete == null && opts.canWrite && !assignmentOnly);
  const sheetTrash = notion && canDelete;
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
  const listHost = h('div', notion ? { id: `${ctx.programId}-sheet-panel`, role: 'tabpanel', 'aria-label': '콜링시트 보기 결과' } : {});
  const notionViewsHost = notion ? h('div', {class:'notion-view-host'}) : null;
  const editorHost = h('div', {class:'calling-sheet-editor-host'});
  const viewButtons = new Map();
  const controls = {
    ...(notion && { rules: input('hidden',{maxlength:12000}), sortBy: input('hidden',{maxlength:2000}) }),
    ...(notion && { q: input('search', { maxlength: 100, placeholder: '검색어 입력…', autocomplete: 'off',
      'aria-label': '데이터베이스 검색', title: '대상자, 연락처 끝 4자리, 인도자, 콜링자, 결과, 특이사항 등 검색' }) }),
    targetName: input('search', { placeholder: '대상자 이름', maxlength: 100 }),
    introducerName: input('search',{placeholder:'인도자 이름',maxlength:100}),
    callerEmployeeId: input('text',{hidden:true}),
    district: choice(districts, '전체'),
    callStatus: choice([...STATUSES, ...otherStatuses], '전체'),
    callResult: input('text', { maxlength: 100, autocomplete: 'off', placeholder: '결과 내용 일부로 검색' }),
    foundFrom: input('date', { value: notion ? '' : today }), foundTo: input('date', { value: notion ? '' : today }), createdFrom: input('date'),
    manpik: choice([['any', '있음'], ['none', '없음']], '전체'),
    roundCode: choice(roundOptions.map(({ code, label }) => [code, roundHeading({ code, label })]), '전체'),
    roundState: select([['has', '담당 있음'], ['none', '담당 없음']], 'has'),
    phoneLast4: input('text', { inputmode: 'numeric', maxlength: 4, pattern: '[0-9]{4}', autocomplete: 'off' }),
    sort: select(opts.sortKeys.map((key) => [key, SORT_LABELS[key] || key]), 'foundDate'),
    dir: select([['desc', '내림차순'], ['asc', '오름차순']], 'desc'),
    trash: input('checkbox'),
  };

  const mineView = { key: 'mine', label: '내 콜링' };
  const notionRounds = Array.from({ length: 5 }, (_, index) => ({
    ...(roundOptions.find(round => round.code === String(index + 1)) || { code: String(index + 1) }), label: `${index + 1}차`,
  }));
  const mainViews = notion ? notionViews(districts) : [
    { key: 'all', label: '전체 콜링' }, mineView,
  ];
  const builtinViews = [...mainViews];
  if (viewLibrary) mainViews.push(...viewLibrary.list());
  const columnLayouts = ctx.viewState?.get('notion-column-layouts-v1', {}) || {};
  if (notion) for (const view of builtinViews) {
    const layout = columnLayouts[view.key];
    const keys = Array.isArray(layout) ? layout : layout?.columnLayout;
    if (Array.isArray(keys) && keys.length && keys.every(key => NOTION_COLUMN_KEYS.includes(key))) {
      view.columnLayout = [...new Set(keys)];
      if (layout.columnLayoutVersion === 2) view.columnLayoutVersion = 2;
    }
  }

  let activeView = mainViews.find(view => view.key === ctx.viewState?.get('sheet-activev3', 'all')) || mainViews[0];
  let pinThrough = savedPin(activeView);
  const previousQuery = ctx.viewState?.get('sheet-queryv3-found', {});
  if (previousQuery?.roundCode === '6') ctx.viewState.set('sheet-queryv3-found', { ...previousQuery, roundCode:'001' });
  const remembered=notion ? null : ctx.viewState?.bind('sheet-queryv3-found',controls);
  let visibleResult;
  let page = 1;
  const pageSizeKey = ctx.programId + '.items';
  let pageSize = readTablePageSize(pageSizeKey, narrowScreen.matches ? 10 : 25);
  let request = 0;
  let listRequest;
  ctx.signal?.addEventListener('abort', () => { ++request; listRequest?.abort(); }, { once:true });
  let applied = {};
  const savedColumns = Object.fromEntries(Object.entries(ctx.viewState?.get('sheet-columns',{}) || {})
    .filter(([key]) => key !== 'assignedUserName'));
  if (savedColumns['round-6']) {
    savedColumns['round-001'] ??= savedColumns['round-6'];
    delete savedColumns['round-6'];
  }
  const headerFilters=createColumnFilters({ctx,root,getQuery:()=>applied,initial:savedColumns,notion,
    defaultSearch:key=>activeView.key==='unassigned' && key==='district' ? '미지정' : '',
    labelValue:(key,value)=>!value ? '(빈칸)' : key==='district' ? districtNames.get(value)||value.replace(DISTRICT_SEPARATOR,' · ')
      : key==='callStatus' ? (notion && statusValue(value)==='NEW' ? '0차' : statusLabel(value)) : key==='phone' ? '끝 '+value : value,
    onChange:key=>{
      delete applied.columns;
      applied=notion ? readFilters() : {...applied,...headerFilters.params()};page=1;
      rememberView();
      void load(key?'filter:'+key:undefined,keepGridColumn());
    }});

  const notionState = notion ? createNotionState(ctx.viewState, controls, headerFilters) : null;
  if (notion) selectedMember = notionState.restore(activeView);
  let notionToolbar;
  function rememberView(){
    if (notion) {
      ctx.viewState?.set('sheet-activev3', activeView.key);
      notionState.capture(activeView, selectedMember);
      notionToolbar.refresh();
      return;
    }
    ctx.viewState?.set('sheet-selected-member',selectedMember);
    remembered?.capture();ctx.viewState?.set('sheet-activev3',activeView.key);ctx.viewState?.set('sheet-columns',headerFilters.snapshot());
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
    return {...values,...headerFilters.params(),...(notion && { notion:true })};
  }

  function apply({ keepScroll = true, resume = false } = {}) {
    if (notion && !canDelete) controls.trash.checked = false;
    controls.callerEmployeeId.value = notion || activeView.key === 'mine' ? selectedMember?.id || '' : '';
    assigneePicker.setSelected(activeView.key === 'mine' ? selectedMember : null);
    const from=controls.foundFrom.value, to=controls.foundTo.value;
    querySummary.textContent = (activeView.key === 'mine' ? (selectedMember?.name || '콜링자 선택 필요') + ' · ' : '')
      + '찾기일 · ' + (from && from === to ? from : (from || '전체') + ' ~ ' + (to || '전체'));
    const shortDay = value => value.slice(5).replace('-', '.');
    mobileQuerySummary.textContent = (activeView.key === 'mine' ? (selectedMember?.name || '콜링자 선택 필요') + ' · ' : '')
      + (!from && !to ? '찾기일 전체' : from === to ? shortDay(from) + ' 찾기' : (from ? shortDay(from) : '전체') + ' ~ ' + (to ? shortDay(to) : '전체') + ' 찾기');
    mobileQuerySummary.title = querySummary.textContent;
    controls.foundTo.setCustomValidity(controls.foundFrom.value && controls.foundTo.value && controls.foundFrom.value > controls.foundTo.value
      ? '찾기일 종료는 시작과 같거나 이후여야 합니다.' : '');
    if (filters.querySelector(':invalid')) setFilterExpanded(true);
    if (filterDetails.querySelector(':invalid')) filterDetails.open = true;
    if (!filters.reportValidity()) return;
    if (notion && parameters(readFilters()).toString().length > 6000) {
      ctx.toast('필터 조건이 너무 깁니다. 조건이나 선택한 값을 줄여 주세요.', 'warn');
      return;
    }
    rememberView();
    applied = readFilters();
    for (const [view, tab] of viewButtons) {
      const selected = view.filter ? !activeView.mode && controls[view.filter].value === view.value : view === activeView;
      tab.setAttribute('aria-pressed', String(selected));
      if (notion) {
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected || activeView.key === 'mine' && view === mainViews[0] ? 0 : -1;
      }
    }
    page = resume ? ctx.viewState?.page?.() || 1 : 1;
    if (activeView.key === 'mine' && !selectedMember?.id) {
      setFilterExpanded(true);
      ++request;
      listRequest?.abort();
      visibleResult = null;
      if (exportControls) exportControls.inert = true;
      clear(listHost).append(notice('info', '콜링자를 선택하면 해당 콜링 내역을 조회합니다.'));
      return;
    }
    return load(undefined, undefined, false, keepScroll);
  }

  function activate(view) {
    if (view.key === 'mine' && !selectedMember?.id) { assigneeButton.click(); return; }
    if (notion) {
      selectedMember = notionState.restore(view);
      pinThrough = savedPin(view);
      viewButtons.get(view)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    activeView = view;
    apply({ keepScroll: false });
  }
  function resetFilters(){
    if (notion) {
      selectedMember = notionState.restore(activeView, true);
      apply();
      return;
    }
    activeView=mainViews[0];filters.reset();
    for(const c of Object.values(controls))if(c.type==='checkbox')c.checked=false;else c.value='';
    controls.foundFrom.value=controls.foundTo.value=notion?'':today;controls.sort.value='foundDate';controls.dir.value='desc';controls.roundState.value='has';
    selectedMember=null;headerFilters.reset();
    for(const control of [controls.foundFrom,controls.foundTo])control.dispatchEvent(new Event('input',{bubbles:true}));
    apply();
  }

  function viewGroup(title, views, showTitle = true) {
    if (!views.length) return null;
    return h('div', { class: 'calling-sheet-view-group' },
      showTitle ? h('span', { class: 'calling-sheet-view-label', text: title }) : null,
      h('div', { class: 'calling-sheet-view-tabs', role: notion ? 'tablist' : 'group', 'aria-label': title },
        views.map((view) => {
          const tab = button(view.label, () => activate(view), 'btn small');
          if (notion) {
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-controls', listHost.id);
            tab.prepend(icon('databaseTable'));
            tab.addEventListener('keydown', event => {
              const index = views.indexOf(view);
              const next = event.key === 'ArrowRight' ? (index + 1) % views.length
                : event.key === 'ArrowLeft' ? (index + views.length - 1) % views.length
                  : event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : null;
              if (next == null) return;
              event.preventDefault();
              const target = viewButtons.get(views[next]);
              target.focus();
              target.click();
              target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
          }
          viewButtons.set(view, tab);
          return tab;
        })));
  }

  const basicFields = [['대상자명','targetName'],['구역','district'],['콜링 상태','callStatus']];
  const querySummary=h('small',{class:'muted calling-sheet-query-summary',role:'status'});
  const mobileQuerySummary=h('small',{class:'muted',role:'status'});
  const filterBodyId=(ctx.programId||'callingSheet')+'-filter-options';
  const filterBasicsId=(ctx.programId||'callingSheet')+'-filter-basics';
  let filtersExpanded = ctx.viewState?.get('sheet-filters-expanded-v1',false) === true;
  const mobileFilterToggle=button('조건',()=>setFilterExpanded(!filtersExpanded),'btn small');
  mobileFilterToggle.setAttribute('aria-controls',filterBasicsId+' '+filterBodyId);
  function setFilterExpanded(value) {
    filtersExpanded=value;
    filters.classList.toggle('calling-sheet-filters-expanded',value);
    mobileFilterToggle.setAttribute('aria-expanded',String(value));
    mobileFilterToggle.textContent=value?'닫기':'조건';
    mobileFilterToggle.setAttribute('aria-label',value?'조회 조건 닫기':'조회 조건 열기');
    ctx.viewState?.set('sheet-filters-expanded-v1',value);
  }
  useMemberPickerStyles();
  const assigneeCaption = h('span');
  const chooseMember = trigger => openMemberPicker({ host: root, compact: true, title: '콜링자 선택', trigger, showPopup: showSheetPopup,
    selected: notion || activeView.key === 'mine' ? selectedMember?.id || '' : '', emptyLabel: '전체 콜링자', loadOptions: memberChoices,
    onSelect: row => { selectedMember = row.id ? row : null; if (!notion) activeView = row.id ? mineView : mainViews[0]; apply(); }
  });
  const assigneeButton = button('', () => chooseMember(assigneeButton), 'btn member-picker-control');
  assigneeButton.append(assigneeCaption, icon('search')); assigneeButton.setAttribute('aria-haspopup','dialog');
  const assigneePicker = { setSelected(row) {
    assigneeCaption.textContent = row?.name || '전체 콜링자';
    assigneeButton.setAttribute('aria-label', '콜링자 선택 · ' + assigneeCaption.textContent);
  } };
  const assigneeField = h('div', { class: 'field calling-sheet-assignee-filter', role:'group', 'aria-label':'콜링자' },
    h('span', { class:'field-label', text:'콜링자' }), assigneeButton);
  const periodButtons=h('div',{class:'calling-sheet-periods',role:'group','aria-label':'찾기일 빠른 선택'},
    ...[['yesterday','어제'],['today','오늘'],['week','금주'],['all','전체 기간']].map(([kind,label])=>button(label,()=>{[controls.foundFrom.value,controls.foundTo.value]=calendarPeriod(kind,calendar.weekStart,today);for(const c of [controls.foundFrom,controls.foundTo])c.dispatchEvent(new Event('input',{bubbles:true}));apply();},'btn small')));
  const foundPeriod=h('fieldset',{class:'calling-sheet-assigned-period'},h('legend',{text:'찾기일'}),h('div',{class:'calling-sheet-date-pair'},field('시작일',controls.foundFrom),field('종료일',controls.foundTo)),periodButtons,
    h('small', { class:'muted', text:'대상자를 찾은 날짜 기준으로 조회합니다.' }));
  const advancedFields = [
    ['인도자명','introducerName'],['콜링 결과','callResult'],
    ['등록일 시작', 'createdFrom'],
    ['만픽 확정', 'manpik'], ['회차', 'roundCode'], ['회차 담당', 'roundState'], ['연락처 끝 4자리', 'phoneLast4'],
    ['정렬 기준', 'sort'], ['정렬 방향', 'dir'],
  ];
  const filterDetails = h('details', { class: 'calling-sheet-more-filters' },
    h('summary', { text: '상세 조회조건' }), h('div', { class: 'calling-sheet-advanced-fields' },
      advancedFields.map(([label, key]) => field(label, controls[key]))));
  const exportResults = opts.canExport && allowExport ? button('엑셀 내보내기', () => guarded(async () => {
    if (autosave?.pending && !await finishEdits()) return;
    await ctx.api.download(`${BASE}/export/items.xlsx?${parameters(applied)}`, '콜링시트.xlsx');
  })) : null;
  const exportControls = exportResults ? h('div', { class: 'row calling-sheet-exports' }, exportResults) : null;
  const filters = h('form', { class: 'panel calling-sheet-filters', novalidate: true,
    onsubmit: (event) => { event.preventDefault(); apply(); } },
    h('div', { class: 'calling-sheet-basic-fields',id:filterBasicsId }, basicFields.map(([label, key]) => field(label, controls[key])), assigneeField),
    h('div',{class:'calling-sheet-mobile-filter-bar'},mobileQuerySummary,button('조회',apply,'btn small primary'),mobileFilterToggle),
    h('div',{class:'calling-sheet-filter-options',id:filterBodyId},foundPeriod,filterDetails,controls.callerEmployeeId,
    h('div', { class: 'row calling-sheet-filter-actions' }, h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회'),
      button('초기화', resetFilters),querySummary,
      canDelete ? h('label', { class: 'calling-sheet-trash' }, controls.trash, ' 휴지통만 조회') : null)));
  if (!notion) {
    setFilterExpanded(filtersExpanded);
    controls.callStatus.addEventListener('change', apply);
    controls.trash.addEventListener('change', apply);
    filters.addEventListener('input',rememberView);filters.addEventListener('change',rememberView);
  }
  const actions = ctx.pageActions || filters.querySelector('.calling-sheet-filter-actions');
  if (exportResults) {
    exportResults.prepend(icon('download'));
    actions.append(exportControls);
  }
  const drafts = new Map();
  let worksheetFresh = true;
  let mobileWorkspace;
  let reconcileTimer, lastReconcile=0;
  // A completed edit may remove a row from a filtered view. Keep it in place
  // through the editing session and coalesce those list refreshes while idle.
  function scheduleReconcile(body) {
    if(!visibleResult)return;
    const keys=new Set([...Object.keys(body.fields),'updatedAt']);
    if(keys.has('districtCode'))keys.add('district');
    if(keys.has('phone'))keys.add('phoneLast4');
    if(keys.has('manpikConfirmedAt'))keys.add('manpik');
    if(body.attempts.length)keys.add('callResult').add('history');
    if(body.rounds.length || body.attempts.length) {
      keys.add('callerEmployeeId').add('roundCode').add('callStatus');
      for(const item of [...body.rounds,...body.attempts])keys.add('round-'+(item.code||item.roundCode));
    }
    const filters=[applied.sortBy,applied.rules,applied.columns].join(' ');
    if(!reconcileTimer && !applied.q && !keys.has(applied.sort) &&
       ![...keys].some(key=>applied[key] || filters.includes('"'+key+'"')))return;
    clearTimeout(reconcileTimer);
    const idle=()=>{
      reconcileTimer=null;
      if(!root.isConnected || !visibleResult || ctx.signal?.aborted)return;
      if(document.hidden || autosave.pending || root.querySelector('dialog[open],input:focus,textarea:focus,select:focus')) {
        reconcileTimer=setTimeout(idle,8000);return;
      }
      lastReconcile=Date.now();
      void load('reconcile',gridPosition());
    };
    reconcileTimer=setTimeout(idle,Math.max(8000,lastReconcile+30000-Date.now()));
  }
  const autosave = notion && opts.canWrite ? createNotionAutosave({
    api:ctx.api,base:BASE,drafts,paint:paintChanges,
    committed(row,body) {
      if(body.rounds.length) { rememberCallers(body.rounds); onRoundsSaved?.(); }
      if(body.attempts.length)mobileWorkspace?.assignmentChanged(row);
      scheduleReconcile(body);
    },
  }) : null;
  const saveStatus = autosave ? createSaveStatus({root,queue:autosave,opts,rounds:roundOptions,districtName,
    onResolved:row=>mobileWorkspace?.assignmentChanged(row),
    reload:()=>load('save',gridPosition())}) : null;
  function paintChanges(row) {
    saveStatus.update();
    notionEditors.refresh(row);
    attempts?.refresh(row);
    const id=String(row.id);
    const problem=!!autosave.entry(row.id)?.problem;
    for(const node of root.querySelectorAll('[data-sheet-row-id="'+id+'"],[data-mobile-target-id="'+id+'"]'))
      node.classList.toggle('notion-save-error',problem);
    for(const cell of root.querySelectorAll('[data-calling-round][data-calling-row="'+id+'"]')) {
      const code=cell.dataset.callingRound;
      const name=displayName(drafts.get(row.id)?.rounds.get(code)||row.rounds.find(round=>round.code===code));
      if(cell.textContent!==(name||'담당'))cell.textContent=name||'담당';
      cell.title=name||'담당자 선택';
    }
    mobileWorkspace?.refreshRow(row);
  }
  async function finishEdits() {
    if(!autosave?.pending)return true;
    if(await autosave.flush() && !autosave.pending)return true;
    ctx.toast('저장하지 못한 입력이 있습니다. 자동저장 상태를 확인해 주세요.','warn');
    return false;
  }
  const historyRows = new WeakSet();
  async function beforeResult(row) {
    const current=autosave.entry(row.id);
    if(current?.problem?.kind==='invalid' && current.draft.attempts.size)return true;
    if(autosave.entry(row.id) && !await autosave.flush(row.id)) {
      ctx.toast('이 행의 자동저장 상태를 먼저 확인해 주세요.','warn');return false;
    }
    const version=row.rowVersion;
    try {
      const {item}=await ctx.api.get(BASE+'/items/'+row.id+'/worksheet',{signal:AbortSignal.timeout?.(15000)});
      if(!root.isConnected || (!historyRows.has(row) && !visibleResult?.items.includes(row)) || autosave.entry(row.id) || row.rowVersion!==version)return false;
      if(item.id!==row.id || item.rowVersion==null)throw Error('최신 콜링 정보를 확인하지 못했습니다.');
      if(item.rowVersion!==version || callsChanged(row.roundRevisions,item.roundRevisions)) {
        replaceWorksheetRow(row,item);paintChanges(row);mobileWorkspace?.assignmentChanged(row);
        ctx.toast('다른 변경을 반영했습니다. 담당과 결과를 확인하고 다시 열어 주세요.','warn');
        return false;
      }
      if(historyRows.has(row))replaceWorksheetRow(row, item);
      return true;
    } catch(error){ctx.toast(errorMessage(error),'error');return false;}
  }
  if(autosave) {
    ctx.setLeaveGuard?.(async()=>{
      if(attempts?.hasPending() && !await attempts.flushPending()) {
        ctx.toast('입력 중인 콜링 결과를 확인해 주세요.','warn');return false;
      }
      return finishEdits();
    });
    ctx.signal?.addEventListener('abort',()=>{clearTimeout(reconcileTimer);autosave.stop();},{once:true});
    window.addEventListener('beforeunload',event=>{
      if(!autosave.pending)return;
      event.preventDefault();event.returnValue='';
    }, {signal:ctx.signal});
    let hiddenAt=0;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){hiddenAt=Date.now();return;}
      if(hiddenAt && Date.now()-hiddenAt>=30000 && root.isConnected && !autosave.pending &&
          !root.querySelector('dialog[open],input:focus,textarea:focus,select:focus') && visibleResult)
        void load('reconcile',gridPosition());
      hiddenAt=0;
    },{signal:ctx.signal});
  }
  const attempts = opts.roundResultsEnabled ? createRoundAttempts({ ctx, opts, root,
    beforeResult:autosave?beforeResult:null,
    attemptProblem:row=>autosave?.entry(row.id)?.problem?.kind,
    showPopup: showSheetPopup,
    createResultControl: (value,label) => resultControl(value,label,true),
    saveImmediately: () => true,
    inlineHistory: () => narrowScreen.matches,
    saveRow: row => persist(row.id), afterSaved: row => mobileWorkspace?.afterSaved(row),
    getAssigned: (row,code) => drafts.get(row.id)?.rounds.get(code) || row.rounds.find(round => round.code === code),
    getDraft: (row,code) => drafts.get(row.id)?.attempts.get(code),
    setDraft: (row,code,value) => {
      const draft = draftFor(row);
      if (!draft) return false;
      if (value) draft.attempts.set(code,value); else draft.attempts.delete(code);
      changed(row,draft); attempts.refresh(row,code); mobileWorkspace?.assignmentChanged(row); return true;
    } }) : null;
  let saving = false;
  const saveChanges = button('저장', () => persist(), 'btn primary');
  const mobileSaveChanges = button('변경 저장', () => persist(), 'btn primary');
  const mobileSaveStatus = h('small', { role: 'status' });
  const mobileSaveBar = h('div', { class: 'calling-sheet-mobile-savebar', hidden: true }, mobileSaveStatus, mobileSaveChanges);
  function discardDrafts() {
    if (drafts.size && !saving && confirmAction('저장하지 않은 변경을 취소하시겠습니까?')) {
      drafts.clear();
      updateActions();
      void preserveScrollPosition(listHost,()=>load('save',gridPosition()), listHost, { descendants: false });
    }
  }
  const discardChanges = button('변경 취소', discardDrafts);
  if (!autosave) ctx.setLeaveGuard?.(() => !saving && (!drafts.size ||
    confirmAction('저장하지 않은 콜링시트 변경을 버리고 이동할까요?')), () => drafts.size > 0);
  function updateActions() {
    if(autosave){saveStatus.update();return;}
    saveChanges.disabled = !drafts.size || saving;
    saveChanges.textContent = saving ? '저장 중…' : drafts.size ? '저장 (' + drafts.size + '건)' : '저장';
    discardChanges.hidden = !drafts.size;
    mobileSaveBar.hidden = !drafts.size;
    mobileSaveStatus.textContent = saving ? '변경 내용을 저장하고 있습니다.' : drafts.size + '명 미저장';
    mobileSaveChanges.disabled = !drafts.size || saving;
    mobileSaveChanges.textContent = saving ? '저장 중…' : '변경 저장 (' + drafts.size + ')';
    root.classList.toggle('calling-sheet-has-drafts', Boolean(drafts.size));
    mobileWorkspace?.update();
  }
  async function persist(rowId = null) {
    if(autosave) {
      const entry=autosave.entry(rowId);
      return entry?.problem?.kind==='uncertain'?autosave.retry(entry):autosave.flush(rowId);
    }
    if (saving) return false;
    const pending = [...drafts.values()].filter(row => rowId == null || row.id === rowId);
    if (!pending.length) return true;
    const scroll = gridPosition();
    saving = true;
    listHost.inert = true;
    updateActions();
    const items = pending.map(({ id, rowVersion, fields, rounds }) => ({
      id, rowVersion, ...fields, ...(rounds.size ? { rounds: [...rounds.values()].map(({ callerName, ...change }) => change) } : {}),
    }));
    try {
      await preserveScrollPosition(listHost,async () => {
      if (pending.some(row => row.attempts.size)) await ctx.api.post(BASE + '/items/with-results', {
        items: pending.map(({id,rowVersion,fields,rounds,attempts}) => ({id,rowVersion,fields,
          rounds:[...rounds.values()].map(({callerName,...value})=>value),attempts:[...attempts.values()]})),
      });
      else await ctx.api.post(BASE + '/items/batch', { items });
      rememberCallers(items.flatMap(item => item.rounds || []));
      for (const row of pending) drafts.delete(row.id);
      ctx.toast('콜링시트 변경을 저장했습니다.', 'success');
      await load('save', scroll, true);
      }, listHost, { descendants: false });
      return true;
    } catch (err) {
      ctx.toast(errorMessage(err), 'error');
      return false;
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
      drafts.set(row.id, { id: row.id, rowVersion: row.rowVersion, fields: {}, rounds: new Map(), attempts: new Map() });
    }
    return drafts.get(row.id);
  }
  function changed(row, draft, meta) {
    if(autosave){autosave.changed(row,draft,meta);return;}
    if (!Object.keys(draft.fields).length && !draft.rounds.size && !draft.attempts.size) drafts.delete(row.id);
    updateActions();
    mobileWorkspace?.refreshRow(row);
  }
  const register = opts.canWrite && allowCreate ? button('대상자 등록', async (event) => {
      editorTrigger = event.currentTarget;
      if(autosave?.pending && !await finishEdits())return;
      if (notion || assignmentOnly || attempts) showNewSheet(); else showEditor(null);
    }) : null;
  if (register) {
    register.prepend(icon('plus'));
    updateActions();
  }
  let editorTrigger = null;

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

  function load(focusTarget, scroll, saved = false, keepScroll = true) {
    const operation = () => loadWorksheet(focusTarget, scroll, saved);
    return keepScroll ? preserveScrollPosition(root, operation, root, { descendants: false }) : operation();
  }

  async function loadWorksheet(focusTarget, scroll, saved) {
    const token = ++request;
    listRequest?.abort();
    if(autosave?.pending && (!await finishEdits() || token!==request))return false;
    listRequest = new AbortController();
    clearTimeout(reconcileTimer);reconcileTimer=null;
    const startVersion=autosave?.generation;
    const chart = activeView.mode === 'chart';
    const background=focusTarget==='reconcile';
    const preserveList = Boolean((background || ['save','refresh','page','sort'].includes(focusTarget) || focusTarget?.startsWith('filter:')) && !chart && visibleResult);
    const summary = preserveList ? listHost.querySelector('.calling-sheet-list-summary p[role="status"]') : null;
    const previousSummary = summary?.textContent.replace(/ · (정렬|필터 적용|새로고침) 중…$/, '');
    listHost.querySelector('[data-calling-refresh-error]')?.remove();
    const query = parameters(chart ? applied : { ...applied, page, size: pageSize });
    if (exportControls) exportControls.inert = true;
    listHost.setAttribute('aria-busy', 'true');
    if (preserveList) {
      if (summary) summary.textContent = previousSummary + (focusTarget==='sort' ? ' · 정렬 중…' : focusTarget==='refresh' ? ' · 새로고침 중…' : ' · 필터 적용 중…');
    } else {
      visibleResult = null;
      clear(listHost).append(h('div', { role: 'status' }, notice('info', '콜링시트를 조회하고 있습니다.')));
    }
    try {
      const result = await ctx.api.get(`${BASE}/${chart ? 'stats' : 'worksheet'}?${query}`, { signal:listRequest.signal });
      if (token !== request || !root.isConnected) return false;
      if(autosave && (autosave.generation!==startVersion ||
          background && root.querySelector('dialog[open],input:focus,textarea:focus,select:focus') ||
          root.querySelector('dialog[open] .notion-autosave,.calling-sheet-attempt-dialog[open],.notion-cell-popup[open]') && visibleResult)) {
        if (exportControls) exportControls.inert = false;
        if(!background)ctx.toast('편집 중인 행을 유지했습니다. 편집을 마친 뒤 다시 조회해 주세요.','info');
        return false;
      }
      worksheetFresh = true;
      if (chart) renderStats(result);
      else if (page > 1 && !result.items.length) {
        page = Math.min(page - 1, Math.max(1, Math.ceil(result.total / result.size)));
        return await loadWorksheet(focusTarget, scroll, saved);
      } else {
        renderList(result, focusTarget, scroll);
        ctx.viewState?.set('workspace.page', page);
        onWorksheet?.({ query: { ...applied }, total: Number(result.total) || 0, items: result.items || [] });
      }
      if (token === request && exportControls) exportControls.inert = false;
      return true;
    } catch (err) {
      if (token === request && root.isConnected) {
        if(background) {
          if (exportControls) exportControls.inert = false;
          ctx.toast('최신 목록을 불러오지 못해 기존 화면을 유지합니다.','warn');return false;
        }
        worksheetFresh = false;
        mobileWorkspace?.requireRefresh();
        const failure = h('div', { class: 'calling-sheet-retry', 'data-calling-refresh-error': '' },
          notice('error', saved ? '저장은 완료되었습니다. 최신 목록을 다시 조회한 뒤 계속 기록해 주세요. ' + errorMessage(err) : errorMessage(err)),
          button('다시 조회', () => load(focusTarget, scroll)));
        if (preserveList) {
          if (summary?.isConnected) summary.textContent = previousSummary;
          listHost.prepend(failure);
          for (const content of listHost.querySelectorAll('.calling-work-list,.calling-sheet-scroll')) content.inert = true;
        } else clear(listHost).append(failure);
      }
      return false;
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
    clear(listHost).append(h('p', { text: `전체 ${stats.total}건 · 만픽 확정 ${stats.manpik}건` }),
      h('div', { class: 'grid2' }, panels.map(([title, rows]) => {
        const chartRows = rows.map(([label, count]) => ({ label, count }));
        return h('section', { class: 'panel' }, h('h3', { text: title }), table([
          short('label', '항목'), short('count', '건수'),
          { label: '비율', render: ({ count }) => h('progress', { value: count, max: Math.max(1, stats.total), 'aria-label': `전체 ${stats.total}건 중 ${count}건` }) },
        ], chartRows));
      })));
  }

  const notionEditors=notion?createNotionEditors({root,opts,districts,resultOptions,
    getDraft:row=>drafts.get(row.id),draftFor,changed,isSaving:()=>saving,
    isPendingField:(row,name)=>autosave?.pendingField(row,name),
    showDetails:(row,trigger)=>{editorTrigger=trigger;showNotionDetails(row);}}):null;
  const primary = [
    { key: 'targetName', label: '대상자', width: 'name', render: (r) => {
      const target = button(r.targetName, (event) => {
        editorTrigger = event.currentTarget;
        void showDetail(r);
      }, 'calling-sheet-target-button');
      if (notion) target.prepend(icon('file'));
      return target;
    } },
    { key: 'phone', label: '연락처', width: 'phone', render: phoneCell },
    attempts ? { key: 'callStatus', label: '콜링 상태', width: 'status', render: r => statusLabel(r.callStatus) } : editable('callStatus', '콜링 상태', 'status', 20),
    { key: 'callResult', label: '콜링 결과', width: 'text', render: sheetResultCell },
    { key: 'district', label: '구역', width: 'district', render: districtName },
    short('introducerName', '인도자', 'name'), short('foundDate', '찾기일', 'date'),
    short('sexCode', '성별', 'number'), short('ageText', '나이', 'number'), short('residence', '거주지', 'text'),
    short('preferredPlace', '선호 장소', 'text'),
    { key: 'consultTopic', label: '컨설팅 주제', width: 'long', render: r => r.consultTopic || (r.topicUnavailable ? '신청 원문 확인 불가' : '') },
    short('applicationRemarks', REMARKS_LABEL, 'long'),
    editable('manpikConfirmedAt', '만픽 확정 날짜', 'date'), editable('manpikInfo', '만픽 정보', 'long', 1000),
    editable('notes', '콜링 특이사항', 'long', 2000),
  ];
  const extra = [
    ...opts.defaultRounds.map(round => ({ key: `round-${round.code}`, label: roundHeading(round), width: 'round', render: row => roundCell(row, round) })),
  ];

  const baseColumns = new Map(primary.map(column => [column.key, column]));
  const manualResult = notion ? { key:'callResult', label:'콜링 결과', width:'text',
    render:(row,gridCell=false)=>notionEditors.render(row,'callResult',{gridCell}) } : baseColumns.get('callResult');
  const notionColumns = notion ? [
    baseColumns.get('callStatus'),
    { ...baseColumns.get('foundDate'), render: row => {
      if (!row.foundDate) return '';
      const [year, month, day] = row.foundDate.split('-');
      const text = year === today.slice(0, 4) ? Number(month) + '월 ' + Number(day) : row.foundDate;
      return h('time', { datetime: row.foundDate, title: row.foundDate, text });
    } },
    manualResult,
    ...(attempts ? [{ key: 'history', label: '이력', width: 'history', action: true, render: attempts.historyButton }] : []),
    baseColumns.get('targetName'), baseColumns.get('phone'), baseColumns.get('introducerName'),
    baseColumns.get('district'),baseColumns.get('sexCode'),
    baseColumns.get('ageText'), baseColumns.get('residence'),
    baseColumns.get('preferredPlace'),{...baseColumns.get('notes'),label:'특이사항'},baseColumns.get('consultTopic'),
    baseColumns.get('manpikConfirmedAt'), baseColumns.get('manpikInfo'),
    ...notionRounds.map(round => ({ key: `round-${round.code}`, label: `${round.label} 콜링자`, width: 'round', render: row => roundCell(row, round) })),
  ].map(column=>column.key==='callStatus'||notionEditableFields.some(([key])=>key===column.key)
    ? {...column,render:row=>notionEditors.render(row,column.key,{gridCell:true})}:column) : null;

  function refreshNotionViews(key = activeView.key, restoreSaved = false) {
    mainViews.splice(0,mainViews.length,...builtinViews,...viewLibrary.list());
    activeView = mainViews.find(view => view.key === key) || mainViews[0];
    if (restoreSaved) {
      selectedMember = notionState.restore(activeView,true);
      notionState.capture(activeView,selectedMember);
    }
    viewButtons.clear();
    clear(notionViewsHost).append(viewGroup('빠른 조회', mainViews, false));
    activate(activeView);
  }
  async function saveNotionView(name, asNew) {
    if (parameters(readFilters()).toString().length > 6000)
      throw Error('필터 조건이 너무 깁니다. 조건이나 선택한 값을 줄여 주세요.');
    const columnLayout = notionColumnsFor(activeView,notionColumns).map(column => column.key);
    const saved = await viewLibrary.save(name,{...notionState.snapshot(selectedMember),columnLayout,columnLayoutVersion:2},
      !asNew && activeView.custom ? activeView.key : undefined);
    refreshNotionViews(saved.key,true);
    ctx.toast('공용 보기를 저장했습니다. 같은 자료실에서 함께 사용할 수 있습니다.','success');
  }
  async function setNotionColumns(keys) {
    if (!Array.isArray(keys) || !keys.length || keys.some(key => !NOTION_COLUMN_KEYS.includes(key))) return;
    if (parameters(readFilters()).toString().length > 6000)
      throw Error('필터 조건이 너무 깁니다. 조건이나 선택한 값을 줄여 주세요.');
    const columnLayout = [...new Set(keys)];
    // Preview display changes locally; the explicit shared Save publishes the
    // chosen columns together with the filter/sort snapshot to every reader.
    const layout = { columnLayout, columnLayoutVersion: 2 };
    Object.assign(activeView,layout);
    columnLayouts[activeView.key] = layout;
    ctx.viewState?.set('notion-column-layouts-v1',columnLayouts);
    if (visibleResult) preserveScrollDuring(root, () => renderList(visibleResult,null,gridPosition()));
  }
  if (notion) {
    notionToolbar = createNotionToolbar({ root, controls, columns: notionColumns, headerFilters, apply, resetFilters,
      chooseMember, clearMember: () => { selectedMember = null; }, getMember: () => selectedMember,
      views: mainViews, getView: () => activeView, activate, today, calendar, canDelete, sheetTrash,
      viewLibrary: {getViews:()=>mainViews,saveCurrent:saveNotionView,
        get writable(){return viewLibrary.writable;},
        refreshViews:async()=>{await viewLibrary.refresh();refreshNotionViews();},
        renameCurrent:async name=>{await viewLibrary.rename(activeView.key,name);refreshNotionViews();},
        deleteCurrent:async()=>{await viewLibrary.remove(activeView.key);refreshNotionViews('all');},
        getColumns:()=>({columns:notionColumns.map(({key,label})=>({key,label})),
          visible:notionColumnsFor(activeView,notionColumns).map(column=>column.key)}),
        setColumns:setNotionColumns} });
    if (register) {
      register.textContent = '새로 만들기';
      register.classList.add('primary');
      register.prepend(icon('plus'));
      notionToolbar.tools.append(saveStatus.create(),register);
    }
  }
  const refresh = button('새로고침', async () => {
    if (refresh.disabled || !root.isConnected) return;
    if (saving || (!autosave && drafts.size) || attempts?.hasPending()) {
      ctx.toast('입력 중인 변경을 저장하거나 취소한 뒤 새로고침해 주세요.', 'warn');
      return;
    }
    if (activeView.key === 'mine' && !selectedMember?.id) {
      ctx.toast('콜링자를 먼저 선택해 주세요.', 'info');
      return;
    }
    refresh.disabled = true;
    refresh.setAttribute('aria-busy','true');
    try {
      if (!await finishEdits() || !root.isConnected) return;
      if (await load('refresh', gridPosition()) && root.isConnected) await onRoundsSaved?.();
    } finally {
      refresh.disabled = false;
      refresh.removeAttribute('aria-busy');
    }
  }, 'btn small calling-sheet-refresh');
  refresh.prepend(icon('refresh'));
  if (notion) {
    notionViewsHost.append(viewGroup('빠른 조회',mainViews,false));
    if (refreshHost) refreshHost.append(refresh);
    else notionToolbar.tools.prepend(refresh);
  }
  clear(root).append(h('nav', { class: 'panel calling-sheet-views', 'aria-label': '콜링시트 보기' },
    notion ? notionViewsHost : viewGroup('빠른 조회', mainViews, false), notionToolbar?.tools || refresh),
    notionToolbar?.bar || filters, editorHost, listHost, ...(notion?[]:[mobileSaveBar]));
  if (notion) viewButtons.get(activeView)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (attempts && opts.roundResultsPreview) root.prepend(notice('info', '개발 미리보기 · 가상 데이터 전용입니다. 차수별 결과 입력을 확인할 수 있으며 서버를 종료하면 초기화됩니다.'));

  function deletionButton(row, inDetail = false) {
    const label = row.deleted ? '복구' : '삭제';
    return h('button', { type: 'button', class: 'btn small sheet-row-trash' + (row.deleted ? '' : ' danger'),
      text: label, 'aria-label': row.targetName + ' 콜링시트 ' + label,
      onclick: event => void changeDeletion(row, event.currentTarget, inDetail) });
  }
  function rowActions(row) {
    return rowMenuButton(root, row, {
      edit:trigger=>{ editorTrigger=trigger; showNotionDetails(row); },
      duplicate:register ? async trigger=>{
        if (autosave?.pending && !await finishEdits()) return;
        if (!trigger.isConnected || drafts.has(row.id)) {
          ctx.toast('수정 내용을 저장한 뒤 복제해 주세요.','warn');
          return;
        }
        editorTrigger=trigger;
        showNewSheet(duplicateValues(row,opts,resultOptions.list()));
      } : null,
      trash:trigger=>changeDeletion(row,trigger),
    });
  }
  const rowMenu = [{key:'rowMenu', label:'', width:'row-menu', pixels:44, action:true, render:rowActions}];
  const management = canDelete ? [{ key: 'management', label: '관리',
    width: 'manage', pixels: 76, action: true, render: row => deletionButton(row) }] : [];

  function editable(key, label, width, max) {
    const date = key === 'manpikConfirmedAt';
    const status = key === 'callStatus';
    const display = value => key === 'notes' ? inlineSheetNotes(value)
      : date ? (value || '').slice(0, 10) : (status ? statusLabel(value) : value) || '';
    return { key, label, width, render: (row, gridCell = false) => {
      if (!opts.canWrite || row.deleted) return display(row[key]);
      const controlValue = value => status ? statusValue(value) || 'NEW' : display(value);
      const original = controlValue(row[key]);
      const currentValue = () => {
        const fields = drafts.get(row.id)?.fields;
        if (!fields || !Object.hasOwn(fields, key)) return original;
        return controlValue(fields[key]);
      };
      const control = status ? statusSelect(row[key])
        : date ? input('date') : key === 'notes' ? notesInput() : notion && key === 'manpikInfo'
          ? h('textarea',{class:'calling-sheet-notes-input',rows:1,maxlength:max,value:currentValue()})
          : input('text', { maxlength: max, autocomplete: 'off' });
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
      if (notion && ['notes','manpikInfo'].includes(key)) {
        const grow = () => {
          if (!control.isConnected) return;
          control.style.height='auto';
          control.style.height=control.scrollHeight+'px';
        };
        control.addEventListener('input',grow);
        requestAnimationFrame(grow);
      }
      return control;
    }};
  }

  function sheetResultCell(row) {
    const original = row.callResult || '';
    if (!opts.canWrite || row.deleted) return attempts ? attempts.resultCell(row) : original;
    const { control } = resultControl(original, row.targetName + ' 콜링 결과');
    control.classList.add('calling-sheet-inline-input');
    control.addEventListener('change', async () => {
      if (control.value === original) return;
      if (saving || !worksheetFresh) { control.value = original; return; }
      const draft = drafts.get(row.id);
      const scroll = gridPosition();
      saving = true;
      listHost.inert = true;
      updateActions();
      try {
        // 일반 시트에서 작성 중인 메모와 담당자 변경은 기존 저장 버튼에 남겨 둔다.
        const saved = await ctx.api.patch(`${BASE}/items/${row.id}`, {
          rowVersion: row.rowVersion, callResult: control.value,
        });
        if (draft && draft.rowVersion === row.rowVersion && saved.rowVersion != null) draft.rowVersion = saved.rowVersion;
        ctx.toast('콜링 결과를 저장했습니다.', 'success');
        await load('save', scroll, true);
      } catch (err) {
        control.value = original;
        ctx.toast(errorMessage(err), 'error');
      } finally {
        saving = false;
        listHost.inert = false;
        updateActions();
      }
    });
    return attempts ? attempts.resultCell(row, control) : control;
  }

  function roundCell(row, round) {
    const assignment = roundAssignmentCell(row, round);
    return attempts ? attempts.roundCell(row, round, assignment) : assignment;
  }

  function roundAssignmentCell(row, round) {
    const { code } = round;
    const pickerLabel = `${round.label} 콜링자`;
    const emptyLabel = attempts ? '담당' : '입력';
    const currentRound = () => row.rounds.find(entry => entry.code === code);
    const draftRound = () => drafts.get(row.id)?.rounds.get(code) || currentRound();
    const draftName = () => displayName(draftRound());
    if (!opts.canWrite || row.deleted) return displayName(currentRound());
    const edit = button(draftName() || emptyLabel, () => {
      if (saving) return;
      const current = draftRound();
      const selected = current?.callerEmployeeId || (displayName(current) ? 'existing' : '');
      openMemberPicker({ host: root, compact: true, showPopup: showSheetPopup,
        title: row.targetName + ' · ' + pickerLabel + ' 선택', selected, trigger: edit,
        recentIds: recentCallers,
        emptyLabel: ROUND_CODES.includes(code) && roundDone(row, code) ? '' : '미배정', current: selected ? { id: selected, name: displayName(current), group: districtName(row), detail: '현재 담당자' } : null,
        loadOptions: memberChoices, onSelect: picked => {
        const value = picked.id;
        if (value === 'existing') return;
        const next = value ? picked : null;
        const draft = draftFor(row);
        if (!draft) return;
        const original=currentRound();
        if (!autosave?.pendingField(row,'round:'+code) &&
            value === (original?.callerEmployeeId || (displayName(original) ? 'existing' : ''))) {
          draft.rounds.delete(code);
        } else if (!value || next) {
          draft.rounds.set(code, next ? { code, callerName: next.name, callerEmployeeId: next.id } : { code, remove: true });
        }
        changed(row, draft);
        for (const cell of root.querySelectorAll('[data-calling-round][data-calling-row="'+row.id+'"]')) {
          if (cell.dataset.callingRound !== code) continue;
          cell.textContent = draftName() || emptyLabel;
          cell.title = draftName() || '담당자 선택';
        }
        mobileWorkspace?.assignmentChanged(row);
      } });
    }, 'btn small');
    edit.dataset.callingRound = code;
    edit.dataset.callingRow = row.id;
    edit.setAttribute('aria-label', row.targetName + ' ' + pickerLabel);
    edit.title = draftName() || '담당자 선택';
    return edit;
  }

  function renderList(result, focusTarget, scroll) {
    visibleResult = result;
    const visibleColumns = notion ? notionColumnsFor(activeView, notionColumns)
      .map(column => ({...column,pixels:Math.max(column.key.startsWith('round-') ? 260 : column.key === 'callResult' ? 200 : 0,
        density === 'compact' ? column.pixels : Math.round(column.pixels * 1.2))}))
      : [...primary, ...extra,...management];
    const pageCount = Math.max(1, Math.ceil(result.total / result.size));
    const narrowed = Object.entries(applied).some(([key, value]) => key !== 'sort' && key !== 'dir' && key !== 'notion' && Boolean(value));
    const emptyText = applied.trash ? '휴지통에서 조회 조건에 맞는 항목이 없습니다.'
      : narrowed ? '조회 조건에 맞는 콜링시트가 없습니다.' : '콜링시트에 등록된 항목이 없습니다.';
    const resultLabel = [activeView === mainViews[0] ? '' : activeView.label,
      applied.callStatus ? statusLabel(applied.callStatus) : '', applied.districtCode ? districtName(applied) : '']
      .filter(Boolean).join(' · ') || mainViews[0].label;
    const sizeControl = tablePageSizeSelect(pageSizeKey, pageSize, (size) => {
      pageSize = size;
      page = 1;
      void load('size', keepGridColumn());
    });
    const summary = summaryLayout();
    lastSummaryLayout = summary;
    lastNarrowScreen = narrowScreen.matches;
    if (!mobileWorkspace) mobileWorkspace = createCallingMobile({ root, opts, rounds: roundOptions, districtName,
      showPopup: showSheetPopup, narrowScreen,
      getDraft: row => drafts.get(row.id), draftCount: () => drafts.size, isSaving: () => saving, getQuery: () => applied,
      isFresh: () => worksheetFresh, refresh: () => load('save', gridPosition()),
      notion,saveStatus,resultColors:resultOptions.colors,getDisplayRow:row=>notionEditors?.displayRow(row)||row,
      renderField: (key, row) => notion?notionEditors.render(row,key):primary.find(column => column.key === key).render(row), renderAssignment: roundAssignmentCell,
      renderManualResult: notion ? manualResult.render : null,
      rowAction: sheetTrash ? rowActions : null,
      attempts, saveRow: row => persist(row.id), removeRow: canDelete ? (row, trigger) => changeDeletion(row, trigger) : null });
    mobileWorkspace.setRows(result.items);
    // 행 메뉴는 보기 속성에 저장하지 않는다.
    const pickable = selection && !applied.trash;
    const columns = sheetTrash && !summary
      ? withSheetManagement(activeView, visibleColumns, rowMenu, narrowScreen.matches && !pickable) : visibleColumns;
    const grid = summary ? mobileWorkspace.list(result.items, emptyText) : sheetTable(columns, result.items, emptyText, opts.sortKeys, applied, key => {
      const dir = applied.sort === key && applied.dir === 'asc' ? 'desc' : 'asc';
      controls.sort.value = key;
      controls.dir.value = dir;
      if (notion) controls.sortBy.value = '';
      applied = notion ? readFilters() : { ...applied, sort: key, dir };
      rememberView();
      page = 1;
      void load('sort', gridPosition());
    }, headerFilters);
    if (pickable) decorateSelection(grid, result.items, summary);
    if (!summary && notion) grid.dataset.tableKey = 'calling-sheet-notion-grid-v5-' + encodeURIComponent(activeView.key)
      + (activeView.columnLayout ? '-layout-' + activeView.columnLayout.join(',') : '');
    // Keep the user's normal column widths/order intact; compact view has its
    // own saved sizing so an old wide column cannot defeat the smaller view.
    if (!summary && density === 'compact') grid.dataset.tableKey += '-compact';
    // 선택 칸이 붙은 표는 열 수가 달라 콜링시트의 저장된 열 너비·순서와 섞이지 않게 따로 저장한다.
    if (!summary && selection) grid.dataset.tableKey += pickable ? '-pick' : '-pick-trash';
    if (!summary && sheetTrash) {
      const previousKey = pickable ? grid.dataset.tableKey
        : grid.dataset.tableKey + (narrowScreen.matches ? '-trash-mobile' : '-trash-actions');
      const lastKey = previousKey + (pickable ? '-manage' : '-last');
      grid.dataset.tableKey = lastKey + '-row-menu';
      grid.querySelector('table').dataset.gridPinFirst = '1';
      const storageKey = 'smoa.grid.columns.' + grid.dataset.tableKey;
      try {
        if (!localStorage.getItem(storageKey)) {
          const read = key => JSON.parse(localStorage.getItem('smoa.grid.columns.' + key));
          const prior = read(lastKey) || (pickable ? appendManagementColumn(read(previousKey),visibleColumns.length+1)
            : moveManagementLast(read(previousKey),columns.length));
          const moved = migrateRowMenuLayout(prior, columns.length + Number(Boolean(pickable)));
          if (moved) localStorage.setItem(storageKey, JSON.stringify(moved));
        }
      } catch { /* 저장소가 막혀 있어도 표는 기본 너비로 표시한다. */ }
    }
    grid.id = ctx.programId + '-sheet-rows';
    const pinControl = summary ? null : pinSettings(grid.querySelector('table'),
      pickable ? [...(sheetTrash ? rowMenu : []), { key: 'pick', label: '선택' }, ...columns.filter(c=>c.key!=='rowMenu')] : columns);
    const layoutControl = h('div', { class:'calling-sheet-layout-settings', role:'group', 'aria-label':'목록 표시 방식' },
      ...[['summary','목록'],['table','전체 표']].map(([value,label]) => {
        const control = button(label, () => {
          layoutPreference = value;
          try { localStorage.setItem(layoutStorageKey, value); } catch {}
          preserveScrollDuring(root, () => renderList(visibleResult, null, gridPosition()));
        }, 'btn small');
        control.setAttribute('aria-pressed', String(summary === (value === 'summary')));
        return control;
      }));
    const densityControl = summary ? null : select([['normal','기본 크기'],['compact','작게 보기']], density,
      { 'aria-label':'표 표시 크기' });
    densityControl?.addEventListener('change', () => {
      density = densityControl.value;
      root.dataset.callingDensity = density;
      try { localStorage.setItem(densityStorageKey,density); } catch {}
      // Recreate only the display, retaining drafts and the user's saved column widths/order.
      preserveScrollDuring(root, () => renderList(visibleResult, 'density', gridPosition()));
    });
    const pager = tablePagination({ page, pages: pageCount, controls: grid.id, label: '콜링시트 목록 페이지',
      onPage: value => { page = value; return load('page', keepGridColumn()); } });
    const mobile = narrowScreen.matches;
    const tools = mobile && !notion ? h('details', { class: 'calling-sheet-tools' },
      h('summary', { 'aria-label': '표 보기와 목록 도구' }, icon('settings'), '보기'),
      h('div', { class: 'calling-sheet-tools-body' }, layoutControl, sizeControl,
        densityControl ? field('표 크기', densityControl) : null, pinControl,
        h('div', { class: 'row' }, register, exportControls, discardChanges))) : null;
    if (!mobile && exportResults) actions.append(exportControls);
    if (notion) {
      notionToolbar.showList(result.total, layoutControl, sizeControl, densityControl ? field('표 크기', densityControl) : null,
        pinControl, resultOptions.colors?.settingsButton(), mobile || !ctx.pageActions ? exportControls : null);
      if (register) register.hidden = Boolean(applied.trash);
    }
    clear(listHost).append(h('section', { class: 'panel calling-sheet-results', 'aria-label': '콜링시트 결과' },
      !notion && h('div', { class: 'list-summary calling-sheet-list-summary' },
        h('div',{class:'table-section-title'},h('h3',{text:resultLabel}),h('span',{class:'table-title-count',role:'status',text:result.total.toLocaleString('ko-KR')+'건'})),
        h('div', { class: 'row calling-sheet-list-actions' }, mobile ? tools : sizeControl)),
      !notion && headerFilters.summary(),
      !mobile && !notion ? h('div', { class: 'calling-sheet-toolbar' },
        h('div', { class:'calling-sheet-view-settings' }, layoutControl, densityControl ? field('표 크기',densityControl) : null), pinControl,
        opts.canWrite && !applied.trash ? h('div', { class: 'row calling-sheet-grid-actions' }, register, saveChanges, discardChanges) : null) : null,
      result.items.length && !summary && !notion ? h('p', { class: 'calling-sheet-scroll-hint muted', text:
        '표를 좌우로 밀면 더 많은 열을 볼 수 있습니다.' }) : null,
      grid, pager,
      narrowed && !result.items.length ? h('div', { class: 'calling-sheet-retry' }, button('조회 조건 초기화', resetFilters)) : null));
    if (scroll) requestAnimationFrame(() => {
      if (!summary && grid.isConnected) grid.scrollTo(scroll.left, scroll.top);
    });
    if (focusTarget && !['reconcile','refresh'].includes(focusTarget) && document.activeElement === document.body) {
      const pageButton = focusTarget === 'page' && !pager.hidden && pager.querySelector('[aria-current="page"]');
      const sortButton = !summary && focusTarget === 'sort' && [...grid.querySelectorAll('[data-sort-key]')].find(el => el.dataset.sortKey === applied.sort);
      const filterButton = focusTarget?.startsWith('filter:') && [...grid.querySelectorAll('[data-column-filter-key]')].find(el=>el.dataset.columnFilterKey===focusTarget.slice(7));
      (pageButton || sortButton || filterButton || focusTarget === 'density' && densityControl || sizeControl.querySelector('select')).focus({ preventScroll: true });
    }
  }

  /** 선택 칸: 표는 맨 앞 열, 목록(모바일)은 카드 앞에 붙인다. 표시만 덧붙이고 행·열 설정은 바꾸지 않는다. */
  function decorateSelection(grid, rows, summary) {
    const boxes = [];
    const byId = new Map(rows.map(row => [String(row.id), row]));
    const box = row => {
      const control = h('input', { type: 'checkbox', class: 'calling-sheet-pick', checked: selection.has(row.id),
        'aria-label': (row.targetName || '대상') + ' 선택', onchange: event => { selection.set([row], event.currentTarget.checked); syncAll(); } });
      boxes.push(control);
      return control;
    };
    const all = h('input', { type: 'checkbox', class: 'calling-sheet-pick', 'aria-label': '이 페이지 모두 선택',
      onchange: event => { selection.set(rows, event.currentTarget.checked); boxes.forEach(b => { b.checked = event.currentTarget.checked; }); syncAll(); } });
    function syncAll() { all.checked = rows.length > 0 && rows.every(row => selection.has(row.id)); }
    if (summary) {
      for (const item of grid.querySelectorAll('.calling-work-item')) {
        const row = byId.get(item.querySelector('[data-mobile-target-id]')?.dataset.mobileTargetId);
        if (row) { item.classList.add('calling-work-pickable'); item.prepend(h('label', { class: 'calling-work-pick' }, box(row))); }
      }
      if (rows.length) grid.prepend(h('label', { class: 'calling-work-pick-all' }, all, ' 이 페이지 모두 선택'));
    } else {
      const table = grid.querySelector('table');
      const addPick = (tr,cell) => sheetTrash ? tr.cells[0].after(cell) : tr.prepend(cell);
      addPick(table.querySelector('thead tr'),h('th', { scope: 'col', class: 'calling-sheet-pick-cell',
        'data-grid-column-key': 'pick', 'aria-label': '선택', 'data-grid-no-sort': 'true' }, all));
      for (const tr of table.querySelectorAll('tbody tr')) {
        const row = byId.get(tr.dataset.sheetRowId);
        if (row) addPick(tr,h('td', { class: 'calling-sheet-pick-cell' }, box(row)));
        else tr.cells[0].colSpan++; // 빈 목록의 안내 문구가 선택 칸까지 덮어야 열 순서에 제약이 없다.
      }
    }
    syncAll();
  }
  function pinSettings(table, columns) {
    columns = columns.filter(column=>column.key!=='rowMenu');
    const labels = new Map(columns.map(column => [column.key, column.label]));
    if (pinThrough && !labels.has(pinThrough)) pinThrough = notion ? '' : 'callResult';
    let selecting = false, layout;
    const choices = new Map();
    const control = button('열 고정', () => setSelecting(!selecting), 'btn small');
    control.setAttribute('aria-pressed', 'false');
    const unfreeze = button('고정 해제', () => applyPin(''), 'btn small');
    const selector = select([['','고정 없음'],...columns.map(column=>[column.key,column.label+'까지'])],pinThrough,
      {'aria-label':'고정할 마지막 열'});
    selector.addEventListener('change',()=>applyPin(selector.value));
    const status = h('small', { class:'muted', role:'status' });

    function updateStatus() {
      unfreeze.disabled = !pinThrough;
      status.textContent = selecting ? '고정할 마지막 열 제목을 누르세요. · Esc로 취소'
        : !pinThrough ? '고정된 열 없음'
        : layout?.count === 0 ? `${labels.get(pinThrough)}까지 선택 · 화면이 좁아 고정을 잠시 해제했습니다. 열을 줄이거나 화면을 넓히면 복원됩니다.`
        : layout && layout.count < layout.requested ? `${labels.get(pinThrough)}까지 선택 · 현재 ${layout.count}개 열(${labels.get(layout.order[layout.count-1])})까지 고정`
        : `${labels.get(pinThrough)}까지 고정`;
      for (const [cell, choice] of choices) {
        cell.toggleAttribute('data-calling-pin-boundary', cell.dataset.gridColumnKey === pinThrough);
        choice.hidden = !selecting;
        choice.setAttribute('aria-pressed', String(cell.dataset.gridColumnKey === pinThrough));
      }
    }
    function setSelecting(value) {
      selecting = value;
      control.textContent = value ? '선택 취소' : '열 고정';
      control.setAttribute('aria-pressed', String(value));
      table.classList.toggle('calling-sheet-select-pin', value);
      for (const cell of choices.keys()) {
        for (const element of cell.querySelectorAll('.grid-heading-clip, .grid-resizer')) element.inert = value;
      }
      updateStatus();
    }
    function applyPin(key) {
      pinThrough = key;
      selector.value = key;
      try { localStorage.setItem(pinKey(activeView), pinThrough); } catch {}
      table.dataset.gridPinThrough = pinThrough;
      setSelecting(false);
      table.dispatchEvent(new Event('grid-pin-change'));
      control.focus({ preventScroll:true });
    }
    table.dataset.gridPinThrough = pinThrough;
    table.addEventListener('grid-pin-layout', event => {
      layout = event.detail;
      // Install after the common grid has prepared its normal sort/filter controls.
      for (const cell of table.tHead.querySelectorAll('th[data-grid-column-key]')) {
        if (choices.has(cell) || cell.dataset.gridColumnKey==='rowMenu') continue;
        const key = cell.dataset.gridColumnKey;
        const choice = button(labels.get(key), event => {
          event.stopPropagation();
          applyPin(key);
        }, 'calling-sheet-pin-choice');
        choice.setAttribute('aria-label', labels.get(key) + '까지 고정');
        choice.hidden = !selecting;
        cell.append(choice);
        choices.set(cell, choice);
      }
      updateStatus();
    });
    function moveColumn() {
      const cells = [...table.tHead.rows[0].cells].filter(cell=>cell.dataset.gridColumnKey!=='rowMenu');
      const name = cell => labels.get(cell.dataset.gridColumnKey);
      const source = select(cells.map((cell,i) => [i, name(cell)]), 0);
      const destination = select([], '');
      const move = button('이동', () => {
        const from = Number(source.value), to = Number(destination.value);
        if (from === to || !table.isConnected) return;
        table.dispatchEvent(new CustomEvent('grid-column-move', {
          detail: { source: cells[from], target: cells[to], side: from < to ? 'after' : 'before' }
        }));
        closeEditor();
        cells[from].scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }, 'btn primary');
      function positions() {
        const rest = cells.filter((_,i) => i !== Number(source.value));
        clear(destination).append(...cells.map((_,i) => h('option', { value: i,
          text: (i + 1) + '번째 · ' + (i === 0 ? '맨 앞' : i === rest.length ? '맨 뒤' : name(rest[i]) + ' 앞') })));
        destination.value = source.value;
        move.disabled = true;
      }
      source.onchange = positions;
      destination.onchange = () => { move.disabled = source.value === destination.value; };
      positions();
      openEditor('열 이동', h('div', { class: 'grid2' }, field('이동할 열', source), field('이동할 위치', destination)),
        h('div', { class: 'row' }, move, button('취소', closeEditor)));
    }
    const container = h('div', { class:'calling-sheet-pin-settings' },
      h('div', { class:'row' }, selector, control, unfreeze, button('열 이동', moveColumn, 'btn small')), status);
    const cancel = event => {
      if (!selecting || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setSelecting(false);
      control.focus({ preventScroll:true });
    };
    table.addEventListener('keydown', cancel);
    container.addEventListener('keydown', cancel);
    updateStatus();
    return container;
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
    if (showSheetPopup) dialog.setAttribute('closedby', dialog.querySelector('form') ? 'closerequest' : 'any');
    if (!dialog.open) {
      if (showSheetPopup && editorTrigger) showSheetPopup(dialog, editorTrigger, { preferSide: true });
      else dialog.showModal();
    }
    heading.focus({ preventScroll: true });
  }

  async function showDetail(row) {
    if(notion){showNotionDetails(row);return;}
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

  function showNotionDetails(row) {
    const form=h('form',{class:'notion-all-fields',onsubmit:event=>{
      event.preventDefault();document.activeElement?.blur();
    }},h('div',{class:'notion-all-fields-grid'},
      field('찾기일',notionEditors.render(row,'foundDate')),
      field('콜링 상태',notionEditors.render(row,'callStatus')),
      notionEditableFields.map(([key,label])=>field(label,notionEditors.render(row,key))),
      roundOptions.map(round=>field(roundHeading(round),roundCell(row,round)))),
      h('div',{class:'notion-cell-footer'},saveStatus?.create(),sheetTrash ? deletionButton(row, true) : null,button('닫기',closeEditor)));
    openEditor(row.targetName+' · 모든 속성',form);
  }

  async function changeDeletion(row,trigger,inDetail=false) {
    if(!canDelete || deletionPending.has(row.id))return;
    if(autosave?.pending && !await finishEdits())return;
    if(drafts.has(row.id)) {ctx.toast('이 행의 수정 내용을 먼저 저장하거나 되돌린 뒤 삭제해 주세요.','warn');return;}
    const restore=Boolean(row.deleted);
    const target = [row.targetName, districtName(row), row.introducerName && '인도자 ' + row.introducerName,
      row.foundDate && '찾기일 ' + row.foundDate].filter(Boolean).join(' · ');
    if (!confirmAction(target + '\n\n' + (restore ? '이 콜링시트를 복구할까요?' :
      '이 콜링시트를 휴지통으로 이동할까요? 원신청서·대상자·콜링 이력은 보관되며, 휴지통에서 복구할 수 있습니다.'))) return;
    deletionPending.add(row.id);trigger.disabled=true;
    try{
      const version='?rowVersion='+encodeURIComponent(row.rowVersion);
      if(restore)await ctx.api.post(`${BASE}/items/${encodeURIComponent(row.id)}/undelete${version}`);
      else await ctx.api.del(`${BASE}/items/${encodeURIComponent(row.id)}${version}`);
      selection?.set([row], false);
      onRoundsSaved?.();
      if(inDetail)closeEditor();
      ctx.toast(restore?'콜링시트를 복구했습니다.':'콜링시트를 휴지통으로 이동했습니다.','success');
      await load();
    }catch(error){
      ctx.toast(errorMessage(error),'error');
      if(error.status===409){
        selection?.set([row], false);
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

  function showNewSheet(copy = null) {
    const name = input('text', { maxlength: 100, required: true });
    const status = notion ? h('span',{class:'notion-cell-readonly calling-notion-tag '+notionColor('0차'),text:'0차',
      title:'담당자 배정과 통화 결과에 따라 자동으로 변경됩니다.'}) : statusSelect();
    const result = notion ? createResultSelect({root,store:resultOptions}) : null;
    const phone = input('tel', { maxlength: 40, autocomplete: 'off', disabled: !opts.contactKeyAvailable });
    const district = choice(districts, opts.unassignedAllowed ? '미지정' : '구역 선택');
    district.required = !opts.unassignedAllowed;
    const introducer = input('text', { maxlength: 100 });
    const found = input('date');
    const age = input('text', { maxlength: 60, placeholder: '예: 21' });
    const residence = input('text', { maxlength: 200, placeholder: '예: 잠실' });
    const propertyPicker=key=>createNotionPropertySelect({root,opts,key,label:{
      sexCode:'성별',preferredPlace:'선호 장소',consultTopic:'컨설팅 주제'}[key]});
    const topic = notion ? propertyPicker('consultTopic') : input('text', { maxlength: 200 });
    const sex = notion ? propertyPicker('sexCode') : null;
    const place = notion ? propertyPicker('preferredPlace') : null;
    const confirmed = input('date');
    const info = notion ? h('textarea', { rows: 3, maxlength: 1000, wrap: 'soft',
      class: 'notion-cell-textarea', oninput: event => { event.target.title = event.target.value; } })
      : input('text', { maxlength: 1000 });
    const notes = notesInput();
    if (copy) {
      name.value=copy.targetName;
      district.value=copy.districtCode ? pair(copy.regionCode,copy.districtCode) : '';
      phone.value=copy.phone || '';
      introducer.value=copy.introducerName;
      found.value=copy.foundDate;
      age.value=copy.ageText;
      residence.value=copy.residence;
      topic.value=copy.consultTopic || '';
      sex.value=copy.sexCode || '';
      place.value=copy.preferredPlace || '';
      result.value=copy.callResult || '';
      confirmed.value=copy.manpikConfirmedAt.slice(0,10);
      info.value=copy.manpikInfo;
      notes.value=copy.notes;
    }
    assignmentForm(copy ? '콜링시트 복제' : '콜링시트 신규 등록', [
      ...(copy ? [notice('info','저장하면 새 시트가 생성됩니다. 신청 연결과 배정, 통화 이력은 복제하지 않습니다.')] : []),
      field('대상자명', name), field('구역', district), field('콜링 상태', status),
      ...(result ? [field('콜링 결과', result.element)] : []),
      field('연락처', phone, opts.contactKeyAvailable ? '' : '암호화 키를 사용할 수 없습니다.'),
      field('인도자', introducer), field('찾기일', found),
      field('나이', age), field('거주지', residence),
      ...(notion?[field('성별',sex.element),field('선호 장소',place.element)]:[]),
      field('컨설팅 주제', notion?topic.element:topic),
      field('만픽 확정 날짜', confirmed), field('만픽 정보', info), field('콜링 특이사항', notes),
    ], async () => {
      const [regionCode, districtCode] = district.value.split(DISTRICT_SEPARATOR);
      const body = {
        targetName: name.value.trim(), regionCode: regionCode || null, districtCode: districtCode || null,
        ...(!notion && status.value && { callStatus: status.value }), ...(result?.value && { callResult: result.value }),
        introducerName: introducer.value.trim(), foundDate: found.value || null, consultTopic: topic.value.trim(),
        ageText: age.value.trim(), residence: residence.value.trim(),
        ...(notion && {sexCode:sex.value,preferredPlace:place.value}),
        manpikConfirmedAt: confirmed.value ? confirmed.value + 'T00:00:00' : null,
        manpikInfo: info.value, notes: notes.value,
      };
      if (phone.value.trim()) body.phone = phone.value.trim();
      await ctx.api.post(BASE + '/items', body);
      phone.value = '';
    });
  }

  function showAssignments(row) {
    if(notion){showNotionDetails(row);return;}
    const status = statusSelect(row.callStatus);
    const resultPicker = resultControl(row.callResult || '', '콜링 결과 직접 입력');
    const result = resultPicker.control;
    const notes = notesInput(row.notes || '');
    const confirmed = input('date', { value: (row.manpikConfirmedAt || '').slice(0, 10) });
    const info = input('text', { maxlength: 1000, value: row.manpikInfo || '' });
    assignmentForm(`${row.targetName} 상세 수정`, [...(attempts ? [] : [field('콜링 상태', status)]),
      field('콜링 결과 직접 입력',resultPicker?.element || result,'구역자체콜링 등 일반 결과를 선택합니다.'),
      readonlyRemarks(row.applicationRemarks), field('콜링 특이사항', notes),
      field('만픽 확정 날짜', confirmed), field('만픽 정보', info)], async () => {
      const patch = { rowVersion: row.rowVersion };
      if (!attempts && status.value !== (statusValue(row.callStatus) || 'NEW')) patch.callStatus = status.value;
      if (result.value !== (row.callResult || '')) patch.callResult = result.value;
      if (notes.value !== inlineSheetNotes(row.notes)) patch.notes = notes.value;
      if (confirmed.value !== (row.manpikConfirmedAt || '').slice(0, 10)) {
        patch.manpikConfirmedAt = confirmed.value ? confirmed.value + 'T00:00:00' : null;
      }
      if (info.value !== (row.manpikInfo || '')) patch.manpikInfo = info.value;
      await ctx.api.patch(`${BASE}/items/${row.id}`, patch);
    });
  }

  async function memberChoices(q) {
    const rows = await ctx.api.get(`${BASE}/members?${parameters({ q, limit: 500 })}`);
    return rows.map(row => ({ ...row, id: String(row.id), group: districtName(row),
      detail: [districtName(row), row.code && '명부 코드 ' + row.code].filter(Boolean).join(' · ') }));
  }

  function roundMemberPicker(current, currentName, title) {
    useMemberPickerStyles();
    const results = choice(current ? [[current, currentName || '기존 담당자']] : [], '미배정', current);
    results.hidden = true;
    let matched;
    const caption = h('span', { text: currentName || '미배정' });
    const trigger = button('', () => openMemberPicker({ host: root, compact: true, title, selected: results.value, trigger, showPopup: showSheetPopup,
      recentIds: recentCallers,
      emptyLabel: '미배정', current: results.value ? { id: results.value, name: caption.textContent, detail: '현재 담당자' } : null,
      loadOptions: memberChoices, onSelect: row => {
        matched = row.id ? row : null;
        results.replaceChildren(...choice(row.id ? [[row.id, row.name]] : [], '미배정', row.id).children);
        results.value = row.id; caption.textContent = row.name;
      } }), 'btn member-picker-control');
    trigger.setAttribute('aria-label', title); trigger.setAttribute('aria-haspopup', 'dialog'); trigger.append(caption, icon('search'));
    return { results, match: () => matched, element: h('div', {}, trigger, results) };
  }

  function lookup(endpoint, current, setName, { currentName, empty = '미연결', showCount = true } = {}) {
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
        status.textContent = rows.length ? (showCount ? `${rows.length}건` : '') : '일치하는 자료가 없습니다.';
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
    return { term, results, status, match: () => matches.get(results.value), load: search,
      setSelected(item) {
        const rows = [...matches.values()];
        if (item && !matches.has(item.id)) rows.push(item);
        setChoices(rows, item?.id || '');
      },
      search: h('div', { class: 'calling-sheet-person-search' }, term, button('찾기', search, 'btn'), status) };
  }

  function showEditor(record) {
    if(notion){if(record)showNotionDetails(record);else showNewSheet();return;}
    const editing = record != null;
    const previous = record || {};
    const messages = h('div', { role: 'status' });
    const excluded = new Set(['targetId', 'introducerId', 'regionCode', 'districtCode', 'assignedUserId']);
    const fields = new Map();
    let resultPicker;
    for (const { key, kind, max } of opts.fields.filter(({ key }) => !excluded.has(key))) {
      const value = previous[key] ?? '';
      if (key === 'callResult') {
        resultPicker = resultControl(value,'콜링 결과');
        fields.set(key, resultPicker.control);
        continue;
      }
      fields.set(key, key === 'callStatus' ? statusSelect(value)
        : kind === 'TEXT' ? h('textarea', { rows: 3, maxlength: max, text: value })
        : input({ DATE: 'date', DATETIME: 'datetime-local' }[kind] || 'text', {
          value, maxlength: max, step: kind === 'DATETIME' ? 1 : null, required: key === 'targetName',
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
    const phone = input('tel', { maxlength: 40, autocomplete: 'off', disabled: !opts.contactKeyAvailable });
    const erasePhone = input('checkbox');
    erasePhone.addEventListener('change', () => { phone.disabled = erasePhone.checked || !opts.contactKeyAvailable; });
    const roundHost = h('div');
    const roundEditors = new Map();
    const oldRounds = new Map((previous.rounds || []).map((r) => [r.code, r]));
    for (const round of roundOptions) {
      const old = oldRounds.get(round.code);
      const current = old?.callerEmployeeId || (displayName(old) ? 'existing' : '');
      const picker = roundMemberPicker(current, displayName(old), round.label + ' 콜링자 선택');
      roundEditors.set(round.code, { picker, current });
      roundHost.append(h('fieldset', {}, h('legend', { text: roundHeading(round) }), picker.element));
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
        rememberCallers(rounds);
        phone.value = '';
        closeEditor();
        ctx.toast('저장했습니다.', 'success');
        if (applied.trash){controls.trash.checked=false;apply();}
        else await load();
      }, messages);
      submit.disabled = false;
    } }, messages,
    h('div', { class: 'grid2' },
      field('구역', district), ...opts.fields.filter(({ key }) => fields.has(key)).map(({ key, label }) =>
        field(label, key === 'callResult' && resultPicker ? resultPicker.element : fields.get(key))),
      editing ? readonlyRemarks(previous.applicationRemarks) : null,
      field('새 연락처', phone, opts.contactKeyAvailable ? (displayPhone(previous) || '암호화해 저장합니다.') : '연락처 암호화 키가 필요합니다.'),
      editing && previous.hasPhone ? field('저장한 연락처 삭제', erasePhone) : null),
    h('details', {}, h('summary', { text: '대상자·인도자 연결' }),
      h('div', { class: 'grid2' }, target.search, field('대상자 선택', target.results), introducer.search, field('인도자 선택', introducer.results))),
    h('details', {}, h('summary', { text: '회차별 콜링자' }), roundHost),
    h('div', { class: 'row' }, submit, button('취소', () => { phone.value = ''; closeEditor(); })));
    openEditor(editing ? '콜링시트 수정' : '콜링시트 대상자 등록', form);
  }

  const layoutObserver = new ResizeObserver(() => {
    if (!root.isConnected) return;
    const next = summaryLayout();
    if ((next !== lastSummaryLayout || lastNarrowScreen !== narrowScreen.matches) && visibleResult) {
      lastSummaryLayout = next;
      lastNarrowScreen = narrowScreen.matches;
      preserveScrollDuring(root, () => renderList(visibleResult, null, gridPosition()));
    }
  });
  layoutObserver.observe(root);
  ctx.signal?.addEventListener('abort', () => layoutObserver.disconnect(), { once:true });
  await apply({ resume:true, keepScroll:false });
  if (onWorksheet) return {
    finishEdits, refreshButton:refresh, reload: () => load('save', gridPosition(), true),
    async openResult(summary, code, opener) {
      if (!attempts || !await finishEdits()) return;
      // History may refer to another worksheet page. Refresh and compare versions before editing.
      const row = { ...summary };
      historyRows.add(row);
      return attempts.input(row, code, opener, async attempt => {
        await ctx.api.post(BASE + '/items/with-results', { items: [
          { id: row.id, rowVersion: row.rowVersion, attempts: [attempt] }
        ] });
        return true;
      });
    },
  };
}
