// records 모듈: 대상자(people) / 활동 기록(activities) / 변경 이력(history) / 단계 이동 분석(stages).
// 지역활동기록(regionalActivity)은 아직 이식되지 않아 '데이터 연결 준비 중'으로 표시한다.
// 구역 선택지와 자료 범위·권한은 서버가 정한다. 화면은 응답을 그대로 그린다.
// 목록에는 연락처 끝 네 자리만 포함한다. 편집 권한이 있는 사용자가 폼을 열 때 전체 연락처를 별도 조회한다.
import { mountNotConnected } from '../js/placeholder.js';
import { programLinkAttrs } from '../js/app-route.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { preserveScrollPosition } from '../js/scroll-position.js';
import { badge, clear, confirmAction, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { mobileRecordList } from './mobile-record-list.js';
import { icon } from '../js/icons.js';
import { openTargetEditor } from './target-editor.js';
import { editActivityTime } from './activity-time-editor.js';
import { seedQueryPeriod, adjacentWeek, calendarPeriod } from './report-view.js';

const STATUS_LABEL = { active: '진행', dropped: '탈락' };
const HISTORY_LABEL = {
  CREATED: '등록', UPDATED: '수정', STAGE_CHANGED: '단계 이동', STAGE_BASELINE: '단계 기준(최초)', DROPPED: '탈락', RESTORED: '복귀',
  STATUS_CHANGED: '상태 변경', DELETED: '삭제', UNDELETED: '삭제 취소', PHONE_CHANGED: '연락처 변경', ACTIVITY_CHANGED: '활동 변경',
};
const KIND_LABEL = { STAGE: '단계', STATUS: '상태', CHANGE: '변경' };
const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const base = (ctx) => `/api/programs/${encodeURIComponent(ctx.programId)}`;
const districtKey = (row) => row.regionCode && row.districtCode ? `${row.regionCode}|${row.districtCode}` : '';
const districtsAsOptions = (districts) => districts.map((d) => [districtKey(d), [d.regionName, d.districtName || d.name].filter(Boolean).join(' / ')]);
const labelDistrict = (options) => {
  const names = new Map(options);
  return (row) => names.get(districtKey(row)) || (districtKey(row) ? '구역 정보 없음' : '구역 미지정');
};
const seoul = (utcIso) => (utcIso ? new Date(utcIso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false }) : '');
const businessTime = (iso) => (iso ? iso.replace('T', ' ').replace(/:00$/, '') : '');

// 대상자 원본 필드 정의(서버 PersonField 와 같은 키). codeGroups 는 공통코드 그룹 이름 후보(자동완성 제안용).
const PERSON_SECTIONS = [
  { title: '기본 정보', fields: [
    { key: 'code', label: '식별번호', type: 'text', max: 60, hint: '비워도 됩니다(중복 허용).' },
    { key: 'name', label: '이름', type: 'text', max: 100, required: true },
    { key: 'gender', label: '성별', type: 'text', max: 20, codeGroups: ['SEX', 'GENDER'] },
    { key: 'age', label: '나이', type: 'number', min: 0, max: 120 },
    { key: 'ageAsOf', label: '나이 기준일', type: 'date' },
    { key: 'classification1', label: '분류1', type: 'text', max: 20, codeGroups: ['CLASS1', 'CLASSIFICATION1'] },
    { key: 'classification2', label: '분류2', type: 'text', max: 20, codeGroups: ['CLASS2', 'CLASSIFICATION2'] },
    { key: 'className', label: '반', type: 'text', max: 60, codeGroups: ['BAN', 'CLASS'] },
    { key: 'employment', label: '직업', type: 'text', max: 60, codeGroups: ['JOB', 'EMPLOYMENT'] },
  ] },
  { title: '찾은 정보', fields: [
    { key: 'foundDate', label: '찾B 날짜', type: 'date', future: false },
    { key: 'foundTime', label: '찾은 시간', type: 'time' },
    { key: 'dateUnknown', label: '찾B 날짜 미상', type: 'checkbox' },
    { key: 'place', label: '찾은 장소', type: 'text', max: 200 },
    { key: 'tool', label: '사용 도구', type: 'text', max: 200 },
    { key: 'residence', label: '거주지', type: 'text', max: 200 },
    { key: 'teacher', label: '교사', type: 'text', max: 100 },
    { key: 'worker', label: '담당자', type: 'text', max: 100 },
    { key: 'reason', label: '사유', type: 'textarea', max: 2000 },
  ] },
  { title: '인도자', fields: [
    { key: 'introducerId', label: '명부에서 인도자 선택', type: 'employee' },
    { key: 'introducerCode', label: '인도자 구성원ID', type: 'text', max: 60 },
    { key: 'introducerName', label: '인도자 이름', type: 'text', max: 100 },
    { key: 'introducerOrg', label: '인도자 소속', type: 'text', max: 300 },
  ] },
  { title: '일정·단계 날짜', fields: [
    { key: 'appointment', label: '확정 일정', type: 'text', max: 30 },
    { key: 'manpikDate', label: '만픽일', type: 'date' },
    { key: 'findADate', label: '찾A일', type: 'date' },
    { key: 'habBDate', label: '합B일', type: 'date' },
    { key: 'habADate', label: '합A(육따)일', type: 'date' },
    { key: 'youngTtaDate', label: '영따일', type: 'date' },
    { key: 'bokshinDate', label: '복신일', type: 'date' },
    { key: 'cardReceivedDate', label: '신카접수일', type: 'date' },
    { key: 'centerRegisteredDate', label: '센터등록일', type: 'date' },
  ] },
  { title: '메모·사용자 정의', fields: [
    { key: 'notes', label: '메모', type: 'textarea', max: 5000 },
    { key: 'custom', label: '사용자 정의 항목(JSON 객체)', type: 'json', hint: '예: {"항목":"값"} — 비우면 지웁니다.' },
  ] },
];
const PERSON_FIELDS = PERSON_SECTIONS.flatMap((s) => s.fields);

export async function mount(ctx) {
  if (ctx.programId === 'regionalActivity') return (await import('./regional-activity.js')).mount(ctx);
  const views = { people: mountPeople, activities: mountActivities, history: mountHistory, stages: mountStages };
  const view = views[ctx.programId];
  if (!view) return mountNotConnected(ctx, ['지역활동 기록 저장·삭제', '지역활동 가져오기', '보고서 복사']);
  try {
    await view(ctx);
  } catch (error) {
    if (error.code !== 'DATA_SCHEMA_NOT_READY') throw error;
    clear(ctx.container).append(recordFeedback(ctx, error, () => mount(ctx)));
  }
}

