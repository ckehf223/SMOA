import { clear, errorMessage, h, notice, select, toast } from '../js/ui.js';
import { openMemberPicker } from './member-picker.js';
import {
  ROUND_CODES, candidatePriority, chunk, classifyCandidate, countByPerson, distribute, koreaDay, myTask,
} from './calling-distribute-model.js';

// 콜링 배분: 팀장은 대상을 골라 콜링자에게 한 번에 차수 담당을 지정하고,
// 콜링자는 자기 이름을 골라 맡은 건을 차례로 처리한다.
// 자료·담당·결과는 콜링시트 API와 그 권한을 그대로 사용한다(콜링시트 화면과 같은 기록).
const SHEET = '/api/programs/callingSheetNotion';
const STORE = 'smoa.calling-distribute.v1';
const REASONS = { new: '신규', next: '다음 회차', pending: '미완료', excluded: '제외' };
const PAGE_SIZE = 200;
const MAX_PAGES = 10;

const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const save = patch => { try { localStorage.setItem(STORE, JSON.stringify({ ...load(), ...patch })); } catch {} };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const params = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v != null && v !== false));
const label = code => `${code}차`;
const statusText = value => !value || value === 'NEW' || value === '0차' ? '신규' : value;
/** 보안 정책상 style 속성 대신 CSSOM으로 너비를 준다. */
function progressBar(pct, wide = false) {
  const fill = h('span');
  fill.style.width = `${pct}%`;
  return h(wide ? 'div' : 'span', { class: wide ? 'cd-bar cd-bar-wide' : 'cd-bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
}
const hour = () => String(new Date(Date.now() + 9 * 3600_000).getUTCHours()).padStart(2, '0');

export async function mount(ctx) {
  if (ctx.programId !== 'callingDistribute') throw Error('콜링 배분 메뉴를 다시 열어 주세요.');
  if (!document.querySelector('link[href="/assets/css/calling-distribute.css"]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/calling-distribute.css' }));
  const root = ctx.container;
  root.classList.add('calling-distribute');
  root.append(notice('info', '콜링시트 정보를 불러오는 중입니다.'));
  let opts;
  try { opts = await ctx.api.get(`${SHEET}/options`); }
  catch (error) {
    clear(root).append(notice('error', error.status === 403
      ? '콜링시트 메뉴 권한이 있어야 콜링 배분을 사용할 수 있습니다.' : errorMessage(error)));
    return;
  }
  const [views, resultOptions] = await Promise.all([
    ctx.api.get(`${SHEET}/notion/views`).then(v => v.views || []).catch(() => []),
    ctx.api.get(`${SHEET}/notion/result-options`).then(v => v.options || []).catch(() => opts.results || []),
  ]);
  const districtNames = new Map((opts.districts || []).map(d => [`${d.regionCode}|${d.districtCode}`, d.name]));
  const districtName = row => districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미지정';
  const canAssign = opts.canWrite === true;
  const canRecord = opts.canRecordAttempts === true;
  const today = opts.today || koreaDay();

  async function members(q) {
    const rows = await ctx.api.get(`${SHEET}/members?${params({ q, limit: 500 })}`);
    return rows.map(row => ({ ...row, id: String(row.id), group: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '구역 미입력',
      detail: districtNames.get(`${row.regionCode}|${row.districtCode}`) || '' }));
  }
  function pickMember({ title, trigger, selected = '', onSelect }) {
    openMemberPicker({ host: root, title, trigger, selected, emptyLabel: '', loadOptions: members, onSelect, compact: true });
  }
  async function worksheet(query) {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await ctx.api.get(`${SHEET}/worksheet?${params({ ...query, size: PAGE_SIZE, page })}`);
      items.push(...(result.items || []));
      if (items.length >= Number(result.total || 0) || !(result.items || []).length) return { items, total: Number(result.total || items.length) };
    }
    return { items, total: items.length, truncated: true };
  }
  async function saveRounds(changes) {
    for (const part of chunk(changes, 100)) await ctx.api.post(`${SHEET}/items/batch`, { items: part });
  }

  const tabs = [
    canAssign && ['assign', '배분하기'],
    canAssign && ['progress', '진행 현황'],
    ['mine', '내 콜링'],
  ].filter(Boolean);
  let active = tabs.some(([key]) => key === load().tab) ? load().tab : tabs[0][0];
  const tabBar = h('div', { class: 'cd-tabs', role: 'tablist' });
  const body = h('div', { class: 'cd-body' });
  function renderTabs() {
    clear(tabBar).append(...tabs.map(([key, text]) => h('button', { type: 'button', role: 'tab', class: 'cd-tab',
      'aria-selected': String(key === active), text, onclick: () => { active = key; save({ tab: key }); renderTabs(); show(); } })));
  }
  function show() {
    clear(body);
    const host = h('div');
    body.append(host);
    const run = active === 'assign' ? assignTab : active === 'progress' ? progressTab : mineTab;
    run(host).catch(error => host.append(notice('error', errorMessage(error))));
  }

  // ---------------- 콜링팀(배분 참여자) ----------------
  const team = () => (load().team || []).filter(p => p && p.id && p.name);
  function setTeam(next) { save({ team: next.map(({ id, name }) => ({ id: String(id), name })) }); }

  async function loadTeamStatus(people, from) {
    const result = new Map();
    await Promise.all(people.map(async person => {
      const { items } = await worksheet({ callerEmployeeId: person.id, assignedFrom: from, assignedTo: today, sort: 'foundDate', dir: 'asc' });
      const tasks = items.map(row => ({ row, task: myTask(row, person.id, person.name) })).filter(x => x.task);
      result.set(person.id, { pending: tasks.filter(x => !x.task.done), done: tasks.filter(x => x.task.done) });
    }));
    return result;
  }

  // ---------------- 배분하기 ----------------
  async function assignTab(host) {
    const state = { rows: [], selected: new Set(), showExcluded: false, reasonFilter: '', preview: null };
    const viewSelect = select([['', '공용 보기 없이 전체'], ...views.map(v => [v.key, v.label])], load().view || '');
    const statusSelect = select([['', '모든 회차'], ['NEW', '신규'], ...['1차', '2차', '3차', '4차', '5차'].map(s => [s, s])], '');
    const search = h('input', { type: 'search', placeholder: '이름·인도자·메모 검색', maxlength: 100 });
    const foundFrom = h('input', { type: 'date', value: load().foundFrom || '' });
    const reload = btn('후보 불러오기', () => refresh(), 'btn primary');
    const filters = h('div', { class: 'cd-filters' },
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: '콜링시트 공용 보기' }), viewSelect),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: '회차' }), statusSelect),
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: '찾기일부터' }), foundFrom),
      h('label', { class: 'field cd-grow' }, h('span', { class: 'field-label', text: '검색' }), search), reload);
    const chips = h('div', { class: 'cd-chips' });
    const list = h('div', { class: 'cd-list' });
    const teamBox = h('section', { class: 'cd-team panel' });
    const previewBox = h('section', { class: 'cd-preview' });
    const bar = h('div', { class: 'cd-sticky' });
    host.append(
      h('p', { class: 'muted cd-help', text: '① 후보를 고르고 ② 오늘 참여하는 콜링자를 정한 뒤 ③ 미리보기에서 확인하고 확정하세요. 담당은 콜링시트의 해당 차수에 기록됩니다.' }),
      filters, chips, list, teamBox, previewBox, bar);

    function query() {
      const view = views.find(v => v.key === viewSelect.value);
      const saved = view?.saved || {};
      const base = { ...(saved.query || {}) };
      if (saved.columns && Object.keys(saved.columns).length) base.columns = JSON.stringify(saved.columns);
      delete base.trash;
      if (statusSelect.value) base.callStatus = statusSelect.value;
      if (search.value.trim()) base.q = search.value.trim();
      if (foundFrom.value) base.foundFrom = foundFrom.value;
      return { sort: 'foundDate', dir: 'desc', ...base };
    }
    async function refresh() {
      save({ view: viewSelect.value, foundFrom: foundFrom.value });
      reload.disabled = true;
      clear(list).append(notice('info', '후보를 불러오는 중입니다.'));
      try {
        const { items, total, truncated } = await worksheet(query());
        state.rows = items.map(row => { const info = classifyCandidate(row); return { row, info, priority: candidatePriority(row, info) }; })
          .sort((a, b) => a.priority - b.priority);
        state.selected = new Set(state.rows.filter(x => x.info.reason === 'new' || x.info.reason === 'next').map(x => x.row.id));
        state.preview = null;
        state.truncated = truncated ? total : 0;
        renderList();
      } catch (error) { clear(list).append(notice('error', errorMessage(error))); }
      finally { reload.disabled = false; }
    }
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
      if (state.truncated) list.append(notice('warn', `조건에 맞는 ${state.truncated}건 중 앞의 ${state.rows.length}건만 불러왔습니다. 보기나 조건으로 범위를 좁혀 주세요.`));
      if (!rows.length) { list.append(notice('info', state.rows.length ? '이 구분에 해당하는 후보가 없습니다.' : '후보 불러오기를 눌러 주세요.')); renderBar(); return; }
      list.append(h('div', { class: 'cd-list-head' },
        h('label', { class: 'cd-check' }, h('input', { type: 'checkbox', checked: Boolean(allChecked), onchange: e => {
          for (const x of all) e.target.checked ? state.selected.add(x.row.id) : state.selected.delete(x.row.id);
          state.preview = null; renderList();
        } }), ` 보이는 후보 ${all.length}건 모두 선택`)));
      list.append(h('ul', { class: 'cd-rows' }, rows.map(x => {
        const disabled = x.info.reason === 'excluded';
        return h('li', { class: 'cd-row' + (disabled ? ' is-excluded' : '') },
          h('label', { class: 'cd-row-main' },
            h('input', { type: 'checkbox', disabled, checked: state.selected.has(x.row.id), onchange: e => {
              e.target.checked ? state.selected.add(x.row.id) : state.selected.delete(x.row.id); state.preview = null; renderBar();
            } }),
            h('span', { class: 'cd-row-text' },
              h('strong', { text: x.row.targetName || '(이름 없음)' }),
              h('small', { text: [districtName(x.row), x.row.introducerName && `인도 ${x.row.introducerName}`, x.row.foundDate && `찾기 ${x.row.foundDate}`].filter(Boolean).join(' · ') }),
              h('small', { text: [statusText(x.row.callStatus), x.row.callResult && `결과 ${x.row.callResult}`, x.info.why || x.info.previousCaller && `이전 ${x.info.previousCaller}`].filter(Boolean).join(' · ') })),
            h('span', { class: `cd-tag cd-tag-${x.info.reason}`, text: x.info.callback && !disabled ? '재콜링' : REASONS[x.info.reason] }),
            x.info.roundCode ? h('span', { class: 'cd-round', text: label(x.info.roundCode) }) : null));
      })));
      renderBar();
    }
    function renderTeam(status) {
      const people = team();
      clear(teamBox).append(h('h3', { text: '오늘 참여하는 콜링자' }),
        h('p', { class: 'muted', text: '추가 상한을 비우면 남은 건이 적은 사람부터 고르게 나눕니다. 명단은 이 기기에 기억됩니다.' }));
      const rows = h('div', { class: 'cd-people' });
      people.forEach(person => {
        const info = status?.get(person.id);
        const limit = h('input', { type: 'number', min: 0, max: 500, inputmode: 'numeric', placeholder: '상한', value: (load().limits || {})[person.id] ?? '',
          'aria-label': `${person.name} 추가 상한`, onchange: e => { save({ limits: { ...(load().limits || {}), [person.id]: e.target.value } }); state.preview = null; renderBar(); } });
        rows.append(h('div', { class: 'cd-person' },
          h('strong', { text: person.name }),
          h('small', { text: info ? `남은 ${info.pending.length} · 최근 완료 ${info.done.length}` : '남은 건 확인 중' }),
          limit,
          btn('빼기', () => { setTeam(people.filter(p => p.id !== person.id)); state.preview = null; renderTeam(status); renderBar(); }, 'btn small ghost')));
      });
      const add = btn('+ 콜링자 추가', e => pickMember({ title: '콜링자 추가', trigger: e.currentTarget, onSelect: row => {
        if (!row?.id) return;
        if (!people.some(p => p.id === row.id)) setTeam([...people, { id: row.id, name: row.name }]);
        state.preview = null; renderTeam(); refreshStatus(); renderBar();
      } }), 'btn small');
      teamBox.append(rows, h('div', { class: 'cd-team-actions' }, add));
      state.status = status;
    }
    async function refreshStatus() {
      try { renderTeam(await loadTeamStatus(team(), koreaDay(new Date(), -6))); } catch { renderTeam(); }
    }
    function buildPreview() {
      const people = team();
      const limits = load().limits || {};
      const chosen = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded');
      const items = chosen.map(x => ({ id: x.row.id, priority: x.priority, previousId: x.info.previousCallerId || x.info.currentCallerId }));
      const result = distribute(items, people.map(p => ({ id: p.id, name: p.name, limit: limits[p.id],
        load: state.status?.get(p.id)?.pending.length || 0 })));
      state.preview = { assignments: result.assignments, unassigned: result.unassigned, chosen };
      renderPreview();
    }
    function renderPreview() {
      clear(previewBox);
      if (!state.preview) { renderBar(); return; }
      const people = team();
      const byId = new Map(state.rows.map(x => [x.row.id, x]));
      const counts = countByPerson(state.preview.assignments);
      previewBox.append(h('h3', { text: '미리보기' }),
        h('div', { class: 'cd-summary' }, people.map(p => h('div', { class: 'cd-summary-item' },
          h('strong', { text: p.name }), h('span', { text: `+${counts.get(p.id) || 0}건` }),
          h('small', { text: `배분 후 남은 ${(state.status?.get(p.id)?.pending.length || 0) + (counts.get(p.id) || 0)}건` })))));
      if (state.preview.unassigned.length) previewBox.append(notice('warn', `상한을 넘어 ${state.preview.unassigned.length}건은 이번에 배분하지 않습니다. 후보에 그대로 남습니다.`));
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
      renderBar();
    }
    async function confirm() {
      const people = new Map(team().map(p => [p.id, p]));
      const byId = new Map(state.rows.map(x => [x.row.id, x]));
      const changes = [...state.preview.assignments.entries()].map(([id, personId]) => {
        const x = byId.get(id);
        return { id, rowVersion: x.row.rowVersion, rounds: [{ code: x.info.roundCode, callerEmployeeId: people.get(personId).id }] };
      });
      if (!changes.length) return;
      if (!window.confirm(`${changes.length}건의 차수 담당을 지정할까요? 콜링시트에도 같은 담당이 표시됩니다.`)) return;
      bar.querySelectorAll('button').forEach(b => { b.disabled = true; });
      let done = 0;
      try {
        for (const part of chunk(changes, 100)) { await saveRounds(part); done += part.length; }
        toast(`${done}건을 배분했습니다.`, 'ok');
        state.preview = null; clear(previewBox);
        await refresh(); await refreshStatus();
      } catch (error) {
        const message = error.status === 409 ? '다른 사람이 그 사이 일부 행을 바꿨습니다. 후보를 다시 불러온 뒤 확정해 주세요.' : errorMessage(error);
        toast(done ? `${done}건은 저장됐고 나머지는 저장하지 못했습니다. ${message}` : message, 'error');
        if (done) { state.preview = null; await refresh(); }
        else bar.querySelectorAll('button').forEach(b => { b.disabled = false; });
      }
    }
    function renderBar() {
      const selected = state.rows.filter(x => state.selected.has(x.row.id) && x.info.reason !== 'excluded').length;
      clear(bar).append(h('span', { class: 'cd-sticky-count', text: `선택 ${selected}건 · 콜링자 ${team().length}명` }),
        state.preview
          ? h('span', { class: 'cd-sticky-actions' }, btn('다시 계산', buildPreview), btn(`${state.preview.assignments.size}건 확정`, confirm, 'btn primary'))
          : btn('미리보기', () => {
            if (!selected) return toast('배분할 후보를 선택하세요.', 'error');
            if (!team().length) return toast('참여하는 콜링자를 추가하세요.', 'error');
            buildPreview();
          }, 'btn primary'));
    }
    renderTeam();
    refreshStatus();
    renderList();
    await refresh();
  }

  // ---------------- 진행 현황 ----------------
  async function progressTab(host) {
    const people = team();
    const period = select([['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일']], load().progressDays || '0');
    const head = h('div', { class: 'cd-filters' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: '기간' }), period),
      btn('새로고침', () => render(), 'btn'));
    const box = h('div');
    host.append(head, box);
    period.onchange = () => { save({ progressDays: period.value }); render(); };
    async function render() {
      if (!people.length) { clear(box).append(notice('info', '배분하기 탭에서 참여 콜링자를 먼저 추가하세요.')); return; }
      clear(box).append(notice('info', '현황을 불러오는 중입니다.'));
      const status = await loadTeamStatus(people, koreaDay(new Date(), -Number(period.value)));
      let total = 0, done = 0;
      for (const s of status.values()) { total += s.pending.length + s.done.length; done += s.done.length; }
      const rate = total ? Math.round(done * 100 / total) : 0;
      clear(box).append(h('div', { class: 'cd-kpis' },
        h('div', {}, h('small', { text: '배분' }), h('strong', { text: total })),
        h('div', {}, h('small', { text: '완료' }), h('strong', { text: done })),
        h('div', {}, h('small', { text: '남음' }), h('strong', { text: total - done })),
        h('div', {}, h('small', { text: '진행률' }), h('strong', { text: `${rate}%` }))));
      for (const person of people) {
        const s = status.get(person.id);
        const count = s.pending.length + s.done.length;
        const pct = count ? Math.round(s.done.length * 100 / count) : 0;
        const pick = new Set();
        const moveTo = select([['', '선택한 건을…'], ['__remove', '담당 회수(비우기)'], ...people.filter(p => p.id !== person.id).map(p => [p.id, `${p.name}에게 이관`])], '');
        const apply = btn('적용', async () => {
          if (!pick.size || !moveTo.value) return toast('옮길 건과 대상을 고르세요.', 'error');
          const target = people.find(p => p.id === moveTo.value);
          const changes = s.pending.filter(x => pick.has(x.row.id)).map(x => ({ id: x.row.id, rowVersion: x.row.rowVersion,
            rounds: [moveTo.value === '__remove' ? { code: x.task.roundCode, remove: true } : { code: x.task.roundCode, callerEmployeeId: target.id }] }));
          if (!window.confirm(`${changes.length}건을 ${target ? `${target.name}에게 이관` : '회수'}할까요? 완료한 건은 그대로 둡니다.`)) return;
          try { await saveRounds(changes); toast('반영했습니다.', 'ok'); render(); }
          catch (error) { toast(error.status === 409 ? '그 사이 결과가 저장되었거나 행이 바뀌었습니다. 새로고침 후 다시 시도하세요.' : errorMessage(error), 'error'); }
        }, 'btn small');
        box.append(h('details', { class: 'cd-progress panel' },
          h('summary', {}, h('strong', { text: person.name }), progressBar(pct),
            h('span', { class: 'cd-progress-num', text: `${s.done.length}/${count} · 남은 ${s.pending.length}` })),
          s.pending.length ? h('div', { class: 'cd-move' }, moveTo, apply) : null,
          h('ul', { class: 'cd-rows' }, [...s.pending, ...s.done].map(x => h('li', { class: 'cd-row' + (x.task.done ? ' is-done' : '') },
            h('label', { class: 'cd-row-main' },
              x.task.done ? h('span', { class: 'cd-tag cd-tag-done', text: '완료' })
                : h('input', { type: 'checkbox', onchange: e => e.target.checked ? pick.add(x.row.id) : pick.delete(x.row.id) }),
              h('span', { class: 'cd-row-text' }, h('strong', { text: x.row.targetName }),
                h('small', { text: `${label(x.task.roundCode)} · ${districtName(x.row)}${x.task.result ? ` · ${x.task.result.result}` : x.row.callResult ? ` · 이전 결과 ${x.row.callResult}` : ''}` }))))))));
      }
    }
    await render();
  }

  // ---------------- 내 콜링 ----------------
  async function mineTab(host) {
    let me = load().me || null;
    const who = h('div', { class: 'cd-me' });
    const period = select([['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일'], ['29', '최근 30일']], load().minePeriod || '6');
    const box = h('div');
    host.append(who, box);
    if (!canRecord) host.prepend(notice('warn', '이 계정은 콜링 결과 저장 권한(콜링시트·콜링 관리 쓰기)이 없어 조회만 할 수 있습니다.'));
    period.onchange = () => { save({ minePeriod: period.value }); render(); };
    function renderWho() {
      clear(who).append(
        h('button', { type: 'button', class: 'btn cd-me-name', text: me ? `${me.name} ▾` : '내 이름 선택', onclick: e => pickMember({
          title: '내 이름 선택', trigger: e.currentTarget, selected: me?.id || '', onSelect: row => {
            if (!row?.id) return; me = { id: row.id, name: row.name }; save({ me }); renderWho(); render();
          } }) }), period);
    }
    let tasks = [];
    async function render() {
      if (!me) { clear(box).append(notice('info', '내 이름을 선택하면 나에게 배분된 콜링이 보입니다. 이 기기에 기억됩니다.')); return; }
      clear(box).append(notice('info', '내 콜링을 불러오는 중입니다.'));
      const { items } = await worksheet({ callerEmployeeId: me.id, assignedFrom: koreaDay(new Date(), -Number(period.value)), assignedTo: today, sort: 'foundDate', dir: 'asc' });
      tasks = items.map(row => ({ row, task: myTask(row, me.id, me.name) })).filter(x => x.task)
        .sort((a, b) => Number(a.task.done) - Number(b.task.done));
      const done = tasks.filter(x => x.task.done).length;
      const pct = tasks.length ? Math.round(done * 100 / tasks.length) : 0;
      clear(box).append(
        h('div', { class: 'cd-kpis' },
          h('div', {}, h('small', { text: '배분' }), h('strong', { text: tasks.length })),
          h('div', {}, h('small', { text: '완료' }), h('strong', { text: done })),
          h('div', {}, h('small', { text: '남음' }), h('strong', { text: tasks.length - done })),
          h('div', {}, h('small', { text: '진행률' }), h('strong', { text: `${pct}%` }))),
        progressBar(pct, true),
        tasks.length ? h('ul', { class: 'cd-rows cd-mine' }, tasks.map((x, index) => h('li', { class: 'cd-row' + (x.task.done ? ' is-done' : '') },
          h('button', { type: 'button', class: 'cd-row-open', onclick: () => openTask(index) },
            h('span', { class: 'cd-row-text' }, h('strong', { text: x.row.targetName }),
              h('small', { text: `${label(x.task.roundCode)} · ${districtName(x.row)}${x.row.phoneLast4 ? ` · 끝 ${x.row.phoneLast4}` : ''}` }),
              h('small', { text: x.task.done ? `저장한 결과: ${x.task.result?.result || x.row.callResult}` : x.row.callResult ? `이전 결과 ${x.row.callResult}` : '첫 연락' })),
            h('span', { class: `cd-tag ${x.task.done ? 'cd-tag-done' : 'cd-tag-next'}`, text: x.task.done ? '완료' : '할 일' })))))
          : notice('info', '이 기간에 나에게 배분된 콜링이 없습니다.'));
    }
    function openTask(index) {
      const x = tasks[index];
      if (!x) return;
      const row = x.row, code = x.task.roundCode;
      const requestId = crypto.randomUUID();
      let chosen = '';
      const history = Object.values(row.roundResults || {}).sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time)));
      const notes = h('textarea', { rows: 3, maxlength: 2000, placeholder: '특이사항(선택)' });
      const hourSelect = select(Array.from({ length: 24 }, (_, i) => { const v = String(i).padStart(2, '0'); return [v, `${v}시`]; }), hour(), { 'aria-label': '통화 시각' });
      const resultButtons = h('div', { class: 'cd-results' }, resultOptions.map(value => h('button', { type: 'button', class: 'cd-result', text: value,
        'aria-pressed': 'false', onclick: e => {
          chosen = value;
          resultButtons.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        } })));
      const message = h('p', { class: 'cd-message', role: 'status' });
      const phones = String(row.phone || '').split(' / ').filter(Boolean);
      const dialog = h('dialog', { class: 'panel cd-dialog', onclose: () => dialog.remove() },
        h('header', { class: 'cd-dialog-head' }, h('div', {}, h('h3', { text: row.targetName }),
          h('small', { text: `${label(code)} · ${districtName(row)} · ${index + 1}/${tasks.length}` })),
          btn('닫기', () => dialog.close(), 'btn small')),
        h('div', { class: 'cd-phones' }, phones.length ? phones.map(p => h('a', { class: 'btn primary cd-call', href: `tel:${p.replace(/[^0-9+]/g, '')}`, text: `전화 ${p}` }))
          : h('span', { class: 'muted', text: row.phoneLast4 ? `연락처 끝 ${row.phoneLast4} (원문 확인 불가)` : '연락처 없음' })),
        h('dl', { class: 'cd-info' }, [['인도자', row.introducerName], ['찾기일', row.foundDate], ['나이', row.ageText], ['거주지', row.residence],
          ['선호 장소', row.preferredPlace], ['비고', row.applicationRemarks], ['특이사항', row.notes], ['현재 결과', row.callResult]]
          .filter(([, v]) => v).flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
        history.length ? h('details', { class: 'cd-history' }, h('summary', { text: `이전 통화 ${history.length}건` }),
          h('ul', {}, history.map(r => h('li', { text: `${r.date} ${r.time || ''} · ${r.roundLabel} · ${r.caller} · ${r.result}${r.notes ? ` · ${r.notes}` : ''}` })))) : null,
        x.task.done ? notice('info', `이미 결과(${x.task.result?.result || row.callResult})가 있습니다. 다시 통화했다면 결과를 한 번 더 저장하세요. 기존 기록은 남습니다.`) : null,
        h('h4', { text: '통화 결과' }), resultButtons,
        h('div', { class: 'cd-inline' }, h('label', { class: 'field' }, h('span', { class: 'field-label', text: '통화 시각' }), hourSelect)),
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: '특이사항' }), notes),
        message,
        h('div', { class: 'cd-dialog-actions' },
          btn('저장', () => submit(false), 'btn'),
          btn(index + 1 < tasks.length ? '저장 후 다음' : '저장 후 마치기', () => submit(true), 'btn primary')));
      if (!canRecord) dialog.querySelectorAll('.cd-dialog-actions button, .cd-result').forEach(b => { b.disabled = true; });
      root.append(dialog);
      dialog.showModal();
      let busy = false;
      async function submit(next) {
        if (busy) return;
        if (!chosen) { message.textContent = '통화 결과를 선택하세요.'; return; }
        busy = true;
        dialog.querySelectorAll('.cd-dialog-actions button').forEach(b => { b.disabled = true; });
        message.textContent = '저장 중입니다…';
        try {
          await ctx.api.post(`${SHEET}/items/with-results`, { items: [{ id: row.id, rowVersion: row.rowVersion, fields: {},
            attempts: [{ action: 'create', roundCode: code, requestId, date: today, time: `${hourSelect.value}:00`, caller: me.name, result: chosen, notes: notes.value }] }] });
          dialog.close();
          toast(`${row.targetName} 결과를 저장했습니다.`, 'ok');
          await render();
          if (next) {
            const nextIndex = tasks.findIndex(t => !t.task.done);
            if (nextIndex >= 0) openTask(nextIndex);
            else summary();
          }
        } catch (error) {
          busy = false;
          dialog.querySelectorAll('.cd-dialog-actions button').forEach(b => { b.disabled = false; });
          message.textContent = error.status === 409
            ? '그 사이 이 대상의 정보나 담당이 바뀌었습니다. 입력은 그대로 있으니 닫고 목록을 새로 연 뒤 다시 저장하세요.'
            : `저장하지 못했습니다. 입력은 그대로 있습니다. ${errorMessage(error)}`;
        }
      }
    }
    function summary() {
      const done = tasks.filter(x => x.task.done);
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
    renderWho();
    await render();
  }

  clear(root).append(tabBar, body);
  renderTabs();
  show();
}
