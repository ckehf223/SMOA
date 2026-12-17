import { clear, errorMessage, h, notice, select, toast } from '../js/ui.js';
import { openMemberPicker } from './member-picker.js';
import { koreaDay, myTask } from './calling-distribute-model.js';

// 콜링 배분(콜링자용): 공용 콜링 계정으로 들어와 자기 이름을 골라 맡은 건을 차례로 처리한다.
// 배분은 팀장용 "콜링 배분하기" 메뉴에서 한다. 결과는 콜링시트와 같은 기록이며 권한·구역은 이 메뉴의 것만 쓴다.
const SHEET = '/api/programs/callingDistribute';
const STORE = 'smoa.calling-distribute.v1';
const PAGE_SIZE = 200;
const MAX_PAGES = 10;

const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const save = patch => { try { localStorage.setItem(STORE, JSON.stringify({ ...load(), ...patch })); } catch {} };
const btn = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const params = values => new URLSearchParams(Object.entries(values).filter(([, v]) => v !== '' && v != null && v !== false));
const label = code => `${code}차`;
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
      ? '콜링 배분 메뉴 권한이 필요합니다.' : errorMessage(error)));
    return;
  }
  const resultOptions = await ctx.api.get(`${SHEET}/result-options`).then(v => v.options || []).catch(() => opts.results || []);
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
  // ---------------- 내 콜링 ----------------
  async function mineTab(host) {
    let me = load().me || null;
    const who = h('div', { class: 'cd-me' });
    const period = select([['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일'], ['29', '최근 30일']], load().minePeriod || '6');
    const box = h('div');
    host.append(who, box);
    if (!canRecord) host.prepend(notice('warn', '이 계정은 콜링 배분 쓰기 권한이 없어 조회만 할 수 있습니다.'));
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
          await ctx.api.post(`${SHEET}/results`, { items: [{ id: row.id, rowVersion: row.rowVersion,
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

  const body = h('div', { class: 'cd-body' });
  clear(root).append(body);
  mineTab(body).catch(error => body.append(notice('error', errorMessage(error))));
}