/** 작업을 실행하고 성공/실패를 알린다. 409(다른 사용자가 먼저 수정)이면 목록을 다시 읽는다. */
function run(ctx, task, success, after) {
  return async (event) => {
    const control = event?.currentTarget;
    const button = control instanceof HTMLButtonElement ? control : null;
    if (button?.disabled) return;
    const dialog = button?.closest('dialog[open]');
    dialog?.querySelector('.record-submit-error')?.remove();
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    try {
      if (await preserveScrollPosition(ctx.container, task) === false) return;
      if (success) ctx.toast(success, 'ok');
    } catch (error) {
      const actions = dialog?.querySelector('.record-dialog-actions');
      if (actions && dialog.open) {
        const feedback = notice('error', errorMessage(error));
        feedback.classList.add('record-submit-error');
        feedback.tabIndex = -1;
        actions.before(feedback);
        feedback.focus();
      } else ctx.toast(errorMessage(error), 'error');
      if (error.status !== 409) return;
    } finally {
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
    if (after) {
      try { await after(); } catch (error) { ctx.toast(errorMessage(error), 'error'); }
    }
  };
}

const action = (label, onclick, style = 'small', attrs = {}) => h('button', {
  type: 'button', class: ('btn ' + style).trim(), text: label, onclick, ...attrs,
});

function recordFeedback(ctx, error, retry, hasResult = false) {
  const routes = { people: ['dailyEvangelism', '전도일보에서 대상자 관리', '?tab=targets'],
    activities: ['afterAll', '사후 기록 열기'], stages: ['districtDailyReport', '구역별 보고 열기'] };
  const [id, label, query = ''] = routes[ctx.programId] || [];
  const canOpen = error.code === 'DATA_SCHEMA_NOT_READY' && ctx.me?.permissions?.[id]?.read
    && ctx.me?.menus?.some((menu) => menu.programId === id);
  return h('section', { class: 'panel record-load-feedback' },
    notice('error', errorMessage(error)),
    hasResult ? h('p', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' }) : null,
    h('div', { class: 'actions' }, action('다시 조회', retry),
      canOpen ? h('a', { ...programLinkAttrs(id, query), class: 'btn small', text: label }) : null));
}

function recordDialog(programId) {
  const titleId = programId + '-record-title';
  const dialog = h('dialog', { class: 'record-dialog', 'aria-labelledby': titleId });
  const busy = () => Boolean(dialog.querySelector('[aria-busy="true"]'));
  const close = (event) => { if (!event || !busy()) dialog.close(); };
  dialog.addEventListener('cancel', (event) => { if (busy()) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open) clear(dialog); });
  function show(content) {
    const title = content.querySelector('h2, h3');
    title.id = titleId;
    clear(dialog).append(content, action('닫기', close, 'record-dialog-close ghost', { text: '×', 'aria-label': '닫기' }));
    if (!dialog.open) dialog.showModal();
    title.tabIndex = -1;
    title.focus();
  }
  return { dialog, show, close };
}

function recordTable(columns, rows, name, empty, primaryColumn, onOpen) {
  const wrapper = table(columns, rows, empty);
  wrapper.classList.add('record-table');
  wrapper.setAttribute('role', 'region');
  wrapper.setAttribute('aria-label', name);
  wrapper.tabIndex = 0;
  if (onOpen && rows.length) {
    [...wrapper.querySelectorAll('tbody tr')].forEach((row, index) => {
      row.classList.add('record-table-row');
      row.addEventListener('dblclick', (event) => {
        if (!event.target.closest('button, a, input, select')) onOpen(rows[index]);
      });
    });
  }
  return mobileRecordList(wrapper, primaryColumn);
}

function addPageToolbar(ctx, actions) {
  const buttons = actions.filter(Boolean);
  if (ctx.pageActions) ctx.pageActions.replaceChildren(...buttons);
  else if (buttons.length) ctx.container.append(h('div', { class: 'record-toolbar actions' }, buttons));
}

function dateShortcuts(ctx, from, to) {
  const controls = new Map();
  let selected = from.value || to.value ? '' : 'all';
  let revision = 0;
  const mark = (value) => {
    selected = value;
    for (const [key, control] of controls) control.setAttribute('aria-pressed', String(key === selected));
  };
  const change = () => { revision++; mark(''); };
  from.addEventListener('input', change);
  to.addEventListener('input', change);
  const presets = [['previousWeek', '이전 주'], ['nextWeek', '다음 주'], ['yesterday', '어제'], ['today', '오늘'], ['week', '금주'], ['month', '금월'], ['all', '전체']];
  for (const [key, label] of presets) {
    controls.set(key, action(label, run(ctx, async () => {
      const request = ++revision;
      const day = today();
      const yesterday = new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      const moving = key === 'previousWeek' || key === 'nextWeek';
      const weekStart = moving || key === 'week' ? (await ctx.api.get('/api/auth/calendar')).weekStart : 0;
      if (request !== revision || !from.isConnected) return;
      [from.value, to.value] = moving ? adjacentWeek(from.value, to.value, key === 'previousWeek' ? -1 : 1, weekStart, day)
        : key === 'today' ? [day, day] : key === 'yesterday' ? [yesterday, yesterday] : calendarPeriod(key, weekStart, day);
      for (const input of [from, to]) input.dispatchEvent(new Event('input', { bubbles: true }));
      mark(moving ? '' : key);
      from.form.requestSubmit();
    }), 'small', { 'aria-pressed': String(key === selected) }));
  }
  const bar = h('div', { class: 'record-period-bar', role: 'group', 'aria-label': '빠른 기간 선택' }, [...controls.values()],
    h('button', { type: 'reset', class: 'btn small ghost', text: '조건 초기화', onclick: () => { revision++; mark('all'); } }));
  return bar;
}

function pageList(ctx, host, query, unit, render, title, help) {
  const sizeKey = `${ctx.programId}:${title || '목록'}`;
  let limit = readTablePageSize(sizeKey, 50);
  let offset = ((ctx.viewState?.page?.() || 1) - 1) * limit;
  let requestId = 0;
  const status = h('div', { class: 'record-list-status' });
  const content = h('div');
  const countBadge = h('span', { class: 'record-list-count', role: 'status' });
  const targetId = ctx.programId + '-record-results';
  const pageSize = tablePageSizeSelect(sizeKey, limit, (value) => {
    limit = value;
    void load(0);
  });
  const toolbar = h('header', { class: 'record-list-head' },
    title ? h('div', {}, h('h3', {}, title, ' ', countBadge), help ? h('p', { class: 'muted', text: help }) : null) : countBadge,
    pageSize);
  const panel = h('section', { class: 'panel record-list', tabindex: -1, hidden: true }, toolbar, content);
  host.replaceChildren(status, panel);

  function load(...args) {
    return preserveScrollPosition(ctx.container, () => loadData(...args));
  }

  async function loadData(next = offset, focusPage = content.querySelector('nav')?.contains(document.activeElement)) {
    const id = ++requestId;
    const params = query();
    params.set('limit', limit);
    params.set('offset', next);
    for (const button of content.querySelectorAll('nav button:not(:disabled)')) {
      button.disabled = true;
      button.dataset.recordPagePending = '';
    }
    content.setAttribute('aria-busy', 'true');
    status.replaceChildren(h('p', { class: 'muted', role: 'status', text: '목록을 불러오는 중…' }));
    try {
      const page = await ctx.api.get(`${base(ctx)}/page?${params}`);
      if (id !== requestId) return;
      const lastOffset = Math.max(0, Math.ceil(page.total / limit) - 1) * limit;
      if (next > lastOffset) return load(lastOffset, focusPage);
      offset = page.offset;
      renderPage(page);
      panel.hidden = false;
      clear(status);
      if (focusPage && document.activeElement === document.body) {
        (content.querySelector('nav:not([hidden]) [aria-current="page"]') || panel).focus({ preventScroll: true });
      }
    } catch (error) {
      if (id === requestId) {
        status.replaceChildren(recordFeedback(ctx, error, () => load(next, true), content.hasChildNodes()));
        if (focusPage && (document.activeElement === document.body || document.activeElement?.hasAttribute('data-record-page-pending'))) {
          status.querySelector('button')?.focus({ preventScroll: true });
        }
      }
    } finally {
      if (id === requestId) {
        for (const button of content.querySelectorAll('[data-record-page-pending]')) {
          button.disabled = false;
          delete button.dataset.recordPagePending;
        }
        content.removeAttribute('aria-busy');
      }
    }
  }

  function renderPage(page) {
    const total = page.total.toLocaleString('ko-KR');
    const range = page.items.length ? ` · ${(offset + 1).toLocaleString('ko-KR')}–${(offset + page.items.length).toLocaleString('ko-KR')}` : '';
    const pageLimit = page.limit || limit;
    const pageCount = Math.max(1, Math.ceil(page.total / pageLimit));
    const current = Math.floor(offset / pageLimit) + 1;
    ctx.viewState?.set('workspace.page', current);
    const pager = tablePagination({ page: current, pages: pageCount, label: (title || '기록 목록') + ' 페이지',
      controls: targetId, onPage: (next) => load((next - 1) * pageLimit) });
    countBadge.textContent = total + unit;
    countBadge.setAttribute('aria-label','전체 '+total+unit+range);
    const grid = render(page.items);
    grid.id = targetId;
    grid.dataset.tablePaging = 'external';
    clear(content).append(grid, pager);
  }

  return { load, reset: () => load(0) };
}

function detailGrid(entries) {
  return h('dl', { class: 'record-detail-grid' }, entries.map(([label, value]) => h('div', {},
    h('dt', { text: label }), h('dd', { text: value === '' || value == null ? '—' : value }))));
}

function detailTimeline(ctx, title, kind, personId, empty, render, historyKind) {
  if (!ctx.me?.permissions?.[kind]?.read) return null;
  const sizeKey = `${ctx.programId}:상세:${kind}:${historyKind || title}`;
  let limit = readTablePageSize(sizeKey, 10);
  let offset = 0;
  let requestId = 0;
  let retryFirstPage = false;
  const entries = h('div', { class: 'record-timeline record-timeline-scroll', tabindex: 0, role: 'region', 'aria-label': title });
  const pageSize = tablePageSizeSelect(sizeKey, limit, (value) => {
    limit = value;
    void load(true);
  });
  const loadMore = action('더 보기', () => void load(retryFirstPage), 'small', { hidden: true });
  const status = h('p', { class: 'muted', role: 'status' });
  async function load(reset = false) {
    const id = ++requestId;
    loadMore.disabled = true;
    status.textContent = '불러오는 중…';
    const query = new URLSearchParams({ personId, offset: reset ? 0 : offset, limit });
    if (historyKind) query.set('kind', historyKind);
    try {
      const page = await ctx.api.get('/api/programs/' + kind + '/page?' + query);
      if (id !== requestId || !entries.isConnected) return;
      const rows = page.items;
      if (reset) {
        clear(entries);
        entries.scrollTop = 0;
        offset = 0;
      }
      entries.append(...rows.map(render));
      offset += rows.length;
      retryFirstPage = false;
      status.textContent = offset ? '' : empty;
      loadMore.hidden = !rows.length || offset >= page.total;
    } catch (error) {
      if (id !== requestId || !entries.isConnected) return;
      retryFirstPage = reset;
      status.textContent = errorMessage(error);
      loadMore.hidden = false;
    } finally {
      if (id === requestId) loadMore.disabled = false;
    }
  }
  const disclosure = h('details', { class: 'record-detail-section' },
    h('summary', { class:'table-view-heading-row' }, h('span',{text:title}),pageSize), entries, status, loadMore);
  disclosure.addEventListener('toggle', () => { if (disclosure.open && !offset && !loadMore.disabled) void load(); });
  return disclosure;
}

function datalistFor(options, spec) {
  const group = (spec.codeGroups || []).find((g) => options.codes && options.codes[g]);
  if (!group) return { list: null, datalist: null };
  const id = `dl-${spec.key}`;
  const datalist = h('datalist', { id }, options.codes[group].filter((i) => i.active).map((i) => h('option', { value: i.value, label: i.label })));
  return { list: id, datalist };
}

/** 정의에 따라 입력 컨트롤을 만든다. person 이 있으면 현재 값으로 채운다(연락처는 정의에 없다). */
function buildControls(ctx, options, person) {
  const controls = {};
  const nodes = [];
  for (const section of PERSON_SECTIONS) {
    const items = [];
    for (const spec of section.fields) {
      const current = person ? person[spec.key] : undefined;
      let input;
      if (spec.type === 'employee') {
        const empty = ['', '연결 없음'];
        const saved = current ? [[current, person.introducerName || '현재 연결된 인도자']] : [];
        input = select([empty, ...saved], current, { 'aria-label': spec.label });
        const search = h('input', { type: 'search', maxlength: 100, placeholder: '인도자 이름', 'aria-label': '인도자 검색어' });
        const status = h('small', { class: 'muted', role: 'status' });
        const button = h('button', { type: 'button', class: 'btn small', text: '명부 검색', onclick: run(ctx, async () => {
          button.disabled = true;
          try {
            const params = new URLSearchParams({ q: search.value, limit: 30 });
            const page = await ctx.api.get(`${base(ctx)}/introducers?${params}`);
            const optionsById = new Map([empty, ...saved, ...page.items.map((e) =>
              [e.id, [e.name, e.org].filter(Boolean).join(' · ')])]);
            const previous = input.value;
            if (!optionsById.has(previous)) optionsById.set(previous, input.selectedOptions[0]?.text || '선택한 인도자');
            input.replaceChildren(...select([...optionsById], previous).options);
            input.value = previous;
            status.textContent = `검색 ${page.total}명 · ${page.items.length}명 표시`;
          } finally { button.disabled = false; }
        }) });
        controls[spec.key] = { spec, input, original: current };
        items.push(h('section', { class: 'field' }, h('div', { class: 'row' }, search, button),
          field(spec.label, input), status));
        continue;
      } else if (spec.type === 'textarea') input = h('textarea', { maxlength: spec.max, text: current ?? '' });
      else if (spec.type === 'checkbox') input = h('input', { type: 'checkbox', checked: Boolean(current) });
      else if (spec.type === 'json') input = h('textarea', { rows: 3, text: current ? JSON.stringify(current) : '' });
      else {
        const attrs = { type: spec.type, value: current ?? '', maxlength: spec.max, min: spec.min, max: spec.type === 'date' && spec.future === false ? today() : spec.max && spec.type === 'number' ? spec.max : undefined };
        const dl = datalistFor(options, spec);
        if (dl.list) attrs.list = dl.list;
        input = h('input', attrs);
        if (dl.datalist) items.push(dl.datalist);
      }
      controls[spec.key] = { spec, input, original: current };
      items.push(field(spec.label + (spec.required ? ' *' : ''), input, spec.hint));
    }
    const grid = h('div', { class: 'grid2' }, items);
    nodes.push(section.title === '일정·단계 날짜'
      ? h('fieldset', { class: 'target-editor-milestones' }, h('legend', { text: '단계별 최초 도달일' }), grid)
      : h('details', { class: 'panel', open: section.title === '기본 정보' || section.title === '찾은 정보' }, h('summary', { text: section.title }), grid));
  }
  return { controls, nodes };
}

/** 컨트롤의 현재 값을 API 값으로 바꾼다. 빈 값은 null(= 지움). */
function readControl({ spec, input }) {
  if (spec.type === 'checkbox') return input.checked;
  const raw = input.value.trim();
  if (raw === '') return null;
  if (spec.type === 'number') return Number(raw);
  if (spec.type === 'json') {
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { throw new Error(`${spec.label}: JSON 형식이 올바르지 않습니다.`); }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${spec.label}: 객체 형식이어야 합니다.`);
    return parsed;
  }
  return raw;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** 화면 값과 비교할 원래 값(체크박스는 없으면 false, 빈 문자열은 null). */
const originalOf = ({ spec, original }) => (spec.type === 'checkbox' ? Boolean(original) : original === '' ? null : original);

// ---------------------------------------------------------------- 대상자
async function mountPeople(ctx) {
  const root = ctx.container;
  root.classList.add('records-surface');
  const options = await ctx.api.get(`${base(ctx)}/options`);
  const canonical = options.canonicalPeopleReadOnly === true;
  const canWrite = ctx.permissions.write;
  const dailyPermissions = ctx.me?.permissions?.dailyEvangelism;
  const canOpenDaily = canonical && dailyPermissions?.read && dailyPermissions?.write
    && ctx.me?.menus?.some((menu) => menu.programId === 'dailyEvangelism');
  const districtOptions = districtsAsOptions(options.districts);
  const districtLabel = labelDistrict(districtOptions);
  const stageLabel = Object.fromEntries((options.stageItems || []).map((s) => [s.value, s.label]));
  const stageTones = new Map(options.stages.filter((id) => id !== 'NEW').map((id, index) => [id, index % 5]));
  const stageTag = (id) => badge(stageLabel[id] || id, stageTones.has(id) ? 'workflow-stage stage-tone-' + stageTones.get(id) : 'workflow-stage');
  const filters = { q: '', stageId: '', status: '', district: '', phoneLast4: '', foundFrom: '', foundTo: '', includeDeleted: false };
  const editor = recordDialog('people');
  const listHost = h('div');

  function query() {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.stageId) params.set('stageId', filters.stageId);
    if (filters.status) params.set('status', filters.status);
    if (filters.phoneLast4) params.set('phoneLast4', filters.phoneLast4);
    if (filters.foundFrom) params.set('foundFrom', filters.foundFrom);
    if (filters.foundTo) params.set('foundTo', filters.foundTo);
    if (filters.district) {
      const [regionCode, districtCode] = filters.district.split('|');
      params.set('regionCode', regionCode);
      params.set('districtCode', districtCode);
    }
    if (filters.includeDeleted) params.set('includeDeleted', 'true');
    return params;
  }

  const pages = pageList(ctx, listHost, query, '명', (people) => recordTable([
      { label: '구역', render: districtLabel }, { label: '반', key: 'className' }, { label: '인도자명', key: 'introducerName' },
      { label: '단계', render: (p) => p.stageId ? stageTag(p.stageId) : '—' },
      { label: '탈락 여부', render: (p) => STATUS_LABEL[p.status] ? badge(STATUS_LABEL[p.status], p.status === 'dropped' ? 'error' : 'ok') : '—' },
      { label: '분류1', key: 'classification1' }, { label: '분류2', key: 'classification2' },
      { label: '대상자명', render: (p) => action(p.name || '이름 미입력', () => showDetail(p), 'record-person-link') },
      { label: '찾B 날짜', render: (p) => p.dateUnknown ? '미기록' : p.foundDate },
      { label: '찾은 시간', key: 'foundTime' }, { label: '거주지', key: 'residence' }, { label: '성별', key: 'gender' },
      ...(canWrite ? [{ label: '관리', render: rowActions }] : []),
    ], people, '대상자 목록', '조건에 맞는 대상자가 없습니다.', 7, (p) => canWrite && !p.deleted ? showForm(p) : showDetail(p)),
    '대상자 목록', canWrite ? '이름을 누르면 상세정보를 보고, 행을 더블클릭하면 수정할 수 있습니다.' : '이름을 누르면 대상자의 상세정보와 단계 기록을 볼 수 있습니다.');
  const load = pages.load;

  function rowActions(p) {
    if (canonical) return h('div', {class:'actions'},
      !p.deleted ? action('수정', () => showForm(p), 'small') : null,
      action(p.deleted ? '삭제 취소' : '삭제', () => showCanonicalDeletion(p), p.deleted ? 'small' : 'small danger'));
    const box = h('div', { class: 'actions' });
    if (p.deleted) {
      box.append(h('button', { class: 'btn small', type: 'button', text: '삭제 취소', onclick: run(ctx, () => ctx.api.post(`${base(ctx)}/items/${p.id}/undelete?rowVersion=${p.rowVersion}`), '복구했습니다.', load) }));
      return box;
    }
    box.append(...[
      h('button', { class: 'btn small', type: 'button', text: '수정', onclick: () => showForm(p) }),
      h('button', { class: 'btn small', type: 'button', text: '연락처', onclick: () => showPhone(p) }),
      p.status === 'active' ? h('button', { class: 'btn small', type: 'button', text: '단계 이동', onclick: () => showStage(p) }) : null,
      p.status === 'active'
        ? h('button', { class: 'btn small', type: 'button', text: '탈락', onclick: () => showLifecycle(p, 'dropout', '탈락') })
        : null,
      h('button', {
        class: 'btn small danger', type: 'button', text: '삭제',
        onclick: () => confirmAction(`'${p.name}' 대상자를 삭제할까요? (이력에서 복구할 수 있습니다)`)
          && run(ctx, () => ctx.api.del(`${base(ctx)}/items/${p.id}?rowVersion=${p.rowVersion}`), '삭제했습니다.', load)(),
      })].filter(Boolean));
    return box;
  }

  async function showCanonicalDeletion(person) {
    try {
      const info=await ctx.api.get(`${base(ctx)}/items/${person.id}/deletion`);
      if(!root.isConnected)return;
      const restoring=info.deleted;
      const reason=h('textarea',{maxlength:500,rows:3,required:true,'aria-label':restoring?'복구 사유':'삭제 사유'});
      const blocked=info.pendingDrafts>0;
      editor.show(h('section',{class:'record-form'},h('h3',{class:'record-form-title',text:`대상자 ${restoring?'삭제 취소':'삭제'} · ${person.name}`}),
        h('p',{text:restoring?'대상자를 현재 관리 목록으로 복구합니다.':
          '현재 대상자·콜링 목록과 미확정 일보 조회에서 제외합니다. 원본 대상자, 신청서·동의, 단계·콜링 이력과 확정된 과거 일보는 보존하며 삭제 취소로 복구할 수 있습니다.'}),
        h('p',{class:blocked?'notice warn':'muted',text:blocked?'작성 중인 일보 변경이 있습니다. 먼저 확정하거나 변경을 취소해 주세요.':
          `연결 자료: 대상자 ${info.linked.people||0}건 · 콜링시트 ${info.linked.callingSheets||0}건 · 콜링 ${info.linked.calls||0}건 (원본 보존)`}),
        field(restoring?'복구 사유 *':'삭제 사유 *',reason),
        h('div',{class:'record-dialog-actions actions'},h('button',{class:restoring?'btn primary':'btn danger',type:'button',disabled:blocked,text:restoring?'삭제 취소':'삭제',
          onclick:run(ctx,async()=>{if(!reason.value.trim())throw new Error('사유를 입력해 주세요.');
            await ctx.api.post(`${base(ctx)}/items/${person.id}/deletion${restoring?'/restore':''}`,{revision:info.revision,reason:reason.value.trim()});editor.close();
          },restoring?'복구했습니다.':'삭제했습니다.',load)}),action('닫기',editor.close,''))));
    } catch(error){ctx.toast(errorMessage(error),'error');}
  }

  function showDetail(p) {
    const name = p.name || '이름 미입력';
    const targetId = String(p.id ?? '');
    const validId = /^[1-9]\d{0,18}$/.test(targetId) && (targetId.length < 19 || targetId <= '9223372036854775807');
    const dailyTarget = canOpenDaily && !p.deleted && validId && districtOptions.some(([key]) => districtKey(p) === key)
      ? h('a', { class: 'btn primary', text: '전도일보에서 이 대상자 관리', ...programLinkAttrs('dailyEvangelism', {
        tab: 'targets', regionCode: p.regionCode, districtCode: p.districtCode, targetId,
      }) }) : null;
    const hero = h('header', { class: 'record-detail-head' },
      h('span', { class: 'record-detail-avatar', 'aria-hidden': 'true', text: [...name][0] }),
      h('div', {}, h('h3', { text: name }), h('p', { class: 'muted', text: [districtLabel(p), p.className].filter(Boolean).join(' · ') })),
      h('div', { class: 'record-detail-badges' },
        p.stageId ? stageTag(p.stageId) : null,
        badge(STATUS_LABEL[p.status] || p.status, p.status === 'active' ? 'ok' : 'error'),
        p.deleted ? badge('삭제됨', 'warn') : null));
    const sections = PERSON_SECTIONS.map(({ title, fields }) => {
      const rows = fields.filter(({ key, type }) => !['name', 'className', 'notes', 'dateUnknown', 'introducerCode'].includes(key)
        && type !== 'employee' && p[key] !== undefined && p[key] !== null && p[key] !== '')
        .map(({ label, key, type }) => [
          label, type === 'json' ? JSON.stringify(p[key]) : key === 'foundDate' && p.dateUnknown ? '미기록' : String(p[key]),
        ]);
      if (title === '기본 정보' && p.hasPhone) rows.push(['연락처', `끝 네 자리 ${p.phoneLast4}`]);
      if (title === '찾은 정보' && p.dateUnknown && !p.foundDate) rows.unshift(['찾B 날짜', '미기록']);
      if (title === '찾은 정보' && p.dropoutDate) rows.push(['탈락일', p.dropoutDate]);
      const notes = title === '메모·사용자 정의' && p.notes;
      return rows.length || notes ? h('section', { class: 'record-detail-section' }, h('h4', { text: title }),
        rows.length ? detailGrid(rows) : null, notes ? h('p', { class: 'record-detail-note', text: p.notes }) : null) : null;
    });
    const stages = canonical ? null : detailTimeline(ctx, '단계의 여정', 'history', p.id, '단계 이동 기록이 없습니다.', (entry) => {
      const from = entry.fromValue ? (stageLabel[entry.fromValue] || entry.fromValue) + ' → ' : '';
      return h('article', { class: 'record-timeline-item' }, h('strong', { text: from + (stageLabel[entry.toValue] || entry.toValue || '단계 이동') }),
        h('p', { text: [businessTime(entry.effectiveAt), entry.actorName, entry.reason].filter(Boolean).join(' · ') }));
    }, 'STAGE');
    const activities = canonical ? null : detailTimeline(ctx, '활동 기록', 'activities', p.id, '활동 기록이 없습니다.', (entry) =>
      h('article', { class: 'record-timeline-item' },
        h('strong', { text: [entry.date, entry.type, entry.minutes ? entry.minutes + '분' : ''].filter(Boolean).join(' · ') }),
        h('p', { text: [entry.worker, entry.place, entry.memo].filter(Boolean).join(' · ') })));
    const lifecycle = canonical ? null : detailTimeline(ctx, '탈락 · 복귀 이력', 'history', p.id, '탈락이나 복귀 기록이 없습니다.', (entry) =>
      h('article', { class: 'record-timeline-item' },
        h('strong', { text: HISTORY_LABEL[entry.type] || STATUS_LABEL[entry.toValue] || '상태 변경' }),
        h('p', { text: [businessTime(entry.effectiveAt), entry.actorName, entry.reason].filter(Boolean).join(' · ') })), 'STATUS');
    editor.show(h('section', { class: 'record-form' }, hero, sections, stages, activities, lifecycle,
      h('div', { class: 'record-dialog-actions actions' },
        canWrite && !p.deleted ? action('대상자 수정', () => showForm(p), 'primary') : null,
        canWrite && canonical ? action(p.deleted ? '삭제 취소' : '대상자 삭제', () => showCanonicalDeletion(p),p.deleted?'':'danger') : null,
        dailyTarget,
        action('닫기', editor.close, '', { 'aria-label': '대상자 상세 닫기' }))));
  }

  async function showForm(person) {
    if (canonical) {
      const [regionCode, districtCode] = (person ? districtKey(person) : filters.district).split('|');
      return openTargetEditor(ctx,{ regionCode,districtCode },person?.id,load);
    }
    const editing = Boolean(person);
    const { controls, nodes } = buildControls(ctx, options, person);
    const previousDistrict = editing ? districtKey(person) : '';
    const optionsForDistrict = editing && !districtOptions.some(([key]) => key === previousDistrict)
      ? [['', districtLabel(person)], ...districtOptions] : districtOptions;
    const district = select(optionsForDistrict, editing ? previousDistrict : districtOptions[0]?.[0]);
    const stage = select(options.stages.map((s) => [s, stageLabel[s] || s]), person?.stageId || options.stages[0], { disabled: editing });
    let originalPhone = '';
    try {
      if (editing && person.hasPhone) originalPhone = (await ctx.api.get(`${base(ctx)}/items/${person.id}/edit-phone`)).phone;
    } catch (error) { ctx.toast(errorMessage(error), 'error'); return; }
    if (!root.isConnected) return;
    const phone = h('input', { type: 'tel', autocomplete: 'off', value: originalPhone, maxlength: 30, placeholder: '010-0000-0000' });
    const wasDropped = person?.status === 'dropped';
    const lifecycle = select([['active', '아니오 · 진행'], ['dropped', '예 · 탈락']], wasDropped ? 'dropped' : 'active', { disabled: wasDropped });
    const dropoutDate = h('input', { type: 'date', max: today(), value: person?.dropoutDate || '' });
    const dropField = field('탈락일자', dropoutDate);
    function syncLifecycle() {
      const dropped = lifecycle.value === 'dropped';
      dropField.hidden = !dropped;
    }
    lifecycle.addEventListener('change', syncLifecycle);
    syncLifecycle();
    editor.show(h('section', { class: 'record-form' }, h('h3', { class: 'record-form-title', text: editing ? '대상자 수정' : '대상자 등록' }),
      h('div', { class: 'grid2' }, field('구역(지역+구역) *', district), field('단계 *', stage, editing ? '단계는 [단계 이동]으로 바꿉니다.' : ''),
        phone ? field('연락처', phone, '저장 후에는 끝 네 자리만 표시됩니다.') : null),
      nodes,
      h('div', { class: 'grid2' }, field('탈락 여부', lifecycle), dropField),
      h('div', { class: 'record-dialog-actions actions' }, h('button', {
        class: 'btn primary', type: 'button', text: '저장',
        onclick: run(ctx, async () => {
          const values = {};
          for (const [key, control] of Object.entries(controls)) values[key] = readControl(control);
          if (!values.name) throw new Error('이름: 필수 항목입니다.');
          const nextDropDate = lifecycle.value === 'dropped' ? dropoutDate.value : '';
          if (lifecycle.value === 'dropped' && !nextDropDate && (!wasDropped || person.dropoutDate)) throw new Error('탈락일자를 입력해 주세요.');
          if (wasDropped && lifecycle.value !== 'dropped') throw new Error('탈락한 건은 복귀할 수 없습니다. 새 건으로 등록해 주세요.');
          const [regionCode, districtCode] = district.value.split('|');
          if (editing) {
            // 바뀐 필드만 보낸다(안 보낸 필드는 서버에서 그대로 유지된다). rowVersion 으로 동시 수정 충돌을 막는다.
            const patch = { rowVersion: person.rowVersion };
            for (const [key, control] of Object.entries(controls)) {
              if (!same(values[key], originalOf(control))) patch[key] = values[key];
            }
            if (district.value && district.value !== previousDistrict) { patch.regionCode = regionCode; patch.districtCode = districtCode; }
            if (originalPhone !== phone.value.trim()) patch.phone = phone.value.trim();
            if (nextDropDate !== (person.dropoutDate || '')) patch.dropoutDate = nextDropDate;
            if (Object.keys(patch).length === 1) { ctx.toast('바뀐 내용이 없습니다.', 'info'); return false; }
            await ctx.api.put(`${base(ctx)}/items/${person.id}/editor`, patch);
          } else {
            const body = { regionCode, districtCode, stageId: stage.value };
            for (const [key, value] of Object.entries(values)) {
              if (value !== null && value !== false) body[key] = value;
              if (key === 'dateUnknown' && value) body[key] = true;
            }
            if (phone && phone.value.trim()) body.phone = phone.value.trim();
            if (nextDropDate) body.dropoutDate = nextDropDate;
            await ctx.api.post(`${base(ctx)}/items`, body);
            if (phone) phone.value = '';
          }
          editor.close();
        }, '저장했습니다.', load),
      }), action('취소', editor.close, ''))));
  }

  function showPhone(person) {
    // 현재 연락처 원문은 서버도 화면도 알려 주지 않는다. 새 번호를 입력해 바꾸거나 지울 수만 있다.
    const phone = h('input', { type: 'tel', autocomplete: 'off', maxlength: 30, placeholder: '새 번호 입력' });
    editor.show(h('section', { class: 'record-form' }, h('h3', { class: 'record-form-title', text: `연락처 변경 · ${person.name}` }),
      h('p', { class: 'muted', text: person.hasPhone ? `현재 등록됨(끝 네 자리 ${person.phoneLast4})` : '등록된 연락처 없음' }),
      field('새 연락처', phone, '서버에서 암호화해 저장하며 화면에는 끝 네 자리만 표시됩니다.'),
      h('div', { class: 'record-dialog-actions actions' },
        h('button', {
          class: 'btn primary', type: 'button', text: '변경',
          onclick: run(ctx, async () => {
            if (!phone.value.trim()) throw new Error('새 연락처를 입력해 주세요. 지우려면 [연락처 지우기]를 누르세요.');
            await ctx.api.put(`${base(ctx)}/items/${person.id}/phone`, { phone: phone.value.trim(), rowVersion: person.rowVersion });
            phone.value = '';
            editor.close();
          }, '연락처를 변경했습니다.', load),
        }),
        person.hasPhone ? h('button', {
          class: 'btn danger', type: 'button', text: '연락처 지우기',
          onclick: () => confirmAction('저장된 연락처를 지울까요?')
            && run(ctx, async () => { await ctx.api.put(`${base(ctx)}/items/${person.id}/phone`, { phone: null, rowVersion: person.rowVersion }); editor.close(); }, '연락처를 지웠습니다.', load)(),
        }) : null,
        action('취소', () => { phone.value = ''; editor.close(); }, ''))));
  }

  function showStage(person) {
    const stage = select(options.stages.filter((s) => s !== person.stageId).map((s) => [s, stageLabel[s] || s]), '');
    const day = h('input', { type: 'date', max: today(), value: today() });
    const time = h('input', { type: 'time' });
    const reason = h('input', { type: 'text', maxlength: 2000 });
    editor.show(h('section', { class: 'record-form' }, h('h3', { class: 'record-form-title', text: `단계 이동 · ${person.name}` }),
      h('p', { class: 'muted', text: '현재 ' + (stageLabel[person.stageId] || person.stageId || '단계 미기록') }),
      h('div', { class: 'grid2' }, field('이동할 단계', stage), field('적용일', day), field('적용 시각(선택, 한국 시간)', time), field('사유', reason)),
      h('div', { class: 'record-dialog-actions actions' }, h('button', {
        class: 'btn primary', type: 'button', text: '이동',
        onclick: run(ctx, async () => {
          await ctx.api.post(`${base(ctx)}/items/${person.id}/stage`, {
            stageId: stage.value, effectiveDate: day.value, effectiveTime: time.value || null, reason: reason.value, rowVersion: person.rowVersion,
          });
          editor.close();
        }, '단계를 이동했습니다.', load),
      }), action('취소', editor.close, ''))));
  }

  function showLifecycle(person, path, label) {
    const day = h('input', { type: 'date', max: today(), value: today() });
    const reason = h('input', { type: 'text', maxlength: 2000 });
    editor.show(h('section', { class: 'record-form' }, h('h3', { class: 'record-form-title', text: `${label} 등록 · ${person.name}` }),
      h('div', { class: 'grid2' }, field(`${label}일`, day), field('사유', reason)),
      h('div', { class: 'record-dialog-actions actions' }, h('button', {
        class: 'btn primary', type: 'button', text: label,
        onclick: run(ctx, async () => {
          await ctx.api.post(`${base(ctx)}/items/${person.id}/${path}`, { effectiveDate: day.value, reason: reason.value, rowVersion: person.rowVersion });
          editor.close();
        }, `${label} 처리했습니다.`, load),
      }), action('취소', editor.close, ''))));
  }

  const q = h('input', { type: 'search', placeholder: canonical ? '대상자·인도자·교사 이름' : '이름·식별번호', maxlength: 100 });
  const stage = select([['', '전체 단계'], ...options.stages.map((s) => [s, stageLabel[s] || s])], '');
  const status = select([['', '전체 상태'], ['active', '진행'], ['dropped', '탈락']], '');
  const district = select([['', '전체 구역'], ...districtOptions], '');
  const last4 = h('input', { type: 'text', inputmode: 'numeric', maxlength: 4, pattern: '[0-9]{4}', placeholder: '연락처 끝 4자리', autocomplete: 'off' });
  const from = h('input', { type: 'date' });
  const to = h('input', { type: 'date' });
  const deleted = h('input', { type: 'checkbox' });
  const readFilters=()=>{
    Object.assign(filters, { q: q.value.trim(), stageId: stage.value, status: status.value, district: district.value, phoneLast4: last4.value.trim(),
      foundFrom: from.value, foundTo: to.value, includeDeleted: deleted.checked });
  };
  seedQueryPeriod(ctx,'people-query',{from,to},{today:today()},'today');
  const remembered=ctx.viewState?.bind('people-query',{q,stage,status,district,last4,from,to,deleted},{afterRestore:readFilters});
  readFilters();
  const apply = () => {
    remembered?.capture();readFilters();
    run(ctx, pages.reset)();
  };
  const detailed = h('details', { class: 'record-filter-more' },
    h('summary', {}, icon('filter'), '상세 조건'),
    h('div', { class: 'record-filter-grid' },
      field('구역', district), field('진행 상태', status), field('연락처 끝 4자리', last4),
      h('label', { class: 'record-filter-checkbox' }, deleted, '삭제 포함')));
  const filterForm = h('form', {
    class: 'panel record-filters', 'aria-label': '대상자 검색 조건',
    onsubmit: (event) => { event.preventDefault(); apply(); },
    onreset: () => {
      // 기본값 복원 뒤 조회해 날짜와 상세 조건까지 함께 초기화한다.
      setTimeout(apply, 0);
    },
  }, h('div', { class: 'record-filter-primary' },
    field('통합 검색', q), field('현재 단계', stage),
    h('div', { class: 'record-date-range', role: 'group', 'aria-label': '찾B 날짜 범위' },
      field('찾B 날짜(부터)', from), h('span', { 'aria-hidden': 'true', text: '—' }), field('찾B 날짜(까지)', to)),
    h('button', { class: 'btn primary', type: 'submit' }, icon('search'), '조회')), detailed, dateShortcuts(ctx, from, to));
  addPageToolbar(ctx, [
    ctx.permissions.export ? h('button', {
      class: 'btn', type: 'button',
      onclick: run(ctx, () => ctx.api.download(`${base(ctx)}/export/items.xlsx?${query()}`, 'people.xlsx')),
    }, icon('download'), '엑셀 내보내기') : null,
    canWrite ? h('button', { class: 'btn primary', type: 'button', onclick: () => showForm(null) }, icon('plus'), '대상자 등록') : null,
    canOpenDaily ? h('a', { class: 'btn primary', ...programLinkAttrs('dailyEvangelism', { tab: 'targets' }) }, icon('people'), '전도일보에서 대상자 관리') : null,
  ]);
  root.append(filterForm, listHost, editor.dialog);
  if (!districtOptions.length) root.prepend(notice('warn', '배정된 구역이 없어 표시할 자료가 없습니다. 관리자에게 구역 배정을 요청해 주세요.'));
  await load();
}

// ---------------------------------------------------------------- 활동 기록
const ACTIVITY_FIELDS = [
  { key: 'date', label: '활동일 *', type: 'date', future: false },
  { key: 'startTime', label: '시작 시각', type: 'time' },
  { key: 'endTime', label: '종료 시각', type: 'time' },
  { key: 'minutes', label: '활동 시간(분)', type: 'number', min: 0, max: 1440, hint: '비우면 시작·종료로 계산합니다.' },
  { key: 'type', label: '활동 종류 *', type: 'text', max: 100 },
  { key: 'code', label: '활동 코드', type: 'text', max: 60 },
  { key: 'worker', label: '활동자 이름', type: 'text', max: 100 },
  { key: 'workerId', label: '활동자 ID', type: 'text', max: 60 },
  { key: 'workerCode', label: '활동자 구성원ID', type: 'text', max: 60 },
  { key: 'className', label: '반', type: 'text', max: 60 },
  { key: 'classification2', label: '분류2', type: 'text', max: 20 },
  { key: 'place', label: '장소', type: 'text', max: 200 },
  { key: 'sessionKey', label: '세션', type: 'text', max: 100 },
];

function activitySearchFields() {
  const worker = h('input', { type: 'search', name: 'worker', maxlength: 100, placeholder: '이름 일부' });
  const place = h('input', { type: 'search', name: 'place', maxlength: 200, placeholder: '장소명 일부' });
  return {
    controls:{worker,place},
    fields: [field('인도자명(활동자)', worker), field('활동 장소', place)],
    values: () => ({ worker: worker.value.trim(), place: place.value.trim() }),
  };
}

async function mountActivities(ctx) {
  const root = ctx.container;
  root.classList.add('records-surface');
  const options = await ctx.api.get(`${base(ctx)}/options`);
  if (options.timeSegmentsOnly) return mountActivityTimes(ctx, options);
  const canWrite = ctx.permissions.write;
  const people = await ctx.api.get('/api/programs/people/items').catch(() => null);
  const districtOptions = districtsAsOptions(options.districts);
  const districtLabel = labelDistrict(districtOptions);
  const personName = (id) => (people || []).find((p) => p.id === id)?.name || '대상자 정보 없음';
  const filters = { personId: '', standalone: '', district: '', from: '', to: '' };
  const search = activitySearchFields();
  const editor = recordDialog('activities');
  const summaryHost = h('div');
  const listHost = h('div');

  function query() {
    const params = new URLSearchParams();
    if (filters.personId) params.set('personId', filters.personId);
    if (filters.standalone) params.set('standalone', filters.standalone);
    if (filters.worker) params.set('worker', filters.worker);
    if (filters.place) params.set('place', filters.place);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.district) {
      const [region, district] = filters.district.split('|');
      params.set('regionCode', region);
      params.set('districtCode', district);
    }
    return params;
  }

  const pages = pageList(ctx, listHost, query, '건', (activities) => recordTable([
      { label: '날짜', key: 'date' },
      { label: '활동자 · 조직', render: (a) => h('div', { class: 'record-person' },
        action(a.worker || a.workerCode || '활동자 미기록', () => showDetail(a), 'record-person-link'),
        h('small', { class: 'muted', text: districtLabel(a) + (a.className ? ' · ' + a.className : '') })) },
      { label: '활동 장소', key: 'place' },
      { label: '시간', render: (a) => [a.startTime, a.endTime].filter(Boolean).join('–') + (a.minutes ? ` (${a.minutes}분)` : '') },
      { label: '활동 종류', render: (a) => a.type ? badge(a.type, 'record-stage') : '—' },
      { label: '활동 메모', key: 'memo' }, { label: '분류2', key: 'classification2' },
      { label: '대상자', render: (a) => (a.standalone ? badge('독립 활동', 'warn') : personName(a.personId)) },
      { label: '세션', key: 'sessionKey' },
      ...(canWrite ? [{ label: '관리', render: (a) => h('div', { class: 'actions' },
        h('button', { class: 'btn small', type: 'button', text: '수정', onclick: () => showForm(a) }),
        h('button', {
          class: 'btn small danger', type: 'button', text: '삭제',
          onclick: () => confirmAction('이 활동 기록을 삭제할까요?') && run(ctx, () => ctx.api.del(`${base(ctx)}/items/${a.id}?rowVersion=${a.rowVersion}`), '삭제했습니다.', load)(),
        })) }] : []),
    ], activities, '활동 목록', '조건에 맞는 활동 기록이 없습니다.', 1, showDetail), '활동 목록', '활동자 이름을 누르거나 행을 더블클릭하면 상세정보를 볼 수 있습니다.');
  let summaryRequest = 0;
  function load(...args) {
    return preserveScrollPosition(ctx.container, () => loadData(...args));
  }

  async function loadData(reset = false) {
    const id = ++summaryRequest;
    const [summary] = await Promise.all([ctx.api.get(`${base(ctx)}/summary?${query()}`), reset ? pages.reset() : pages.load()]);
    if (id !== summaryRequest) return;
    clear(summaryHost).append(h('div', { class: 'record-activity-metrics' },
      [['대상자 활동', summary.personActivities, 'people'], ['독립 활동', summary.standaloneActivities, 'activity']].map(([label, metric, glyph]) =>
        h('article', { class: 'panel record-metric-card' }, h('h3', {}, label, icon(glyph)),
          h('strong', { text: metric.count.toLocaleString('ko-KR') }, h('small', { text: '건' })),
          h('p', { class: 'muted', text: '활동 시간 ' + metric.minutes.toLocaleString('ko-KR') + '분' })))));
  }

  function showDetail(activity) {
    const entries = [['대상자', activity.standalone ? '독립 활동' : personName(activity.personId)], ['구역', districtLabel(activity)],
      ...ACTIVITY_FIELDS.filter(({ key }) => activity[key] !== undefined && activity[key] !== null && activity[key] !== '')
        .map(({ key, label }) => [label.replace(' *', ''), activity[key]])];
    editor.show(h('section', { class: 'record-form' }, h('header', { class: 'record-detail-head' },
      h('span', { class: 'record-detail-avatar', 'aria-hidden': 'true', text: '활' }),
      h('div', {}, h('h3', { text: '활동 상세' }), h('p', { class: 'muted', text: [activity.date, activity.type].filter(Boolean).join(' · ') }))),
      detailGrid(entries), activity.memo ? h('p', { class: 'record-detail-note', text: activity.memo }) : null,
      h('div', { class: 'record-dialog-actions actions' }, canWrite ? action('활동 수정', () => showForm(activity), 'primary') : null,
        action('닫기', editor.close, '', { 'aria-label': '활동 상세 닫기' }))));
  }

  function showForm(activity) {
    const editing = Boolean(activity);
    const controls = {};
    const items = [];
    for (const spec of ACTIVITY_FIELDS) {
      const current = activity ? activity[spec.key] : undefined;
      const input = h('input', { type: spec.type, value: current ?? (spec.key === 'date' ? today() : ''), maxlength: spec.max, min: spec.min,
        max: spec.type === 'date' && spec.future === false ? today() : spec.type === 'number' ? spec.max : undefined });
      controls[spec.key] = { spec, input, original: current };
      items.push(field(spec.label, input, spec.hint));
    }
    const memo = h('textarea', { maxlength: 5000, text: activity?.memo || '' });
    const person = select([['', '대상자 없음(독립 활동)'], ...(people || []).map((p) => [p.id, `${p.name}${p.code ? ` (${p.code})` : ''}`])], activity?.personId || '', { disabled: editing });
    const district = select(districtOptions, activity?.regionCode ? `${activity.regionCode}|${activity.districtCode}` : districtOptions[0]?.[0], { disabled: editing });
    editor.show(h('section', { class: 'record-form' }, h('h3', { class: 'record-form-title', text: editing ? '활동 수정' : '활동 등록' }),
      h('div', { class: 'grid2' }, field('대상자', person, editing ? '대상자 연결은 바꿀 수 없습니다.' : '대상자를 고르지 않으면 독립 활동으로 저장됩니다.'),
        field('구역(독립 활동)', district, '대상자를 고르면 대상자의 구역이 쓰입니다.'), items),
      field('메모', memo),
      h('div', { class: 'record-dialog-actions actions' }, h('button', {
        class: 'btn primary', type: 'button', text: '저장',
        onclick: run(ctx, async () => {
          const values = {};
          for (const [key, control] of Object.entries(controls)) values[key] = readControl(control);
          values.memo = memo.value.trim() === '' ? null : memo.value.trim();
          if (editing) {
            const patch = { rowVersion: activity.rowVersion };
            for (const [key, value] of Object.entries(values)) {
              const original = key === 'memo' ? activity.memo ?? null : originalOf(controls[key]);
              if (!same(value, original === '' ? null : original)) patch[key] = value;
            }
            if (Object.keys(patch).length === 1) { ctx.toast('바뀐 내용이 없습니다.', 'info'); return false; }
            await ctx.api.put(`${base(ctx)}/items/${activity.id}`, patch);
          } else {
            const body = {};
            for (const [key, value] of Object.entries(values)) if (value !== null) body[key] = value;
            if (person.value) body.personId = person.value;
            else {
              const [regionCode, districtCode] = district.value.split('|');
              body.regionCode = regionCode;
              body.districtCode = districtCode;
            }
            await ctx.api.post(`${base(ctx)}/items`, body);
          }
          editor.close();
        }, '저장했습니다.', load),
      }), action('취소', editor.close, ''))));
  }

  const personFilter = select([['', '전체 대상자'], ...(people || []).map((p) => [p.id, p.name])], '');
  const from = h('input', { type: 'date' });
  const to = h('input', { type: 'date' });
  const districtFilter = select([['', '전체 구역'], ...districtOptions], '');
  const readFilters=()=>{
    Object.assign(filters, search.values(), { personId: personFilter.value, district: districtFilter.value, from: from.value, to: to.value });
  };
  seedQueryPeriod(ctx,'activities-query',{from,to},{today:today()},'today');
  const remembered=ctx.viewState?.bind('activities-query',{person:personFilter,district:districtFilter,...search.controls,from,to},{afterRestore:readFilters});
  readFilters();
  const apply = () => {
    remembered?.capture();readFilters();
    run(ctx, () => load(true))();
  };
  addPageToolbar(ctx, [canWrite ? h('button', { class: 'btn primary', type: 'button', onclick: () => showForm(null) }, icon('plus'), '활동 등록') : null]);
  root.append(h('form', { class: 'panel record-filters', 'aria-label': '활동 조회 조건',
    onsubmit: (event) => { event.preventDefault(); apply(); },
    onreset: () => setTimeout(apply, 0),
  }, h('div', { class: 'record-filter-primary' },
    field('대상자', personFilter), field('구역', districtFilter), search.fields,
    h('div', { class: 'record-date-range', role: 'group', 'aria-label': '활동 날짜 범위' },
      field('시작일', from), h('span', { 'aria-hidden': 'true', text: '—' }), field('종료일', to)),
    h('button', { class: 'btn primary', type: 'submit' }, icon('search'), '조회')), dateShortcuts(ctx, from, to)));
  if (canWrite && people === null) root.append(notice('warn', '대상자 목록을 읽을 권한이 없어 대상자 활동을 연결할 수 없습니다(독립 활동은 등록할 수 있습니다).'));
  root.append(listHost, summaryHost, editor.dialog);
  await load();
}

async function mountActivityTimes(ctx, options) {
  const root = ctx.container;
  const now = today();
  const pastWeek = new Date(Date.parse(now) - 6 * 86400000).toISOString().slice(0, 10);
  const districts = districtsAsOptions(options.districts);
  const districtLabel = labelDistrict(districts);
  const district = select([['', '전체 구역'], ...districts], '');
  const search = activitySearchFields();
  const from = h('input', { type: 'date', value: pastWeek });
  const to = h('input', { type: 'date', value: now });
  const rangeError = h('div', { 'aria-live': 'polite' });
  const summary = h('div', { class: 'record-activity-metrics record-time-metrics' });
  const summaryStatus = h('div', { class: 'record-list-status', 'aria-live': 'polite' });
  const list = h('div');
  const editor = recordDialog('activity-time');
  const number = new Intl.NumberFormat('ko-KR');
  const formatMinutes = (value) => {
    if (value === null || value === undefined) return '미기록';
    if (value < 60) return number.format(value) + '분';
    const hours = number.format(Math.floor(value / 60)) + '시간';
    return value % 60 ? hours + ' ' + (value % 60) + '분' : hours;
  };
  const intervalLabel = (row) => row.startTime && row.endTime
    ? row.startTime + '–' + row.endTime + (row.endTime < row.startTime ? ' (다음 날)' : '')
    : '미기록';
  let filters = new URLSearchParams({ from: pastWeek, to: now });
  let summaryId = 0;
  const query = () => new URLSearchParams(filters);
  const canOpen = ctx.me?.permissions?.afterAll?.read && ctx.me?.menus?.some((menu) => menu.programId === 'afterAll');
  const editTime = id => editActivityTime(ctx,id,district.value,districts,() => Promise.all([loadSummary(),pages.load()]));
  const reportLink = () => h('a', { ...programLinkAttrs('afterAll'), class: 'btn small' }, icon('file'), '사후 분석 열기');
  const pages = pageList(ctx, list, query, '건', (rows) => recordTable([
    { label: '활동일', key: 'date' },
    { label: '활동자 · 조직', render: (row) => h('div', { class: 'record-person' },
      action(row.worker || '활동자 미기록', () => showDetail(row), 'record-person-link'),
      h('small', { class: 'muted', text: districtLabel(row) })) },
    { label: '활동 장소', key: 'place' },
    { label: '활동 시각', render: intervalLabel },
    ...(ctx.permissions.write ? [{ label: '관리', render: row => action('수정',() => editTime(row.id)) }] : []),
    { label: '기록 시간', render: (row) => formatMinutes(row.minutes) },
    { label: '활동 종류', render: (row) => row.type ? badge(row.type, 'record-stage') : '—' },
  ], rows, '일별 활동시간', '조건에 맞는 활동 시간 기록이 없습니다.', 1, showDetail), '활동 시간 목록', '활동자 이름을 누르거나 행을 더블클릭하면 기록한 시간과 장소를 볼 수 있습니다.');

  function showDetail(row) {
    editor.show(h('section', { class: 'record-form' },
      h('header', { class: 'record-detail-head' },
        h('span', { class: 'record-detail-avatar', 'aria-hidden': 'true', text: '활' }),
        h('div', {}, h('h3', { text: '활동 시간 상세' }), h('p', { class: 'muted', text: row.worker || '활동자 미기록' }))),
      detailGrid([['활동일', row.date], ['구역', districtLabel(row)],
        ['장소', row.place], ['활동 시각', intervalLabel(row)], ['기록 시간', formatMinutes(row.minutes)],
        ['활동 종류', row.type]]),
      h('div', { class: 'record-dialog-actions actions' }, canOpen ? reportLink() : null,
        action('닫기', editor.close, ''))));
  }

  function loadSummary() {
    return preserveScrollPosition(ctx.container, loadSummaryData);
  }

  async function loadSummaryData() {
    const id = ++summaryId;
    summaryStatus.replaceChildren(h('p', { class: 'muted', text: '시간을 집계하는 중…' }));
    try {
      const result = await ctx.api.get(`${base(ctx)}/summary?${query()}`);
      if (id !== summaryId) return;
      const metric = result.timeSegments;
      summary.replaceChildren(
        metricCard('기록 시간 합계', formatMinutes(metric.minutes), '입력된 시간 구간의 합계', 'clock'),
        metricCard('활동 시간 기록', number.format(metric.count) + '건', '시간 구간 수', 'activity'),
        metricCard('시각 확인 필요', number.format(metric.missingTimeCount) + '건', '시간을 계산할 수 없는 구간', 'search'));
      clear(summaryStatus);
    } catch (error) {
      if (id === summaryId) summaryStatus.replaceChildren(recordFeedback(ctx, error, loadSummary, summary.hasChildNodes()));
    }
  }

  function metricCard(label, value, description, glyph) {
    return h('article', { class: 'panel record-metric-card' }, h('h3', {}, label, icon(glyph)),
      h('strong', { text: value }), h('p', { class: 'muted', text: description }));
  }

  function useDates(start, end) {
    from.value = start;
    to.value = end;
    for(const control of [from,to])control.dispatchEvent(new Event('input',{bubbles:true}));
    apply();
  }

  const yesterday = calendarPeriod('yesterday',0,now)[0];
  const presets = [[yesterday,yesterday,'어제'], [now, now, '오늘'], [pastWeek, now, '최근 7일'], ['', '', '전체 기간']].map(([start, end, text]) =>
    [start, end, action(text, () => useDates(start, end), 'small', { 'aria-pressed': 'false' })]);
  seedQueryPeriod(ctx,'activity-time-query',{from,to},{today:today()},'today');
  const remembered=ctx.viewState?.bind('activity-time-query',{district,...search.controls,from,to});

  function apply(resume = false) {
    if (from.value && to.value && from.value > to.value) {
      rangeError.replaceChildren(notice('warn', '종료일은 시작일과 같거나 이후여야 합니다.'));
      to.focus();
      return;
    }
    clear(rangeError);
    remembered?.capture();
    filters = new URLSearchParams();
    for (const [key, value] of Object.entries(search.values())) if (value) filters.set(key, value);
    if (from.value) filters.set('from', from.value);
    if (to.value) filters.set('to', to.value);
    if (district.value) {
      const [regionCode, districtCode] = district.value.split('|');
      filters.set('regionCode', regionCode);
      filters.set('districtCode', districtCode);
    }
    for (const [start, end, button] of presets) {
      button.setAttribute('aria-pressed', String(from.value === start && to.value === end));
    }
    return Promise.all([loadSummary(), resume ? pages.load() : pages.reset()]);
  }

  addPageToolbar(ctx, [ctx.permissions.write ? h('button',{type:'button',class:'btn primary',onclick:() => editTime(null)},icon('plus'),'활동 등록') : null,
    canOpen ? reportLink() : null]);
  root.append(h('form', { class: 'panel record-filters', 'aria-label': '활동 시간 조회 조건',
    onsubmit: (event) => { event.preventDefault(); apply(); },
  }, h('div', { class: 'record-filter-primary' }, field('구역', district), search.fields,
    h('div', { class: 'record-date-range', role: 'group', 'aria-label': '활동 날짜 범위' },
      field('시작일', from), h('span', { 'aria-hidden': 'true', text: '—' }), field('종료일', to)),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'submit' }, icon('search'), '조회'))),
    h('div', { class: 'actions record-time-presets' }, presets.map((preset) => preset[2]),action('조건 초기화',()=>{
      district.value='';for(const control of Object.values(search.controls))control.value='';useDates(pastWeek,now);
    },'small ghost')), rangeError),
    list, summaryStatus, summary, editor.dialog);
  await apply(true);
}

// ---------------------------------------------------------------- 변경 이력
async function mountHistory(ctx) {
  const host = h('div');
  const options = await ctx.api.get(`${base(ctx)}/options`);
  const districtLabel = labelDistrict(districtsAsOptions(options.districts));
  const personFilter = h('input', { type: 'text', inputmode: 'numeric', placeholder: '대상자 번호(선택)', maxlength: 19 });
  const from = h('input', { type: 'date' });
  const to = h('input', { type: 'date' });
  const kind = select([['', '전체'], ...Object.entries(KIND_LABEL)], '');
  let filter = new URLSearchParams();
  const readFilters=()=>{filter=new URLSearchParams(Object.entries({personId:personFilter.value.trim(),from:from.value,to:to.value,kind:kind.value}).filter(([,value])=>value));};
  seedQueryPeriod(ctx,'history-query',{from,to},{today:today()},'today');
  const remembered=ctx.viewState?.bind('history-query',{person:personFilter,from,to,kind},{afterRestore:readFilters});
  readFilters();
  const pages = pageList(ctx, host, () => new URLSearchParams(filter), '건', (entries) => table([
      { label: '기록 시각', render: (e) => seoul(e.recordedAt) },
      { label: '적용 시각', render: (e) => businessTime(e.effectiveAt) + (e.timeUnknown ? ' (시각 미상)' : '') },
      { label: '구분', render: (e) => KIND_LABEL[e.kind] || e.kind },
      { label: '종류', render: (e) => HISTORY_LABEL[e.type] || e.type }, { label: '구역', render: districtLabel },
      { label: '대상자', key: 'personId' }, { label: '이전', key: 'fromValue' }, { label: '이후', key: 'toValue' },
      { label: '사유', key: 'reason' }, { label: '처리자', key: 'actorName' },
    ], entries));
  const apply = run(ctx, () => {
    remembered?.capture();readFilters();
    return pages.reset();
  });
  ctx.container.append(h('div', { class: 'panel' }, h('div', { class: 'row' }, field('대상자 번호', personFilter),
    field('구분', kind), field('시작일', from), field('종료일', to), h('button', { class: 'btn', type: 'button', text: '조회', onclick: apply }),
    action('조건 초기화',()=>{personFilter.value=from.value=to.value=kind.value='';void apply();},'ghost'))), host);
  await pages.load();
}

// ---------------------------------------------------------------- 단계 이동 분석
async function mountStages(ctx) {
  const endPoint = `${base(ctx)}/data/options`;
  let options;
  try {
    options = await ctx.api.get(endPoint);
  } catch (error) {
    if (error.status !== 404 && error.status !== 501) throw error;
  }
  if (options) return (await import('./stage-flow.js')).mountStageFlow(ctx, options);

  const from = h('input', { type: 'date' });
  const to = h('input', { type: 'date' });
  seedQueryPeriod(ctx,'legacy-stage-query',{from,to},{today:today()},'today');
  const remembered=ctx.viewState?.bind('legacy-stage-query',{from,to});
  const host = h('div');
  function load() {
    return preserveScrollPosition(ctx.container, loadData);
  }

  async function loadData() {
    remembered?.capture();
    const params = new URLSearchParams();
    if (from.value) params.set('from', from.value);
    if (to.value) params.set('to', to.value);
    const summary = await ctx.api.get(`${base(ctx)}/summary?${params}`);
    clear(host).append(h('p', { text: `단계 이동 ${summary.total}건` }), table([
      { label: '이동', key: 'name' }, { label: '건수', key: 'count' },
    ], Object.entries(summary.transitions).map(([name, count]) => ({ name, count }))));
  }
  ctx.container.append(h('div', { class: 'panel' }, h('div', { class: 'row' }, field('시작일', from), field('종료일', to),
    h('button', { class: 'btn', type: 'button', text: '조회', onclick: run(ctx, load) }),
    action('조건 초기화',()=>{from.value=to.value='';void run(ctx,load)();},'ghost'))), host);
  await load();
}
