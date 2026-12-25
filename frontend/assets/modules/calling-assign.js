import { clear, errorMessage, h, notice, select } from '../js/ui.js';
import { loadSheetSettings, mount as mountSheet } from './calling-sheet.js';
import { openMemberPicker } from './member-picker.js';
import { showCallingPopover } from './calling-popover.js';
import {
  assignmentChange, assignPreviewToCaller, previousNotes, callingMessage, candidatePriority, assignmentBatches, classifyCandidate, countByPerson, distribute, koreaDay, assignmentEntries, assignmentProgress, teamStatus,
} from './calling-distribute-model.js';
import { mountAssignmentHistory } from './calling-assignment-history.js';
import { openMessageDialog } from './calling-message-dialog.js';

// 콜링 배분 관리(팀장): 콜링시트와 같은 보기·필터 화면에서 배분할 대상을 체크한 뒤,
// 오늘 참여하는 콜링자에게 나눠 차수 담당으로 확정한다. 권한·구역은 이 메뉴의 것만 쓴다.
const BASE = '/api/programs/callingAssign';
const STORE = 'smoa.calling-assign.v1';
const OLD_STORE = 'smoa.calling-distribute.v1';
const REASONS = { new: '신규', next: '다음 회차', pending: '미완료', excluded: '제외' };
const read = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const params = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v != null && v !== false));
const label = code => `${code}차`;
function progressBar(pct) {
  const fill = h('span');
  fill.style.width = `${pct}%`;
  return h('span', { class: 'cd-bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
}

export async function mount(ctx) {
  const { toast } = ctx;
  if (ctx.programId !== 'callingAssign') throw Error('콜링 배분 관리 메뉴를 다시 열어 주세요.');
  for (const href of ['/assets/css/calling-sheet.css', '/assets/css/calling-sheet-notion.css', '/assets/css/calling-distribute.css'])
    if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  const root = ctx.container;
  root.classList.add('calling-distribute', 'calling-assign');
  const bar = h('section', { class: 'ca-bar panel', 'aria-label': '배분' });
  const sheetHost = h('div', { class: 'ca-sheet' });
  const selectionBar = h('div', { class: 'ca-selection', role: 'region', 'aria-label': '선택한 대상', hidden: true });
  const assignmentTab = btn('배분하기', () => changeTab(false));
  const historyTab = btn('배분 내역', () => changeTab(true));
  const historyHost = h('section', { class: 'ca-history panel', hidden: true, 'aria-label': '배분 내역' });
  const tabs = h('nav', { class: 'ca-tabs', 'aria-label': '콜링 배분 관리' }, assignmentTab, historyTab);
  historyTab.disabled = true;
  assignmentTab.setAttribute('aria-current', 'page');
  root.append(tabs, bar, historyHost, sheetHost, selectionBar);

  let initialSettings;
  try { initialSettings = await loadSheetSettings(ctx, true); }
  catch (error) {
    clear(root).append(notice('error', error.status === 403 ? '콜링 배분 관리 메뉴 권한이 필요합니다.' : errorMessage(error)));
    return;
  }
  const [opts] = initialSettings;
  const districtNames = new Map((opts.districts || []).map(d => [`${d.regionCode}|${d.districtCode}`, d.name]));
  const districtName = row => districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미지정';
  const canAssign = opts.canWrite === true;
  const today = opts.today || koreaDay();
  let peopleToday = [], statusToken = 0, history = null, dirtySheet = false;
  let status = null;
  let sheet = null;
  // 표에서 체크한 대상. 보기·필터·검색 조건이 바뀌면 비운다(페이지 이동은 유지).
  const picked = new Map();
  let pickedQuery = '';

  async function members(q) {
    const rows = await ctx.api.get(`${BASE}/members?${params({ q, limit: 500 })}`);
    return rows.map(row => ({ ...row, id: String(row.id), group: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미입력',
      detail: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '' }));
  }
  async function entries(from, to) {
    const rows = new Map();
    for (let page = 1; ; page++) {
      const data = await ctx.api.get(BASE + '/assignments?' + params({ assignedFrom: from, assignedTo: to, page }));
      const before = rows.size;
      for (const row of data.items) rows.set(row.id, row);
      if (rows.size >= data.total) return assignmentEntries([...rows.values()], from, to);
      if (before === rows.size) throw Error('조회 중 배분 내역이 바뀌었습니다. 다시 조회하세요.');
    }
  }
  async function saveRounds(changes) {
    let done = 0;
    try {
      for (const part of assignmentBatches(changes)) { await ctx.api.post(`${BASE}/assignments`, { items: part }); done += part.length; }
    } catch (error) { error.saved = done; throw error; }
    return done;
  }

  // ---------------- 참여 콜링자 ----------------
  const team = () => peopleToday;
  function setTeam(next) {
    peopleToday = next.map(({ id, name }) => ({ id: String(id), name }));
  }
  async function defaults(action) {
    const save = action === 'save';
    if (save && !team().length && !window.confirm('저장한 기본 명단을 비울까요?')) return;
    bar.inert = true;
    try {
      const path = BASE + '/assignments/defaults';
      const data = save ? await ctx.api.put(path, { ids: team().map(p => p.id) }) : await ctx.api.get(path);
      if (data.configured) {
        setTeam(data.members);
        if (data.unavailable) toast('현재 선택할 수 없는 콜링자 ' + data.unavailable + '명은 제외했습니다.', 'warn');
        else if (action !== 'init') toast(save ? '내 계정의 기본 명단을 저장했습니다.' : '기본 명단을 불러왔습니다.', 'ok');
      } else if (action === 'init') {
        const old = read(STORE).team ?? read(OLD_STORE).team;
        if (Array.isArray(old) && old.length) {
          const allowed = new Map((await members('')).map(p => [p.id, p]));
          setTeam(old.map(p => allowed.get(String(p?.id))).filter(Boolean));
        }
      } else toast('콜링자를 선택한 뒤 기본 명단을 먼저 저장하세요.', 'info');
    } catch (error) { toast('기본 명단을 처리하지 못했습니다. ' + errorMessage(error), 'error'); }
    finally { bar.inert = false; renderBar(); }
    void refreshStatus();
  }
  async function loadTeamStatus(people, from) {
    return teamStatus(people, people.length ? await entries(from, today) : []);
  }
  // 콜링자별 배분 문자(인도자/대상자). 해당 기간에 배분된 건 전체.
  function teamMessages(byPerson) {
    return [...byPerson.values()].map(({ name, pending, done }) => {
      const list = [...pending, ...done].sort((a, b) => String(a.row.foundDate || '').localeCompare(String(b.row.foundDate || '')));
      return { name, text: list.length ? callingMessage({ callerName: name, entries: list.map(x => ({ roundCode: x.task.roundCode,
        district: districtName(x.row), introducer: x.row.introducerName, target: x.row.targetName })) }) : '' };
    }).filter(m => m.text);
  }
  async function refreshStatus() {
    const token = ++statusToken;
    const next = await loadTeamStatus(team(), today).catch(error => {
      if (token === statusToken && root.isConnected) toast('오늘 배분 수를 불러오지 못했습니다. ' + errorMessage(error), 'error');
      return null;
    });
    if (token !== statusToken) return;
    status = next;
    renderBar();
  }

  // 배분 건수를 갱신해도 열려 있는 선택 창의 기준 버튼을 유지한다.
  const addCaller = btn('+ 콜링자', event => openMemberPicker({
    host: sheetHost, title: '오늘 참여하는 콜링자 추가', trigger: event.currentTarget, emptyLabel: '',
    loadOptions: members, compact: true, showPopup: showCallingPopover,
    onSelect: row => {
      if (!row?.id || team().some(person => person.id === row.id)) return;
      setTeam([...team(), row]);
      renderBar();
      void refreshStatus();
    },
  }), 'btn small');

  function renderBar() {
    const people = team();
    const chips = h('div', { class: 'ca-team' }, people.map(person => {
      const info = status?.get(person.id);
      return h('span', { class: 'ca-person' },
        h('span', { class: 'cd-avatar', 'aria-hidden': 'true', text: person.name.slice(0, 1) }),
        h('strong', { text: person.name }),
        h('small', { title: '오늘 배분된 건수', text: info ? info.count + '건' : '–' }),
        h('button', { type: 'button', class: 'ca-remove', 'aria-label': `${person.name} 빼기`, text: '×',
          onclick: () => { setTeam(people.filter(p => p.id !== person.id)); renderBar(); } }));
    }), addCaller);
    const ready = canAssign && !!sheet && picked.size > 0;
    clear(bar).append(
      h('div', { class: 'ca-row' },
        h('span', { class: 'ca-title' }, h('strong', { text: '오늘 콜링자' }),
          h('small', { class: 'muted', text: '이름 옆 숫자는 오늘 배분한 건수입니다. 기본 명단은 다음에 열 때 자동 적용됩니다.' })),
        h('span', { class: 'ca-actions' },
          canAssign ? btn('기본 명단 저장', () => defaults('save'), 'btn small') : null,
          btn('기본 명단 불러오기', () => defaults('load'), 'btn small'),
          btn('진행 현황', openProgress, 'btn small'),
          h('button', { type: 'button', class: 'btn primary', disabled: !ready, onclick: openAssign,
            text: picked.size ? `선택한 ${picked.size}건 배분` : '표에서 대상을 체크하세요' }))),
      chips,
      ...(canAssign ? [] : [notice('warn', '이 계정은 콜링 배분 관리 쓰기 권한이 없어 조회만 할 수 있습니다.')]));
    // 노션처럼 행을 고르면 아래에 선택 막대가 떠서 바로 배분할 수 있다.
    clear(selectionBar).append(h('span', { class: 'ca-selection-count' }, h('strong', { text: `${picked.size}명` }), ' 선택됨'),
      h('button', { type: 'button', class: 'ca-selection-action', text: '배분 미리보기', disabled: !ready, onclick: openAssign }),
      h('button', { type: 'button', class: 'ca-selection-clear', text: '선택 해제', onclick: () => { picked.clear(); sheet?.reload(); renderBar(); } }));
    selectionBar.hidden = !historyHost.hidden || picked.size === 0;
  }

  // ---------------- 배분 (현재 보기·필터 결과) ----------------
  async function changeTab(showHistory) {
    if (history?.busy() || showHistory === !historyHost.hidden) return;
    if (showHistory && sheet && !await sheet.finishEdits()) return;
    bar.hidden = showHistory;
    sheetHost.classList.toggle('ca-history-open', showHistory);
    historyHost.hidden = !showHistory;
    if (sheet) sheet.refreshButton.hidden = showHistory;
    ctx.viewState?.set('assign.history', showHistory);
    (showHistory ? assignmentTab : historyTab).removeAttribute('aria-current');
    (showHistory ? historyTab : assignmentTab).setAttribute('aria-current', 'page');
    renderBar();
    if (showHistory) {
      history ??= mountAssignmentHistory({ root: historyHost, today, members, canAssign, districtName, saveRounds, entries,
        canRecord: opts.canRecordAttempts, canExport: opts.canExport, ctx,
        openResult: (row, code, opener) => sheet.openResult(row, code, opener),
        refresh: () => { picked.clear(); dirtySheet = true; } });
      await history.load();
    } else {
      if (dirtySheet && await sheet.finishEdits()) { dirtySheet = false; void sheet.reload(); }
      void refreshStatus();
    }
  }

  async function openAssign() {
    if (sheet && !await sheet.finishEdits()) return;
    if (!team().length) return toast('오늘 참여하는 콜링자를 먼저 추가하세요.', 'error');
    const state = { rows: [], selected: new Set(), showExcluded: false, reasonFilter: '', preview: null };
    const chips = h('div', { class: 'cd-chips' });
    const list = h('div', { class: 'cd-list' });
    const previewBox = h('section', { class: 'cd-preview' });
    const foot = h('div', { class: 'cd-sticky' });
    const dialog = h('dialog', { class: 'panel cd-dialog ca-dialog', onclose: () => dialog.remove() },
      h('header', { class: 'cd-dialog-head' }, h('div', {}, h('h3', { text: '배분하기' }),
        h('small', { text: '표에서 체크한 대상을 나눕니다. 배분 후에는 배분 내역에서 변경하거나 취소할 수 있습니다.' })),
        btn('닫기', () => dialog.close(), 'btn small cd-close')),
      chips, list, previewBox, foot);
    root.append(dialog);
    dialog.showModal();
    list.append(notice('info', '대상을 불러오는 중입니다.'));
    try {
      const countsToday = await loadTeamStatus(team(), today);
      state.counts = countsToday;
      status = countsToday;
      renderBar();
      state.rows = [...picked.values()].map(row => { const info = classifyCandidate(row); return { row, info, priority: candidatePriority(row, info) }; })
        .sort((a, b) => a.priority - b.priority);
      // 종결 결과와 5차 완료 건은 표시하더라도 배분할 수 없다.
      state.selected = new Set(state.rows.filter(x => x.info.reason !== 'excluded').map(x => x.row.id));
      renderList();
    } catch (error) { clear(list).append(notice('error', errorMessage(error))); return; }

    function visibleRows() {
      return state.rows.filter(x => (state.showExcluded || x.info.reason !== 'excluded')
        && (!state.reasonFilter || x.info.reason === state.reasonFilter || (state.reasonFilter === 'callback' && x.info.callback)));
    }
    function renderList() {
      const counts = {};
      for (const x of state.rows) counts[x.info.reason] = (counts[x.info.reason] || 0) + 1;
      const callbacks = state.rows.filter(x => x.info.callback && x.info.reason !== 'excluded').length;
      clear(chips).append(...[['', `전체 ${state.rows.length - (counts.excluded || 0)}`], ['callback', `재콜링 요청 ${callbacks}`],
        ['pending', `미완료 ${counts.pending || 0}`], ['next', `다음 회차 ${counts.next || 0}`], ['new', `신규 ${counts.new || 0}`]]
        .map(([key, text]) => h('button', { type: 'button', class: 'cd-chip', 'aria-pressed': String(state.reasonFilter === key), text,
          onclick: () => { state.reasonFilter = key; renderList(); } })),
      h('label', { class: 'cd-check' }, h('input', { type: 'checkbox', checked: state.showExcluded,
        onchange: e => { state.showExcluded = e.target.checked; renderList(); } }), ` 제외 ${counts.excluded || 0}건 보기`));
      const rows = visibleRows();
      const all = rows.filter(x => x.info.reason !== 'excluded');
      const allChecked = all.length && all.every(x => state.selected.has(x.row.id));
      clear(list);
      if (!rows.length) { list.append(notice('info', '이 구분에 해당하는 대상이 없습니다.')); renderFoot(); return; }
      list.append(h('div', { class: 'cd-list-head' },
        h('label', { class: 'cd-check' }, h('input', { type: 'checkbox', checked: Boolean(allChecked), onchange: e => {
          for (const x of all) e.target.checked ? state.selected.add(x.row.id) : state.selected.delete(x.row.id);
          state.preview = null; clear(previewBox); renderList();
        } }), ` 보이는 대상 ${all.length}건 모두 선택`)));
      list.append(h('ul', { class: 'cd-rows' }, rows.map(x => {
        const disabled = x.info.reason === 'excluded';
        return h('li', { class: 'cd-row' + (disabled ? ' is-excluded' : '') },
          h('label', { class: 'cd-row-main' },
            h('input', { type: 'checkbox', disabled, checked: state.selected.has(x.row.id), onchange: e => {
              e.target.checked ? state.selected.add(x.row.id) : state.selected.delete(x.row.id);
              state.preview = null; clear(previewBox); renderFoot();
            } }),
            h('span', { class: 'cd-row-text' },
              h('strong', { text: x.row.targetName || '(이름 없음)' }),
              h('small', { text: [districtName(x.row), x.row.introducerName && `인도 ${x.row.introducerName}`, x.row.foundDate && `찾기 ${x.row.foundDate}`].filter(Boolean).join(' · ') }),
              previousNotes(x.row).map(entry => h('small', { class: 'ca-previous-note' },
                h('b', { text: entry.label }), h('span', { text: entry.notes }))),
              disabled ? h('small', { text: x.info.why }) : null),
            h('span', { class: `cd-tag cd-tag-${x.info.reason}`, text: x.info.callback && !disabled ? '재콜링' : REASONS[x.info.reason] }),
            x.info.roundCode ? h('span', { class: 'cd-round', text: label(x.info.roundCode) }) : null));
      })));
      renderFoot();
    }
    function buildPreview() {
      const people = team();
      const chosen = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded');
      const items = chosen.map(x => ({ id: x.row.id, priority: x.priority, previousId: x.info.previousCallerId || x.info.currentCallerId }));
      const result = distribute(items, people.map(p => ({ id: p.id, load: state.counts.get(p.id).count })));
      state.preview = { assignments: result.assignments, unassigned: result.unassigned };
      renderPreview();
      previewBox.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    function renderPreview() {
      clear(previewBox);
      if (!state.preview) { renderFoot(); return; }
      const people = team();
      const byId = new Map(state.rows.map(x => [x.row.id, x]));
      const counts = countByPerson(state.preview.assignments);
      previewBox.append(h('h3', { text: '미리보기' }),
        h('div', { class: 'cd-summary' }, people.map(p => h('div', { class: 'cd-summary-item' },
          h('strong', { text: p.name }), h('span', { text: '오늘 ' + state.counts.get(p.id).count + '건' }),
          h('small', { text: '이번 배분 +' + (counts.get(p.id) || 0) + '건' })))));
      if (state.preview.unassigned.length) previewBox.append(notice('warn', `${state.preview.unassigned.length}건은 이번 배분에서 뺐습니다.`));
      const options = people.map(p => [p.id, p.name]);
      const { assignments } = state.preview;
      if (assignments.size) {
        const current = counts.size === 1 ? counts.keys().next().value : '';
        const caller = select([['', '콜링자 선택'], ...options], current, { 'aria-label': '일괄 지정할 콜링자' });
        const applyAll = btn(`${assignments.size}건 일괄 적용`, () => {
          assignPreviewToCaller(assignments, people, caller.value);
          renderPreview();
          previewBox.querySelector('.ca-bulk select')?.focus({ preventScroll: true });
        }, 'btn small primary');
        applyAll.disabled = true;
        caller.onchange = () => { applyAll.disabled = !caller.value || caller.value === current; };
        previewBox.append(h('div', { class: 'ca-bulk' },
          h('strong', { text: '콜링자 일괄 지정' }), caller, applyAll));
      }
      previewBox.append(h('ul', { class: 'cd-rows' }, [...state.preview.assignments.entries()].map(([id, personId]) => {
        const x = byId.get(id);
        const choose = select([...options, ['', '이번에 빼기']], personId, { 'aria-label': `${x.row.targetName} 담당` });
        choose.onchange = () => {
          if (choose.value) state.preview.assignments.set(id, choose.value);
          else { state.preview.assignments.delete(id); state.preview.unassigned.push(id); }
          renderPreview();
        };
        return h('li', { class: 'cd-row' }, h('span', { class: 'cd-row-text' }, h('strong', { text: x.row.targetName }),
          h('small', { text: `${label(x.info.roundCode)} · ${districtName(x.row)}${x.info.currentCaller ? ` · 기존 담당 ${x.info.currentCaller}` : ''}` })), choose);
      })));
      renderFoot();
    }
    async function confirm() {
      const people = new Map(team().map(p => [p.id, p]));
      const byId = new Map(state.rows.map(x => [x.row.id, x]));
      const changes = [...state.preview.assignments].map(([id, personId]) =>
        assignmentChange(byId.get(id).row, byId.get(id).info.roundCode, people.get(personId).id));
      if (!changes.length) return;
      if (!window.confirm(`${changes.length}건의 차수 담당을 지정할까요?`)) return;
      dialog.inert = true;
      try {
        const done = await saveRounds(changes);
        toast(`${done}건을 배분했습니다.`, 'ok');
        picked.clear();
        dialog.close();
        // 배분한 콜링자에게 보낼 문자: 오늘 배분된 건 전체를 콜링자별로 묶는다.
        const got = [...new Set(state.preview.assignments.values())].map(id => people.get(id)).filter(Boolean);
        loadTeamStatus(got, today).then(byPerson => openMessageDialog(root, { title: '배분 문자', day: today, messages: teamMessages(byPerson) }))
          .catch(error => toast(`배분 문자를 만들지 못했습니다. 진행 현황에서 다시 만들 수 있습니다. ${errorMessage(error)}`, 'error'));
      } catch (error) {
        const message = error.status === 409 ? '다른 사람이 그 사이 일부 행을 바꿨습니다. 다시 열어 확인해 주세요.' : errorMessage(error);
        toast(error.saved ? `${error.saved}건은 저장됐고 나머지는 저장하지 못했습니다. ${message}` : message, 'error');
        if (error.saved || error.status === 409) { picked.clear(); dialog.close(); }
      } finally { dialog.inert = false; }
      sheet?.reload();
      refreshStatus();
    }
    function renderFoot() {
      const selected = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded').length;
      const count = state.preview?.assignments.size ?? selected;
      clear(foot).append(h('span', { class: 'cd-sticky-count', text: `선택 ${count}건 · 콜링자 ${team().length}명` }),
        state.preview
          ? h('span', { class: 'cd-sticky-actions' }, btn('다시 계산', buildPreview),
            h('button', { type: 'button', class: 'btn primary', disabled: !count, text: `${count}건 확정`, onclick: confirm }))
          : btn('미리보기', () => selected ? buildPreview() : toast('배분할 대상을 선택하세요.', 'error'), 'btn primary'));
    }
  }

  // ---------------- 진행 현황 ----------------
  function openProgress() {
    const period = select([['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일']], '0');
    const box = h('div');
    let generation = 0;
    let byPerson = new Map();
    const messages = btn('배분 문자', () => openMessageDialog(root, {
      title: '배분 문자', day: today, messages: teamMessages(byPerson),
    }));
    const dialog = h('dialog', { class: 'panel cd-dialog ca-dialog', 'aria-label': '진행 현황', onclose: () => dialog.remove() },
      h('header', { class: 'cd-dialog-head' }, h('h3', { text: '진행 현황' }), btn('닫기', () => dialog.close(), 'btn small cd-close')),
      h('div', { class: 'cd-filters' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: '기간' }), period),
        btn('새로고침', render), messages), box);
    root.append(dialog);
    dialog.showModal();
    period.onchange = render;
    async function render() {
      const token = ++generation;
      messages.disabled = true;
      clear(box).append(notice('info', '현황을 불러오는 중입니다.'));
      try {
        const items = await entries(koreaDay(new Date(today), -Number(period.value)), today);
        if (token !== generation || !dialog.open) return;
        byPerson = assignmentProgress(items);
      } catch (error) {
        if (token === generation && dialog.open) clear(box).append(notice('error', errorMessage(error)));
        return;
      }
      let total = 0, done = 0;
      for (const s of byPerson.values()) { total += s.count; done += s.done.length; }
      messages.disabled = !total;
      const rate = total ? Math.round(done * 100 / total) : 0;
      clear(box).append(h('div', { class: 'cd-kpis' },
        h('div', {}, h('small', { text: '배분' }), h('strong', { text: total })),
        h('div', {}, h('small', { text: '완료' }), h('strong', { text: done })),
        h('div', {}, h('small', { text: '남음' }), h('strong', { text: total - done })),
        h('div', {}, h('small', { text: '진행률' }), h('strong', { text: `${rate}%` }))));
      if (!total) box.append(notice('info', '선택한 기간에 배분된 건이 없습니다.'));
      for (const s of byPerson.values()) {
        const pct = Math.round(s.done.length * 100 / s.count);
        const pick = new Set();
        const recipients = team().filter(p => p.id !== s.employeeId);
        const moveTo = select([['', '선택한 건을…'], ['__remove', '담당 회수(비우기)'], ...recipients.map(p => [p.id, `${p.name}에게 이관`])], '');
        const apply = btn('적용', async () => {
          if (!pick.size || !moveTo.value) return toast('옮길 건과 대상을 고르세요.', 'error');
          const target = recipients.find(p => p.id === moveTo.value);
          const changes = s.pending.filter(x => pick.has(x.row.id)).map(x =>
            assignmentChange(x.row, x.task.roundCode, target?.id));
          if (!window.confirm(`${changes.length}건을 ${target ? `${target.name}에게 이관` : '회수'}할까요? 완료한 건은 그대로 둡니다.`)) return;
          try { await saveRounds(changes); toast('반영했습니다.', 'ok'); render(); sheet?.reload(); refreshStatus(); }
          catch (error) { toast(error.status === 409 ? '그 사이 결과가 저장되었거나 행이 바뀌었습니다. 새로고침 후 다시 시도하세요.' : errorMessage(error), 'error'); }
        }, 'btn small');
        apply.disabled = !canAssign;
        box.append(h('details', { class: 'cd-progress panel' },
          h('summary', {}, h('strong', { text: s.name }), progressBar(pct),
            h('span', { class: 'cd-progress-num', text: `${s.done.length}/${s.count} · 남은 ${s.pending.length}` })),
          s.pending.length && canAssign ? h('div', { class: 'cd-move' }, moveTo, apply) : null,
          h('ul', { class: 'cd-rows' }, [...s.pending, ...s.done].map(x => h('li', { class: 'cd-row' + (x.task.done ? ' is-done' : '') },
            h('label', { class: 'cd-row-main' },
              x.task.done ? h('span', { class: 'cd-tag cd-tag-done', text: '완료' })
                : canAssign ? h('input', { type: 'checkbox', onchange: e => e.target.checked ? pick.add(x.row.id) : pick.delete(x.row.id) })
                  : h('span', { class: 'cd-tag', text: '미완료' }),
              h('span', { class: 'cd-row-text' }, h('strong', { text: x.row.targetName }),
                h('small', { text: `${label(x.task.roundCode)} · ${districtName(x.row)}${x.task.result ? ` · ${x.task.result.result}` : x.row.callResult ? ` · 이전 결과 ${x.row.callResult}` : ''}` }))))))));
      }
    }
    render();
  }

  renderBar();
  void defaults('init');
  // 콜링시트와 같은 헤더·보기·필터·표를 이 메뉴의 권한으로 띄운다. 조회할 때마다 조건과 건수를 받아 배분에 쓴다.
  sheet = await mountSheet({ ...ctx, container: sheetHost }, { notion: true, initialSettings, allowCreate: false, allowExport: false,
    onRoundsSaved: refreshStatus, refreshHost: tabs,
    selection: {
      has: id => picked.has(String(id)),
      set: (rows, checked) => { for (const row of rows) checked ? picked.set(String(row.id), row) : picked.delete(String(row.id)); renderBar(); },
    },
    onWorksheet: info => {
      const { page, size, ...condition } = info.query;
      const key = JSON.stringify(condition);
      if (key !== pickedQuery) { picked.clear(); pickedQuery = key; }
      // 다시 조회된 행은 최신 값(행 버전·차수)으로 바꿔 둔다.
      for (const row of info.items) if (picked.has(String(row.id))) picked.set(String(row.id), row);
      renderBar();
    } });
  historyTab.disabled = !sheet;
  renderBar();
  if (sheet && ctx.viewState?.get('assign.history') === true) await changeTab(true);
}
