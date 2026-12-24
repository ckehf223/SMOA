import { showAssignmentText } from './calling-manpik.js';
import { attemptFields, attemptForm } from './calling-attempt-form.js';
import { createResultOptions, createResultSelect } from './calling-result-select.js';
import { clear, errorMessage, h, notice } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';
import { tablePagination } from '../js/table-viewport.js';
import { openMemberPicker } from './member-picker.js';
import { showCallingPopover } from './calling-popover.js';
import { callingMessage, isManpikResult, koreaDay, myTasks, previousResult } from './calling-distribute-model.js';
import { openResultMessageDialog } from './calling-message-dialog.js';

// 내 콜링(콜링자용): 공용 콜링 계정으로 들어와 자기 이름을 골라 맡은 건을 차례로 처리한다.
// 배분은 팀장용 "콜링 배분 관리" 메뉴에서 한다. 결과는 콜링시트와 같은 기록이며 권한·구역은 이 메뉴의 것만 쓴다.
const SHEET = '/api/programs/callingDistribute';
const STORE = 'smoa.calling-distribute.v1';
const PAGE_SIZE = 200;
const MAX_PAGES = 10;

const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const params = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v != null && v !== false));
const label = code => `${code}차`;
const tag = (value, color = notionColor(value)) => value
  ? h('span', { class:'calling-notion-tag ' + color, text:value, title:value }) : null;
