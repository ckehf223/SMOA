import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { openMemberPicker } from './member-picker.js';
import { assignmentChange, assignmentEntries, koreaDay } from './calling-distribute-model.js';

const labels = { pending: '미완료', done: '완료', changed: '변경', reset: '초기화' };
const button = (text, onclick, cls = 'btn small') => h('button', { type: 'button', class: cls, text, onclick });
const dateTime = time => time ? new Date(Date.parse(time) + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ') : '';
const keyOf = x => x.row.id + '/' + x.round.code;
const pending = x => x.state === 'pending';
const personKey = r => r.callerEmployeeId || 'name:' + r.callerName;

export function openAssignmentHistory({ root, today, members, canAssign, districtName, fetchPage, saveRounds, refresh }) {
  const from = h('input', { type: 'date', value: koreaDay(new Date(today), -6), required: true });
  const to = h('input', { type: 'date', value: today, required: true });
  const state = select([['', '전체 상태'], ...Object.entries(labels)], '', { 'aria-label': '배분 상태' });
  const person = select([['', '전체 콜링자']], '', { 'aria-label': '배분 콜링자' });
  const query = h('input', { type: 'search', placeholder: '대상자 또는 인도자', 'aria-label': '배분 내역 검색' });
  const filters = h('div', { class: 'ca-history-filters' },
    field('시작일', from), field('종료일', to), button('오늘', () => { from.value = to.value = today; load(); }),
    button('조회', load), person, state, query);
  const list = h('div'), message = h('div', { 'aria-live': 'polite' });
  const foot = h('div', { class: 'cd-sticky ca-history-actions', hidden: true });
  const body = h('div', {}, filters, list, foot);
  const close = button('닫기', () => dialog.close(), 'btn small cd-close');
  const dialog = h('dialog', { class: 'panel cd-dialog ca-dialog ca-history', 'aria-label': '배분 내역',
    onclose: () => { generation++; dialog.remove(); }, oncancel: event => { if (saving) event.preventDefault(); } },
    h('header', { class: 'cd-dialog-head' }, h('div', {}, h('h3', { text: '배분 내역' }),
      h('small', { text: '배분일·변경일 기준입니다. 완료된 차수와 통화 기록은 그대로 유지됩니다.' })), close),
    message, body);
  let items = [], visible = [], generation = 0, saving = false;
  const picked = new Set();
  root.append(dialog);
  dialog.showModal();
  for (const input of [from, to]) input.onchange = () => {
    generation++; picked.clear(); foot.hidden = true; clear(message);
    clear(list).append(notice('info', '조회 버튼을 눌러 선택한 기간의 내역을 확인하세요.'));
    items = []; person.disabled = state.disabled = query.disabled = true;
  };
  person.onchange = state.onchange = query.oninput = () => { picked.clear(); render(); };

  async function load(feedback) {
    if (saving) return;
    const start = from.value, end = to.value, token = ++generation;
    clear(message);
    if (feedback instanceof Node) message.append(feedback);
    picked.clear(); items = []; foot.hidden = true;
    person.disabled = state.disabled = query.disabled = true;
    clear(list);
    if (!start || !end || start > end) return list.append(notice('warn', '시작일과 종료일을 확인하세요.'));
    list.append(notice('info', '배분 내역을 불러오는 중입니다.'));
    try {
      const rows = new Map();
      for (let page = 1; ; page++) {
        const data = await fetchPage({ assignedFrom: start, assignedTo: end, page });
        if (token !== generation || !dialog.open) return;
        const before = rows.size;
        for (const row of data.items) rows.set(row.id, row);
        if (rows.size >= data.total) break;
        if (before === rows.size) throw Error('조회 중 배분 내역이 바뀌었습니다. 다시 조회하세요.');
      }
      items = assignmentEntries([...rows.values()], start, end);
      const callers = new Map(items.map(({ round }) => [personKey(round), round.callerName]));
      const previous = person.value;
      clear(person).append(h('option', { value: '', text: '전체 콜링자' }),
        ...[...callers].sort((a, b) => String(a[1]).localeCompare(b[1], 'ko')).map(([id, name]) => h('option', { value: id, text: name })));
      if (callers.has(previous)) person.value = previous;
      person.disabled = state.disabled = query.disabled = false;
      render();
    } catch (error) {
      if (token === generation) clear(list).append(notice('error', errorMessage(error)));
    }
  }

  function render() {
    const term = query.value.trim().toLowerCase();
    visible = items.filter(x => (!state.value || state.value === x.state) && (!person.value || person.value === personKey(x.round))
      && (!term || [x.row.targetName, x.row.introducerName].some(name => name?.toLowerCase().includes(term))));
    const open = visible.filter(pending);
    const all = h('input', { type: 'checkbox', disabled: !open.length, onchange: () => {
      for (const x of open) all.checked ? picked.add(keyOf(x)) : picked.delete(keyOf(x));
      render();
    } });
    function actions() {
      if (!canAssign) return;
      all.checked = open.length > 0 && picked.size === open.length;
      all.indeterminate = picked.size > 0 && !all.checked;
      foot.hidden = !picked.size;
      clear(foot).append(h('strong', { text: '선택 ' + picked.size + '건' }),
        button('콜링자 변경', e => openMemberPicker({ host: dialog, title: '새 콜링자 선택', trigger: e.currentTarget,
          emptyLabel: '', loadOptions: members, compact: true, onSelect: member => { if (member?.id) void apply(member); } }), 'btn primary small'),
        button('배분 초기화', () => apply(null), 'btn small danger'));
    }
    clear(list);
    if (!visible.length) { foot.hidden = true; list.append(notice('info', '조건에 맞는 배분 내역이 없습니다.')); return; }
    list.append(h('div', { class: 'ca-history-summary' },
      canAssign ? h('label', { class: 'cd-check' }, all, '미완료 ' + open.length + '건 전체 선택') : null,
      h('small', { text: '전체 ' + visible.length + '건 · 완료 ' + visible.filter(x => x.state === 'done').length + '건' })));
    list.append(h('ul', { class: 'cd-rows' }, visible.map(x => {
      const { row, round } = x;
      const archived = round.endedAt;
      const action = round.callerName + (round.nextCaller ? ' → ' + round.nextCaller : '');
      const detail = [districtName(row), row.introducerName && '인도 ' + row.introducerName, x.result].filter(Boolean);
      const checkable = canAssign && pending(x);
      return h('li', { class: 'cd-row' }, h(checkable ? 'label' : 'div', { class: 'cd-row-main' },
        checkable ? h('input', { type: 'checkbox', 'aria-label': row.targetName + ' ' + round.code + '차 선택',
          checked: picked.has(keyOf(x)), onchange: e => { e.target.checked ? picked.add(keyOf(x)) : picked.delete(keyOf(x)); actions(); } }) : null,
        h('span', { class: 'cd-row-text' },
          h('strong', { text: row.targetName + ' · ' + round.code + '차 · ' + action }),
          h('small', { text: detail.join(' · ') }),
          round.assignedAt ? h('small', { text: '배분 ' + dateTime(round.assignedAt) }) : null,
          archived ? h('small', { text: labels[x.state] + ' ' + dateTime(archived) }) : null),
        h('span', { class: 'cd-tag cd-tag-' + x.state, text: labels[x.state] })));
    })));
    actions();
  }

  async function apply(member) {
    if (saving || !canAssign) return;
    const chosen = visible.filter(x => pending(x) && picked.has(keyOf(x)) && (!member || x.round.callerEmployeeId !== member.id));
    if (!chosen.length) { clear(message).append(notice('info', '이미 같은 콜링자에게 배분되어 있습니다.')); dialog.scrollTop = 0; return; }
    const operation = member ? '콜링자를 변경' : '배분을 초기화';
    const detail = member ? '새 콜링자 · ' + member.name + '\n' : '';
    if (!window.confirm(detail + '선택한 미완료 ' + chosen.length + '건의 ' + operation + '할까요?\n이전 차수와 통화 결과, 특이사항은 유지됩니다.')) return;
    saving = body.inert = close.disabled = true;
    clear(message).append(notice('info', '변경 사항을 저장하고 있습니다.'));
    dialog.scrollTop = 0;
    let feedback;
    try {
      const count = await saveRounds(chosen.map(x => assignmentChange(x.row, x.round.code, member?.id)));
      feedback = notice('info', count + '건의 ' + operation + '했습니다.' + (member ? ' 새 콜링자 · ' + member.name : ''));
    } catch (error) {
      const reason = error.status === 409 ? '그 사이 결과나 배분이 바뀌었습니다. 새 내역을 확인하세요.' : errorMessage(error);
      feedback = notice('error', (error.saved ? error.saved + '건 저장 후 중단했습니다. ' : '') + reason);
    } finally {
      saving = body.inert = close.disabled = false;
    }
    refresh();
    await load(feedback);
  }
  void load();
}
