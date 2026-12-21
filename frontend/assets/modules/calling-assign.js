import { clear, errorMessage, h, notice, select, toast } from '../js/ui.js';
import { mount as mountSheet } from './calling-sheet.js';
import { openMemberPicker } from './member-picker.js';
import {
  assignmentChange, previousNotes, callingMessage, candidatePriority, chunk, classifyCandidate, countByPerson, distribute, koreaDay, myTask,
} from './calling-distribute-model.js';
import { openAssignmentHistory } from './calling-assignment-history.js';
import { openMessageDialog } from './calling-message-dialog.js';

// 콜링 배분하기(팀장): 콜링시트와 같은 보기·필터 화면에서 배분할 대상을 체크한 뒤,
// 오늘 참여하는 콜링자에게 나눠 차수 담당으로 확정한다. 권한·구역은 이 메뉴의 것만 쓴다.
const BASE = '/api/programs/callingAssign';
const STORE = 'smoa.calling-assign.v1';
const OLD_STORE = 'smoa.calling-distribute.v1';
const REASONS = { new: '신규', next: '다음 회차', pending: '미완료', excluded: '제외' };
const PAGE_SIZE = 200;
const MAX_PAGES = 10;

const read = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
const load = () => {
  const current = read(STORE);
  if (current.team) return current;
  const old = read(OLD_STORE);
  return { ...current, team: old.team || [], limits: old.limits || {} };
};
const save = patch => { try { localStorage.setItem(STORE, JSON.stringify({ ...load(), ...patch })); } catch {} };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const params = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v != null && v !== false));
const label = code => `${code}차`;
function progressBar(pct) {
  const fill = h('span');
  fill.style.width = `${pct}%`;
  return h('span', { class: 'cd-bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
}

export async function mount(ctx) {
  if (ctx.programId !== 'callingAssign') throw Error('콜링 배분하기 메뉴를 다시 열어 주세요.');
  for (const href of ['/assets/css/calling-sheet.css', '/assets/css/calling-sheet-notion.css', '/assets/css/calling-distribute.css'])
    if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  const root = ctx.container;
  root.classList.add('calling-distribute', 'calling-assign');
  const bar = h('section', { class: 'ca-bar panel', 'aria-label': '배분' });
  const sheetHost = h('div', { class: 'ca-sheet' });
  const selectionBar = h('div', { class: 'ca-selection', role: 'region', 'aria-label': '선택한 대상', hidden: true });
  root.append(bar, sheetHost, selectionBar);

  let opts;
  try { opts = await ctx.api.get(`${BASE}/options`); }
  catch (error) {
    clear(root).append(notice('error', error.status === 403 ? '콜링 배분하기 메뉴 권한이 필요합니다.' : errorMessage(error)));
    return;
  }
  const districtNames = new Map((opts.districts || []).map(d => [`${d.regionCode}|${d.districtCode}`, d.name]));
  const districtName = row => districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미지정';
  const canAssign = opts.canWrite === true;
  const today = opts.today || koreaDay();
  let current = { query: null, total: 0 };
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
  async function worksheet(query) {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await ctx.api.get(`${BASE}/worksheet?${params({ ...query, size: PAGE_SIZE, page })}`);
      items.push(...(result.items || []));
      if (items.length >= Number(result.total || 0) || !(result.items || []).length) return { items, total: Number(result.total || items.length) };
    }
    return { items, total: items.length, truncated: true };
  }
  async function saveRounds(changes) {
    let done = 0;
    try {
      for (const part of chunk(changes, 100)) { await ctx.api.post(`${BASE}/assignments`, { items: part }); done += part.length; }
    } catch (error) { error.saved = done; throw error; }
    return done;
  }

  // ---------------- 참여 콜링자 ----------------
  const team = () => (load().team || []).filter(p => p && p.id && p.name);
  const setTeam = next => save({ team: next.map(({ id, name }) => ({ id: String(id), name })) });
  async function loadTeamStatus(people, from) {
    const result = new Map();
    await Promise.all(people.map(async person => {
      const { items } = await worksheet({ notion: true, callerEmployeeId: person.id, assignedFrom: from, assignedTo: today, sort: 'foundDate', dir: 'asc' });
      const tasks = items.map(row => ({ row, task: myTask(row, person.id, person.name) })).filter(x => x.task);
      result.set(person.id, { pending: tasks.filter(x => !x.task.done), done: tasks.filter(x => x.task.done) });
    }));
    return result;
  }
  // 콜링자별 배분 문자(인도자/대상자). 해당 기간에 배분된 건 전체.
  function teamMessages(people, byPerson) {
    return people.map(person => {
      const s = byPerson.get(person.id);
      const list = s ? [...s.pending, ...s.done].sort((a, b) => String(a.row.foundDate || '').localeCompare(String(b.row.foundDate || ''))) : [];
      return { name: person.name, text: list.length ? callingMessage({ callerName: person.name, entries: list.map(x => ({ roundCode: x.task.roundCode,
        district: districtName(x.row), introducer: x.row.introducerName, target: x.row.targetName })) }) : '' };
    }).filter(m => m.text);
  }
  async function refreshStatus() {
    try { status = await loadTeamStatus(team(), koreaDay(new Date(), -6)); } catch { status = null; }
    renderBar();
  }

  function renderBar() {
    const people = team();
    const limits = load().limits || {};
    const chips = h('div', { class: 'ca-team' }, people.map(person => {
      const info = status?.get(person.id);
      const limit = h('input', { type: 'number', min: 0, max: 500, inputmode: 'numeric', placeholder: '상한', value: limits[person.id] ?? '',
        'aria-label': `${person.name} 이번 추가 상한`,
        onchange: e => save({ limits: { ...(load().limits || {}), [person.id]: e.target.value } }) });
      return h('span', { class: 'ca-person' },
        h('span', { class: 'cd-avatar', 'aria-hidden': 'true', text: person.name.slice(0, 1) }),
        h('strong', { text: person.name }),
        h('small', { title: '아직 결과가 없는 배분 건', text: info ? `남은 ${info.pending.length}` : '…' }),
        limit,
        h('button', { type: 'button', class: 'ca-remove', 'aria-label': `${person.name} 빼기`, text: '×',
          onclick: () => { setTeam(people.filter(p => p.id !== person.id)); renderBar(); } }));
    }), btn('+ 콜링자', e => openMemberPicker({ host: root, title: '오늘 참여하는 콜링자 추가', trigger: e.currentTarget, selected: '', emptyLabel: '',
      loadOptions: members, compact: true, onSelect: row => {
        if (!row?.id) return;
        if (!people.some(p => p.id === row.id)) setTeam([...people, { id: row.id, name: row.name }]);
        refreshStatus();
      } }), 'btn small'));
    const ready = canAssign && picked.size > 0;
    clear(bar).append(
      h('div', { class: 'ca-row' },
        h('span', { class: 'ca-title' }, h('strong', { text: '오늘 콜링자' }),
          h('small', { class: 'muted', text: '표에서 배분할 대상을 체크하세요. 상한을 비우면 남은 건이 적은 사람부터 고르게 나눕니다.' })),
        h('span', { class: 'ca-actions' },
          btn('배분 내역', openHistory, 'btn small'),
          btn('진행 현황', openProgress, 'btn small'),
          h('button', { type: 'button', class: 'btn primary', disabled: !ready, onclick: openAssign,
            text: picked.size ? `선택한 ${picked.size}건 배분` : '표에서 대상을 체크하세요' }))),
      chips,
      ...(canAssign ? [] : [notice('warn', '이 계정은 콜링 배분하기 쓰기 권한이 없어 조회만 할 수 있습니다.')]));
    // 노션처럼 행을 고르면 아래에 선택 막대가 떠서 바로 배분할 수 있다.
    clear(selectionBar).append(h('span', { class: 'ca-selection-count' }, h('strong', { text: `${picked.size}명` }), ' 선택됨'),
      h('button', { type: 'button', class: 'ca-selection-action', text: '배분 미리보기', disabled: !ready, onclick: openAssign }),
      h('button', { type: 'button', class: 'ca-selection-clear', text: '선택 해제', onclick: () => { picked.clear(); sheet?.reload(); renderBar(); } }));
    selectionBar.hidden = picked.size === 0;
  }

  // ---------------- 배분 (현재 보기·필터 결과) ----------------
  async function openHistory() {
    if (sheet && !await sheet.finishEdits()) return;
    openAssignmentHistory({ root, today, members, canAssign, districtName, saveRounds,
      fetchPage: query => ctx.api.get(BASE + '/assignments?' + params(query)),
      refresh: () => { picked.clear(); sheet.reload(); refreshStatus(); } });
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
        h('small', { text: '표에서 체크한 대상을 나눕니다. 배분 후에는 배분 내역에서 변경하거나 초기화할 수 있습니다.' })),
        btn('닫기', () => dialog.close(), 'btn small cd-close')),
      chips, list, previewBox, foot);
    root.append(dialog);
    dialog.showModal();
    list.append(notice('info', '대상을 불러오는 중입니다.'));
    try {
      if (!status) status = await loadTeamStatus(team(), koreaDay(new Date(), -6)).catch(() => null);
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
      const limits = load().limits || {};
      const chosen = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded');
      const items = chosen.map(x => ({ id: x.row.id, priority: x.priority, previousId: x.info.previousCallerId || x.info.currentCallerId }));
      const result = distribute(items, people.map(p => ({ id: p.id, name: p.name, limit: limits[p.id],
        load: status?.get(p.id)?.pending.length || 0 })));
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
          h('strong', { text: p.name }), h('span', { text: `+${counts.get(p.id) || 0}건` }),
          h('small', { text: `배분 후 남은 ${(status?.get(p.id)?.pending.length || 0) + (counts.get(p.id) || 0)}건` })))));
      if (state.preview.unassigned.length) previewBox.append(notice('warn', `${state.preview.unassigned.length}건은 상한을 넘었거나 빼서 이번에 배분하지 않습니다.`));
      const options = people.map(p => [p.id, p.name]);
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
      foot.querySelectorAll('button').forEach(b => { b.disabled = true; });
      try {
        const done = await saveRounds(changes);
        toast(`${done}건을 배분했습니다.`, 'ok');
        picked.clear();
        dialog.close();
        // 배분한 콜링자에게 보낼 문자: 오늘 배분된 건 전체를 콜링자별로 묶는다.
        const got = [...new Set(state.preview.assignments.values())].map(id => people.get(id)).filter(Boolean);
        loadTeamStatus(got, today).then(byPerson => openMessageDialog(root, { title: '배분 문자', day: today, messages: teamMessages(got, byPerson) }))
          .catch(error => toast(`배분 문자를 만들지 못했습니다. 진행 현황에서 다시 만들 수 있습니다. ${errorMessage(error)}`, 'error'));
      } catch (error) {
        const message = error.status === 409 ? '다른 사람이 그 사이 일부 행을 바꿨습니다. 다시 열어 확인해 주세요.' : errorMessage(error);
        toast(error.saved ? `${error.saved}건은 저장됐고 나머지는 저장하지 못했습니다. ${message}` : message, 'error');
        if (error.saved || error.status === 409) { picked.clear(); dialog.close(); }
        else foot.querySelectorAll('button').forEach(b => { b.disabled = false; });
      }
      sheet?.reload();
      refreshStatus();
    }
    function renderFoot() {
      const selected = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded').length;
      clear(foot).append(h('span', { class: 'cd-sticky-count', text: `선택 ${selected}건 · 콜링자 ${team().length}명` }),
        state.preview
          ? h('span', { class: 'cd-sticky-actions' }, btn('다시 계산', buildPreview), btn(`${state.preview.assignments.size}건 확정`, confirm, 'btn primary'))
          : btn('미리보기', () => selected ? buildPreview() : toast('배분할 대상을 선택하세요.', 'error'), 'btn primary'));
    }
  }

  // ---------------- 진행 현황 ----------------
  function openProgress() {
    const people = team();
    const period = select([['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일']], load().progressDays || '0');
    const box = h('div');
    const dialog = h('dialog', { class: 'panel cd-dialog ca-dialog', onclose: () => dialog.remove() },
      h('header', { class: 'cd-dialog-head' }, h('h3', { text: '진행 현황' }), btn('닫기', () => dialog.close(), 'btn small cd-close')),
      h('div', { class: 'cd-filters' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: '기간' }), period),
        btn('새로고침', () => render(), 'btn'), btn('배분 문자', () => lastByPerson
          ? openMessageDialog(root, { title: '배분 문자', day: today, messages: teamMessages(people, lastByPerson) })
          : toast('현황을 불러온 뒤 다시 눌러 주세요.', 'error'), 'btn')), box);
    let lastByPerson = null;
    root.append(dialog);
    dialog.showModal();
    period.onchange = () => { save({ progressDays: period.value }); render(); };
    async function render() {
      if (!people.length) { clear(box).append(notice('info', '오늘 참여하는 콜링자를 먼저 추가하세요.')); return; }
      clear(box).append(notice('info', '현황을 불러오는 중입니다.'));
      let byPerson;
      try { byPerson = await loadTeamStatus(people, koreaDay(new Date(), -Number(period.value))); }
      catch (error) { clear(box).append(notice('error', errorMessage(error))); return; }
      lastByPerson = byPerson;
      let total = 0, done = 0;
      for (const s of byPerson.values()) { total += s.pending.length + s.done.length; done += s.done.length; }
      const rate = total ? Math.round(done * 100 / total) : 0;
      clear(box).append(h('div', { class: 'cd-kpis' },
        h('div', {}, h('small', { text: '배분' }), h('strong', { text: total })),
        h('div', {}, h('small', { text: '완료' }), h('strong', { text: done })),
        h('div', {}, h('small', { text: '남음' }), h('strong', { text: total - done })),
        h('div', {}, h('small', { text: '진행률' }), h('strong', { text: `${rate}%` }))));
      for (const person of people) {
        const s = byPerson.get(person.id);
        const count = s.pending.length + s.done.length;
        const pct = count ? Math.round(s.done.length * 100 / count) : 0;
        const pick = new Set();
        const moveTo = select([['', '선택한 건을…'], ['__remove', '담당 회수(비우기)'], ...people.filter(p => p.id !== person.id).map(p => [p.id, `${p.name}에게 이관`])], '');
        const apply = btn('적용', async () => {
          if (!pick.size || !moveTo.value) return toast('옮길 건과 대상을 고르세요.', 'error');
          const target = people.find(p => p.id === moveTo.value);
          const changes = s.pending.filter(x => pick.has(x.row.id)).map(x =>
            assignmentChange(x.row, x.task.roundCode, target?.id));
          if (!window.confirm(`${changes.length}건을 ${target ? `${target.name}에게 이관` : '회수'}할까요? 완료한 건은 그대로 둡니다.`)) return;
          try { await saveRounds(changes); toast('반영했습니다.', 'ok'); render(); sheet?.reload(); refreshStatus(); }
          catch (error) { toast(error.status === 409 ? '그 사이 결과가 저장되었거나 행이 바뀌었습니다. 새로고침 후 다시 시도하세요.' : errorMessage(error), 'error'); }
        }, 'btn small');
        apply.disabled = !canAssign;
        box.append(h('details', { class: 'cd-progress panel' },
          h('summary', {}, h('strong', { text: person.name }), progressBar(pct),
            h('span', { class: 'cd-progress-num', text: `${s.done.length}/${count} · 남은 ${s.pending.length}` })),
          s.pending.length && canAssign ? h('div', { class: 'cd-move' }, moveTo, apply) : null,
          h('ul', { class: 'cd-rows' }, [...s.pending, ...s.done].map(x => h('li', { class: 'cd-row' + (x.task.done ? ' is-done' : '') },
            h('label', { class: 'cd-row-main' },
              x.task.done ? h('span', { class: 'cd-tag cd-tag-done', text: '완료' })
                : h('input', { type: 'checkbox', onchange: e => e.target.checked ? pick.add(x.row.id) : pick.delete(x.row.id) }),
              h('span', { class: 'cd-row-text' }, h('strong', { text: x.row.targetName }),
                h('small', { text: `${label(x.task.roundCode)} · ${districtName(x.row)}${x.task.result ? ` · ${x.task.result.result}` : x.row.callResult ? ` · 이전 결과 ${x.row.callResult}` : ''}` }))))))));
      }
    }
    render();
  }

  renderBar();
  // Load the worksheet before starting per-caller status requests on narrow connections.
  // 콜링시트와 같은 헤더·보기·필터·표를 이 메뉴의 권한으로 띄운다. 조회할 때마다 조건과 건수를 받아 배분에 쓴다.
  sheet = await mountSheet({ ...ctx, container: sheetHost }, { notion: true, initialOptions: opts, allowCreate: false, allowExport: false,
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
      current = info; renderBar();
    } });
  if (root.isConnected) void refreshStatus();
}