/** 보안 정책상 style 속성 대신 CSSOM으로 너비를 준다. */
function progressBar(pct, wide = false) {
  const fill = h('span');
  fill.style.width = `${pct}%`;
  return h(wide ? 'div' : 'span', { class: wide ? 'cd-bar cd-bar-wide' : 'cd-bar', role: 'progressbar', 'aria-label':'콜링 완료율', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
}

export async function mount(ctx) {
  const { toast } = ctx;
  const accountKey = STORE + '.' + encodeURIComponent(ctx.me.accountId);
  const load = () => { try { return JSON.parse(localStorage.getItem(accountKey)) || {}; } catch { return {}; } };
  const save = patch => { try { localStorage.setItem(accountKey, JSON.stringify({ ...load(), ...patch })); } catch {} };
  if (ctx.programId !== 'callingDistribute') throw Error('내 콜링 메뉴를 다시 열어 주세요.');
  for (const href of ['/assets/css/calling-sheet.css', '/assets/css/calling-sheet-notion.css', '/assets/css/calling-distribute.css'])
    if (!document.querySelector('link[href="' + href + '"]')) document.head.append(h('link', { rel:'stylesheet', href }));
  const editorHost = h('div', { class:'calling-sheet-module calling-sheet-notion cd-editor-host' });
  const root = ctx.container;
  root.classList.add('calling-distribute');
  root.append(notice('info', '콜링시트 정보를 불러오는 중입니다.'));
  let opts;
  try { opts = await ctx.api.get(`${SHEET}/options`); }
  catch (error) {
    clear(root).append(notice('error', error.status === 403
      ? '내 콜링 메뉴 권한이 필요합니다.' : errorMessage(error)));
    return;
  }
  const resultOptions = await createResultOptions({ api:ctx.api, codes:opts.resultCodes, base:SHEET+'/result-options',
    colors:opts.resultColors,root,host:editorHost,signal:ctx.signal });
  const resultTag = value => resultOptions.colors?.tag(value) || tag(value);
  const districtNames = new Map((opts.districts || []).map(d => [`${d.regionCode}|${d.districtCode}`, d.name]));
  const districtName = row => districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미지정';
  const canRecord = opts.canRecordAttempts === true;
  const today = opts.today || koreaDay();

  async function members(q) {
    const rows = await ctx.api.get(`${SHEET}/members?${params({ q, limit: 500 })}`);
    return rows.map(row => ({ ...row, id: String(row.id), group: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미입력',
      detail: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '' }));
  }
  function pickMember({ title, trigger, selected = '', onSelect }) {
    openMemberPicker({ host: editorHost, title, trigger, selected, emptyLabel: '', loadOptions: members, onSelect,
      compact: true, showPopup: showCallingPopover });
  }
  async function worksheet(query, signal) {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      signal.throwIfAborted();
      const result = await ctx.api.get(`${SHEET}/worksheet?${params({ ...query, size: PAGE_SIZE, page })}`, { signal });
      items.push(...(result.items || []));
      if (items.length >= Number(result.total || 0) || !(result.items || []).length) return { items, total: Number(result.total || items.length) };
    }
    return { items, total: items.length, truncated: true };
  }
  // ---------------- 내 콜링 ----------------
  // 노션 데이터베이스처럼: 위에 콜링자·진행률, 보기 탭(전체·미진행·완료), 기간·이름 도구, 표, 아래 페이지 번호.
  async function mineTab(host) {
    let me = load().me || null;
    const canPreview = canRecord || opts.canExport;
    const COLUMNS = [
      ['status','상태',74,'clock'], ['round','차수',60,'sum'], ['name','대상자',138,'file'],
      ['result','이번 결과',132,'enumChoice'], ['previous','이전 결과',128,'enumChoice'],
      ['result-notes','결과 특이사항',188,'textLines'], ['age','나이',58,'number'], ['residence','거주지',124,'textLines'],
      ['notes','콜링 특이사항',182,'textLines'], ['district','구역',86,'sum'], ['introducer','인도자',106,'people'],
    ];
    if (canPreview) COLUMNS.push(['manpik','만픽 추출',108,'send']);
    const PER_PAGE = 10;
    const from = h('input', { type: 'date', value: koreaDay(new Date(), -6), 'aria-label': '배분일 시작' });
    const to = h('input', { type: 'date', value: today, 'aria-label': '배분일 끝' });
    const name = h('input', { type: 'search', maxlength: 100, placeholder: '대상자 이름 검색', autocomplete: 'off', 'aria-label': '대상자 이름 검색' });
    // 편의 버튼: [표시, 시작(오늘 기준 며칠 전), 끝(며칠 전)]
    const firstOfMonth = today.slice(0, 8) + '01';
    const quick = [['오늘', 0, 0], ['어제', 1, 1], ['최근 3일', 2, 0], ['최근 7일', 6, 0], ['이번 달', null, 0], ['최근 30일', 29, 0]];
    const quickBar = h('div', { class: 'cd-quick', role: 'group', 'aria-label': '조회 기간 빠른 선택' }, quick.map(([text, start, end]) =>
      h('button', { type: 'button', class: 'cd-quick-btn', text, onclick: () => {
        from.value = start == null ? firstOfMonth : koreaDay(new Date(), -start);
        to.value = koreaDay(new Date(), -end);
        search();
      } })));
    const head = h('header', { class: 'cd-head' });
    const tabs = h('div', { class: 'cd-kpis', role: 'tablist', 'aria-label': '처리 현황' });
    const tools = h('div', { class: 'cd-tools' },
      h('div', { class: 'cd-range', role: 'group', 'aria-label': '배분일' }, h('span', { class: 'cd-tool-label', text: '배분일' }), from, h('span', { class: 'cd-range-dash', text: '–' }), to),
      h('label', { class: 'cd-name-search' }, icon('search'), name),
      quickBar,
      h('div',{class:'cd-result-tools'},resultOptions.colors?.settingsButton(),
      h('button', { type: 'button', class: 'btn small cd-message-btn', onclick: () => {
        if (!me) return toast('콜링자를 먼저 골라 주세요.', 'error');
        const { id, name: callerName } = me;
        openResultMessageDialog(root, callerName, async (from, to) => {
          const rows = await ctx.api.get(`${SHEET}/result-message?${params({ callerEmployeeId: id, from, to })}`);
          const entries = rows.map(row => ({ ...row, district: districtName(row) }));
          return entries.length ? callingMessage({ callerName, withResults: true, entries }) : '';
        });
      } }, icon('copy'), '문자 복사')));
    const box = h('div', { class: 'cd-list-area' });
    host.append(head, tabs, tools, box);
    if (!canRecord) host.prepend(notice('warn', '이 계정은 내 콜링 쓰기 권한이 없어 조회만 할 수 있습니다.'));
    ctx.viewState?.bind('mine.filters', { from, to, name });
    const selectedView = ctx.viewState?.get('mine.view');
    let view = ['pending','done'].includes(selectedView) ? selectedView : 'all';
    let page = ctx.viewState?.page?.() || 1;
    let tasks = [];
    let shown = [];
    let request = 0;
    let listRequest;
    ctx.signal?.addEventListener('abort', () => { ++request; listRequest?.abort(); }, { once:true });
    const assignmentOf = x => x.row.rounds.find(r => String(r.code) === x.task.roundCode);
    const canCorrect = x => canRecord && !!x.task.result?.id && x.row.correctableRounds?.includes(x.task.roundCode);
    function markQuick() {
      for (const [i, [, start, end]] of quick.entries()) {
        const f = start == null ? firstOfMonth : koreaDay(new Date(), -start);
        quickBar.children[i].setAttribute('aria-pressed', String(from.value === f && to.value === koreaDay(new Date(), -end)));
      }
    }
    function search() {
      if (from.value && to.value && from.value > to.value) [from.value, to.value] = [to.value, from.value];
      page = 1;
      render();
    }
    name.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
    name.addEventListener('input', () => { page = 1; draw(); });
    from.addEventListener('change', search);
    to.addEventListener('change', search);
    function renderHead(pct = null, done = 0, total = 0) {
      const who = h('button', { type: 'button', class: 'cd-me-name', 'aria-label': me ? `${me.name} · 콜링자 바꾸기` : '콜링자 선택',
        onclick: e => pickMember({ title: '콜링자 선택', trigger: e.currentTarget, selected: me?.id || '', onSelect: row => {
          if (!row?.id) return; me = { id: row.id, name: row.name }; save({ me }); page = 1; renderHead(); render();
        } }) },
        h('span', { class: 'cd-avatar', 'aria-hidden': 'true', text: me ? me.name.slice(0, 1) : '?' }),
        h('span', { class:'cd-me-label', text: me ? me.name : '콜링자 선택' }), icon('down'));
      clear(head).append(...[who, pct == null ? null : h('div', { class: 'cd-rate' },
        h('span', { class: 'cd-rate-text' }, h('small', { text: `완료 ${done} / ${total}` }), h('strong', { text: `${pct}%` })),
        progressBar(pct, true))].filter(Boolean));
    }
    // 배분 시각은 UTC(ISO)로 오므로 한국 날짜로 바꾼다.
    const assignedDay = x => { const at = ((x.row.rounds || []).find(r => String(r.code) === x.task.roundCode) || {}).assignedAt; const d = at ? new Date(at) : null; return d && !Number.isNaN(d.getTime()) ? koreaDay(d, 0) : ''; };
    async function render() {
      const token = ++request;
      listRequest?.abort();
      listRequest = new AbortController();
      markQuick();
      if (!me) { renderHead(); clear(tabs); clear(box).append(h('div', { class: 'cd-empty' }, h('strong', { text: '콜링자를 먼저 골라 주세요' }), h('span', { text: '선택한 콜링자의 배분 내역이 보입니다. 선택한 이름은 이 기기에 저장됩니다.' }))); return; }
      tasks = []; shown = [];
      clear(box).append(h('div', { class: 'cd-empty', text: '내 콜링을 불러오는 중입니다.' }));
      let data;
      try {
        data = await worksheet({ callerEmployeeId: me.id, assignedFrom: from.value, assignedTo: to.value, sort: 'foundDate', dir: 'asc' }, listRequest.signal);
      } catch (error) {
        if (token === request) clear(box).append(notice('error', errorMessage(error)), btn('다시 조회', render));
        return false;
      }
      if (token !== request || !root.isConnected) return false;
      tasks = data.items.flatMap(row => myTasks(row, me.id, me.name, from.value, to.value).map(task => ({ row, task })))
        .sort((a, b) => Number(a.task.done) - Number(b.task.done) || assignedDay(b).localeCompare(assignedDay(a)));
      draw();
      return true;
    }
    function draw() {
      if (!me) return;
      const term = name.value.trim();
      const named = term ? tasks.filter(x => String(x.row.targetName || '').includes(term)) : tasks;
      const done = named.filter(x => x.task.done).length;
      const pending = named.length - done;
      const pct = named.length ? Math.round(done * 100 / named.length) : 0;
      renderHead(pct, done, named.length);
      shown = named.filter(x => view === 'all' || (view === 'done') === x.task.done);
      const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
      page = Math.min(Math.max(1, page), pages);
      ctx.viewState?.set('mine.view', view);
      ctx.viewState?.set('workspace.page', page);
      const kpi = (key, text, value, symbol, color) => h('button', {
        type:'button', role:'tab', class:'cd-kpi', 'aria-pressed':String(view === key), 'aria-selected':String(view === key),
        onclick:() => { view = key; page = 1; draw(); },
      }, icon(symbol), h('span', { text }), h('strong', { class:'calling-notion-tag ' + color, text:value }));
      clear(tabs).append(kpi('all', '전체', named.length, 'databaseTable', 'gray'),
        kpi('pending', '미진행', pending, 'clock', 'blue'), kpi('done', '완료', done, 'check', 'green'));
      const start = (page - 1) * PER_PAGE;
      const rows = shown.slice(start, start + PER_PAGE);
      const oldScroll = box.querySelector('.cd-table-wrap')?.scrollLeft || 0;
      const viewport = h('div', { class:'table-wrap cd-table-wrap', 'data-table-paging':'external',
        'data-table-key':'callingDistribute.mine.v2' + (canPreview ? '.preview' : ''), tabindex:0,
        role:'region', 'aria-label':'내 콜링 목록' });
      // 숨겨진 열도 원래 순번을 유지해 다른 탭의 열 너비와 이동 설정을 공유한다.
      const hiddenResult = view === 'pending' ? 'result' : view === 'done' ? 'previous' : null;
      const headers = COLUMNS.map(([key, title, width, symbol]) => {
        const header = h('th', { scope:'col', class:'cd-c-' + key,
          hidden:key === hiddenResult, 'data-grid-column-key':key, 'data-grid-no-sort':true }, icon(symbol), title);
        header.style.setProperty('--cd-column-width', String(width));
        return header;
      });
      viewport.append(h('table', { class:'cd-table', id:'cd-mine-rows', 'data-grid-fill':true },
          h('thead', {}, h('tr', {}, headers)),
          h('tbody', {}, rows.map((x, offset) => { const index = start + offset; return h('tr', { tabindex: 0,
            onclick: () => openTask(index), onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTask(index); } } },
            h('td', { class:'cd-c-status' }, x.task.done ? tag('완료', 'green') : tag('미진행', 'blue')),
            h('td', { class:'cd-c-round' }, tag(label(x.task.roundCode))),
            h('th', { scope:'row', class:'cd-c-name' }, h('button', { type:'button', class:'cd-name',
              'aria-label': `${x.row.targetName} ${label(x.task.roundCode)} ${canCorrect(x) ? "결과 수정" : x.task.done ? "결과 보기" : "결과 입력"}`,
              onclick:e => { e.stopPropagation(); openTask(index); } }, icon('file'), x.row.targetName || '(이름 없음)')),
            h('td', { class:'cd-c-result', hidden:hiddenResult === 'result' }, resultTag(x.task.result?.result)),
            h('td', { class:'cd-c-previous', hidden:hiddenResult === 'previous' }, resultTag(previousResult(x.row, x.task))),
            h('td', { class:'cd-c-result-notes', text:x.task.result?.notes || '', title:x.task.result?.notes || '' }),
            h('td', { class: 'cd-c-age', text: x.row.ageText || '' }),
            h('td', { class: 'cd-c-residence', text: x.row.residence || '' }),
            h('td', { class: 'cd-c-notes', text: x.row.notes || '', title: x.row.notes || '' }),
            h('td', { class: 'cd-c-district', text: districtName(x.row) }),
            h('td', { class: 'cd-c-introducer', text: x.row.introducerName || '' }),
            canPreview ? h('td', { class:'cd-c-manpik', onclick:e=>e.stopPropagation() }, previewButton(x)) : null);
          }))));
      clear(box).append(...[viewport, rows.length ? null
          : h('div', { class: 'cd-empty', text: term ? '이름이 맞는 대상이 없습니다.' : view === 'all' ? '이 기간에 선택한 콜링자에게 배분된 건이 없습니다.' : '해당하는 건이 없습니다.' }),
        shown.length ? h('div', { class: 'cd-pager' },
          h('small', { class: 'cd-pager-count', text: `${shown.length}건 중 ${start + 1}–${Math.min(start + PER_PAGE, shown.length)}` }),
          tablePagination({ page, pages, controls: 'cd-mine-rows', label: '내 콜링 페이지', onPage: value => { page = value; draw(); } })) : null].filter(Boolean));
      if (oldScroll) requestAnimationFrame(() => { viewport.scrollLeft = oldScroll; });
    }
    function previewButton(x, fields) {
      const available = () => isManpikResult(x.task.result?.result) &&
        (!fields || isManpikResult(fields.resultPicker.value));
      const preview = btn('만픽 추출', e => {
        e.stopPropagation();
        if (!available()) return;
        showAssignmentText(root, today, x.row, assignmentOf(x), fields?.read(), ctx);
      }, 'btn small cd-manpik');
      const update = () => {
        preview.disabled = !available();
        preview.title = preview.disabled ? '이 차수에 만픽 결과를 저장한 뒤 추출할 수 있습니다.' : '이 차수의 만픽 정보 추출';
      };
      fields?.resultPicker.control.addEventListener('change', update);
      update();
      return preview;
    }
    function openTask(index) {
      const x = shown[index];
      if (!x) return;
      const row = x.row, code = x.task.roundCode;
      const requestId = crypto.randomUUID();
      const history = Object.values(row.roundResults || {}).filter(call => call !== x.task.result).sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time)));
      const existing = x.task.result;
      const editing = canCorrect(x);
      const readOnly = !canRecord || (x.task.done && !editing);
      const fields = attemptFields({ roundLabel: label(code), assigned: assignmentOf(x), previous: existing,
        personal:true, createResultControl: (value, title) => createResultSelect({
          root: editorHost, store: resultOptions, value, label:title, required: !readOnly, disabled: readOnly,
        }) });
      const message = h('div', { role: 'status', tabindex: '-1' });
      const dialog = h('dialog', { class: 'panel calling-sheet-dialog calling-sheet-attempt-dialog cd-personal-attempt',
        'aria-label': row.targetName + ' · ' + label(code) + ' 결과', onclose: () => dialog.remove() });
      const prior = h('div', { class: 'calling-sheet-attempt-prior' },
        h('dl', { class: 'cd-info' }, [['구역', districtName(row)], ['연락처', row.phone || (row.phoneLast4 ? `끝 ${row.phoneLast4}` : '')], ['인도자', row.introducerName], ['찾기일', row.foundDate], ['나이', row.ageText], ['거주지', row.residence],
          ['선호 장소', tag(row.preferredPlace?.trim()) || '—'],
          ['컨설팅 주제', tag(row.consultTopic?.trim()) || (row.topicUnavailable ? '신청 원문 확인 불가' : '—')],
          ['비고', row.applicationRemarks], ['특이사항', row.notes], ['이전 결과', resultTag(previousResult(row, x.task))]]
          .filter(([, v]) => v).flatMap(([k, v]) => [h('dt', { text: k }), h('dd', {}, v)])),
        history.length ? h('details', { class: 'cd-history' }, h('summary', { text: `이전 통화 ${history.length}건` }),
          h('ul', {}, history.map(r => h('li', {},
            h('span', { class:'cd-history-meta' }, tag(r.roundLabel), resultTag(r.result),
              [r.date, r.time, r.caller].filter(Boolean).join(' · ')),
            r.details?.meetingDate || r.details?.meetingTime
              ? h('div', { text:['만남', r.details.meetingDate, r.details.meetingTime].filter(Boolean).join(' ') }) : null,
            r.notes ? h('div', { text:r.notes }) : null)))) : null,
        readOnly && canRecord ? notice('info', existing?.migrated
          ? '이관한 결과에는 연결된 통화 기록이 없습니다.'
          : '이 차수에 수정할 통화 기록이 없습니다.') : null,
        canPreview ? previewButton(x, fields) : null,
        editing ? btn('결과 초기화', () => submit(false, true), 'btn small danger') : null);
      const form = attemptForm({
        title: row.targetName + ' · ' + label(code) + ' 결과 ' + (editing ? '수정' : readOnly ? '보기' : '입력'),
        fields, prior, messages: message, readOnly, infoFirst:true,
        onsubmit: event => { event.preventDefault(); void submit(false); },
        actions: [
          readOnly ? null : h('button', { type:'submit', class:'btn primary', text:'결과 저장' }),
          !editing && !readOnly ? btn(shown.some((t, i) => i !== index && !t.task.done) ? '저장 후 다음' : '저장 후 마치기',
            () => submit(true)) : null,
          btn('닫기', () => dialog.close(), 'btn cd-close'),
        ],
      });
      dialog.append(form);
      if (readOnly) dialog.querySelectorAll('input, select, textarea, .meeting-clock-open').forEach(b => { b.disabled = true; });
      editorHost.append(dialog);
      let busy = false;
      dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
      dialog.showModal();
      dialog.scrollTop = 0;
      async function submit(next, reset = false) {
        if (busy || readOnly || (reset && !editing)) return;
        if (!reset && !form.reportValidity()) return;
        if (reset && !window.confirm(row.targetName + ' · ' + label(code) + ' 결과를 초기화할까요?\n이 통화 1건과 함께 입력한 내용이 삭제됩니다. 배분과 다른 통화 기록은 유지됩니다.')) return;
        const { time, result, details, notes } = fields.read();
        const change = { id: row.id, rowVersion: row.rowVersion };
        const values = { time, result, details, notes };
        busy = true;
        const controls = [...dialog.querySelectorAll('button, input, select, textarea')].filter(b => !b.disabled);
        controls.forEach(b => { b.disabled = true; });
        message.textContent = reset ? '초기화 중입니다…' : '저장 중입니다…';
        try {
          if (editing) {
            const assignment = assignmentOf(x);
            await ctx.api.post(SHEET + '/results/change', { ...change, roundCode: code, callerEmployeeId: assignment.callerEmployeeId,
              callingId: existing.id, callingVersion: existing.rowVersion, action: reset ? 'reset' : 'edit',
              ...(!reset && values) });
          } else {
            await ctx.api.post(SHEET + '/results', { items: [{ ...change,
              attempts: [{ action: 'create', roundCode: code, requestId, date: koreaDay(), caller: me.name, ...values }] }] });
          }
        } catch (error) {
          busy = false;
          controls.forEach(b => { b.disabled = false; });
          if (error.status === 409) {
            clear(message).append('그 사이 배분이나 결과가 바뀌었습니다. ', btn('목록 새로고침', () => { dialog.close(); render(); }, 'btn small'));
          } else message.textContent = errorMessage(error);
          return;
        }
        dialog.close();
        toast(row.targetName + (reset ? ' 결과를 초기화했습니다. 배분은 유지됩니다.' : editing ? ' 결과를 수정했습니다.' : ' 결과를 저장했습니다.'), 'ok');
        if (await render() && next) {
          const nextIndex = shown.findIndex(t => !t.task.done);
          if (nextIndex >= 0) openTask(nextIndex);
          else summary();
        }
      }
    }
    function summary() {
      const done = shown.filter(x => x.task.done);
      const byResult = new Map();
      for (const x of done) { const r = x.task.result?.result || x.row.callResult || '기타'; byResult.set(r, (byResult.get(r) || 0) + 1); }
      const dialog = h('dialog', { class: 'panel cd-dialog', onclose: () => dialog.remove() },
        h('h3', { text: '배분된 콜링을 모두 마쳤습니다' }),
        h('p', { text: `완료 ${done.length}건` }),
        h('ul', {}, [...byResult.entries()].map(([r, n]) => h('li', { text: `${r} ${n}건` }))),
        h('div', { class: 'cd-dialog-actions' }, btn('닫기', () => dialog.close(), 'btn primary')));
      root.append(dialog);
      dialog.showModal();
    }
    renderHead();
    await render();
  }

  const body = h('div', { class: 'cd-body calling-sheet-notion' });
  clear(root).append(body, editorHost);
  await mineTab(body).catch(error => body.append(notice('error', errorMessage(error))));
}
