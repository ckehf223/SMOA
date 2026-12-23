import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { openMemberPicker } from './member-picker.js';
import { sexLabel, showAssignmentText, showManpik } from './calling-manpik.js';
import { assignmentChange, isManpikResult, koreaDay } from './calling-distribute-model.js';

const labels = { pending: '미완료', done: '완료' };
const button = (text, onclick, cls = 'btn small') => h('button', { type: 'button', class: cls, text, onclick });
function dateTime(time) {
  const stamp = Date.parse(time);
  return Number.isFinite(stamp) ? new Date(stamp + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ') : '';
}
const keyOf = x => x.row.id + '/' + x.round.code;
const pending = x => x.state === 'pending';
const personKey = r => r.callerEmployeeId || 'name:' + r.callerName;

export function mountAssignmentHistory({ root, today, members, canAssign, districtName, entries, saveRounds, refresh,
  ctx, canRecord, openResult, canExport }) {
  const from = h('input', { type: 'date', value: koreaDay(new Date(today), -6), required: true });
  const to = h('input', { type: 'date', value: today, required: true });
  const state = select([['', '전체 상태'], ...Object.entries(labels), ['changed', '변경 이력 있음']], '', { 'aria-label': '배분 상태' });
  const person = select([['', '전체 콜링자']], '', { 'aria-label': '배분 콜링자' });
  const query = h('input', { type: 'search', placeholder: '대상자 또는 인도자', 'aria-label': '배분 내역 검색' });
  function range(start, end) {
    from.value = koreaDay(new Date(today), start);
    to.value = koreaDay(new Date(today), end);
    load();
  }
  const filters = h('div', { class: 'ca-history-filters' },
    field('시작일', from), field('종료일', to),
    h('div', { class: 'ca-period' }, button('오늘', () => range(0, 0)), button('어제', () => range(-1, -1)),
      button('최근 7일', () => range(-6, 0)), button('조회', load, 'btn small primary')), person, state, query);
  const list = h('div'), message = h('div', { 'aria-live': 'polite' });
  const foot = h('div', { class: 'cd-sticky ca-history-actions', hidden: true });
  const body = h('div', {}, filters, list, foot);
  let items = [], visible = [], generation = 0, saving = false;
  const picked = new Set();
  const exportButton = button('만픽 추출', () => exportVisible(), 'btn small primary');
  exportButton.hidden = true;
  root.append(h('header', { class: 'ca-row' }, h('span', { class: 'ca-title' },
    h('strong', { text: '배분 내역' }),
    h('small', { text: canAssign ? '배분일은 완료 건도 수정할 수 있습니다. 콜링자 변경과 배분 취소는 미완료 건만 가능합니다.' : '배분일 기준으로 표시합니다.' })),
    canExport ? exportButton : null), message, body);
  function exportable(x) { return x.state === 'done' && x.row.manpikRound === x.round.code; }
  async function preview(x) {
    if (saving || !isManpikResult(x.result)) return;
    const token = generation;
    try {
      const { item } = await ctx.api.get('/api/programs/' + ctx.programId + '/items/' + x.row.id + '/worksheet');
      if (!root.isConnected || root.hidden || token !== generation) return;
      if (item.rowVersion !== x.row.rowVersion || item.roundRevisions?.[x.round.code] !== x.row.roundRevisions?.[x.round.code])
        return load(notice('warn', '배분이나 결과가 바뀌었습니다. 새 내역에서 다시 추출하세요.'));
      showAssignmentText(root, koreaDay(new Date(x.round.assignedAt)), item, x.round, undefined, ctx, !canRecord && canExport);
    } catch (error) { clear(message).append(notice('error', errorMessage(error))); }
  }
  function editDate({ row, round }) {
    if (!canAssign || saving) return;
    const current = koreaDay(new Date(round.assignedAt));
    const date = h('input', { type:'date', required:true, min:'1900-01-01', max:'2100-12-31', value:current, 'aria-label':'새 배분일' });
    const dialog = h('dialog', { class:'panel cd-dialog ca-date-dialog', 'aria-label':'배분일 수정' });
    const error = h('p', { role:'alert' });
    const cancel = button('취소', () => dialog.close(), 'btn');
    const save = h('button', { type:'submit', class:'btn primary', text:'배분일 저장' });
    const form = h('form', {},
      h('h3', { text:'배분일 수정' }),
      h('strong', { text:[row.targetName, round.code + '차', round.callerName].join(' · ') }),
      h('p', { class:'muted', text:'현재 배분일 ' + current + ' · 배분 시각과 실제 통화일은 유지됩니다.' }),
      field('새 배분일', date), error, h('div', { class:'row' }, cancel, save));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving || !form.reportValidity()) return;
      const assignedDate = date.value;
      if (assignedDate === current) { dialog.close(); return; }
      saving = cancel.disabled = save.disabled = date.disabled = true;
      save.textContent = '저장 중…';
      error.textContent = '';
      let feedback;
      try {
        await ctx.api.put('/api/programs/' + ctx.programId + '/assignments/date',
          { id:row.id, code:round.code, rowVersion:row.rowVersion, assignedDate });
        const outside = assignedDate < from.value || assignedDate > to.value;
        feedback = notice('info', '배분일을 ' + assignedDate + '로 변경했습니다.' +
          (outside ? ' 현재 조회 기간 밖이라 목록에서 제외됩니다.' : ''));
      } catch (e) {
        if (e.status !== 409 && e.status !== 404) { error.textContent = errorMessage(e); return; }
        feedback = notice('warn','배분이 변경되어 저장하지 못했습니다. 최신 내역을 확인하세요.');
      } finally {
        saving = cancel.disabled = save.disabled = date.disabled = false;
        save.textContent = '배분일 저장';
      }
      dialog.close();
      refresh();
      await load(feedback);
    });
    dialog.addEventListener('cancel', e => { if (saving) e.preventDefault(); });
    dialog.addEventListener('close', () => dialog.remove(), { once:true });
    dialog.append(form);
    root.append(dialog);
    dialog.showModal();
  }
  async function showHistory({ row, round }) {
    const title = row.targetName + ' · ' + round.code + '차 배분 이력';
    const content = h('div', { role: 'status', text: '배분 이력을 불러오는 중입니다.' });
    const dialog = h('dialog', { class: 'panel cd-dialog ca-log-dialog', 'aria-label': title, onclose: () => dialog.remove() },
      h('header', { class: 'cd-dialog-head' }, h('h3', { text: title }), button('닫기', () => dialog.close(), 'btn small cd-close')),
      content);
    root.append(dialog);
    dialog.showModal();
    try {
      const params = new URLSearchParams({ id: row.id, code: round.code, rowVersion: row.rowVersion });
      const history = await ctx.api.get('/api/programs/' + ctx.programId + '/assignments/history?' + params);
      if (!dialog.open) return;
      const event = (entry, current = false) => {
        const action = entry.nextCaller ? '변경' : '취소';
        const name = entry.nextCaller ? entry.callerName + ' → ' + entry.nextCaller : entry.callerName;
        return h('li', {},
          h('span', { class: 'cd-tag', text: current ? '현재 배분' : action }),
          h('div', { class: 'cd-row-text' }, h('strong', { text: name }),
            h('small', { text: '배분 ' + (dateTime(entry.assignedAt) || '일시 미기록') }),
            current ? null : h('small', { text: action + ' ' + (dateTime(entry.endedAt) || '일시 미기록') })));
      };
      clear(content).append(h('ol', { class: 'ca-log-list' },
        event(round, true), history.slice().reverse().map(e => event(e))));
    } catch (error) {
      if (dialog.open) clear(content).append(notice('error', error.status === 409
        ? '배분 정보가 바뀌었습니다. 창을 닫고 다시 조회하세요.' : errorMessage(error)));
    }
  }
  async function showTarget({ row, round }) {
    const dialog = h('dialog', { class: 'panel cd-dialog ca-target-dialog', 'aria-label': '대상자 정보',
      onclose: () => dialog.remove() });
    const content = h('div', { role: 'status', text: '대상자 정보를 불러오는 중입니다.' });
    dialog.append(h('header', { class: 'cd-dialog-head' },
      h('h3', { text: row.targetName + ' · 대상자 정보' }), button('닫기', () => dialog.close(), 'btn small cd-close')), content);
    root.append(dialog);
    dialog.showModal();
    try {
      const { item } = await ctx.api.get('/api/programs/' + ctx.programId + '/items/' + row.id + '/worksheet');
      if (!dialog.open) return;
      const current = item.roundResults?.[round.code];
      const details = current?.details || {};
      const fields = [
        ['구역', districtName(item)], ['인도자', item.introducerName], ['찾기일', item.foundDate],
        ['연락처', item.phone || (item.phoneLast4 ? '끝 ' + item.phoneLast4 : '')],
        ['성별', sexLabel(item.sexCode)], ['나이', item.ageText], ['거주지', item.residence],
        ['학교/직장정보', details.schoolWork], ['MBTI', details.mbti], ['컨설팅 주제', item.consultTopic],
        ['선호 장소', details.preferredPlace || item.preferredPlace], ['신청 비고', item.applicationRemarks],
        ['콜링 특이사항', item.notes], [round.code + '차 콜링자', round.callerName],
        ['결과', current?.result], ['만남 일시', [details.meetingDate, details.meetingTime].filter(Boolean).join(' ')],
        ['결과 특이사항', current?.notes]
      ];
      clear(content).append(h('dl', { class: 'cd-info' }, fields.map(([key, value]) =>
        [h('dt', { text: key }), h('dd', { text: value || '—' })]).flat()));
    } catch (error) {
      if (dialog.open) clear(content).append(notice('error', errorMessage(error)));
    }
  }
  async function exportVisible() {
    const selection = new Map(visible.filter(exportable).map(x => [x.row.id, x.round.code]));
    if (!selection.size || saving) return;
    const query = new URLSearchParams({ assignedFrom: from.value, assignedTo: to.value });
    try { await showManpik({ ctx, root, day: to.value, query, selection }); }
    catch (error) { clear(message).append(notice('error', errorMessage(error))); }
  }
  async function editResult(x, opener) {
    if (saving) return;
    saving = true;
    try {
      const dialog = await openResult(x.row, x.round.code, opener);
      if (dialog?.open) await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
      if (dialog?.returnValue !== 'saved') return;
      refresh();
    } catch (error) {
      clear(message).append(notice('error', errorMessage(error)));
      return;
    } finally { saving = false; }
    await load();
  }
  function changeCaller(trigger, row) {
    openMemberPicker({ host: root, title: '새 콜링자 선택', trigger, emptyLabel: '', loadOptions: members, compact: true,
      onSelect: member => { if (member?.id) void apply(member, row); } });
  }
  for (const input of [from, to]) input.onchange = () => {
    generation++; list.style.removeProperty('min-height'); picked.clear(); foot.hidden = true; clear(message);
    clear(list).append(notice('info', '조회 버튼을 눌러 선택한 기간의 내역을 확인하세요.'));
    items = []; exportButton.disabled = true; person.disabled = state.disabled = query.disabled = true;
  };
  person.onchange = state.onchange = query.oninput = () => { picked.clear(); render(); };

  async function load(feedback) {
    if (saving) return;
    const start = from.value, end = to.value, token = ++generation;
    clear(message);
    if (feedback instanceof Node) message.append(feedback);
    picked.clear(); items = []; foot.hidden = true; exportButton.disabled = true;
    person.disabled = state.disabled = query.disabled = true;
    if (!start || !end || start > end) return clear(list).append(notice('warn', '시작일과 종료일을 확인하세요.'));
    // Keep the list height stable when a result editor closes far down the page.
    list.style.minHeight = list.offsetHeight + 'px';
    clear(list).append(notice('info', '배분 내역을 불러오는 중입니다.'));
    try {
      const next = await entries(start, end);
      if (token !== generation || !root.isConnected) return;
      items = next;
      const callers = new Map(items.map(({ round }) => [personKey(round), round.callerName]));
      const previous = person.value;
      clear(person).append(h('option', { value: '', text: '전체 콜링자' }),
        ...[...callers].sort((a, b) => String(a[1]).localeCompare(b[1], 'ko')).map(([id, name]) => h('option', { value: id, text: name })));
      if (callers.has(previous)) person.value = previous;
      person.disabled = state.disabled = query.disabled = false;
      render();
    } catch (error) {
      if (token === generation) clear(list).append(notice('error', errorMessage(error)));
    } finally {
      if (token === generation) list.style.removeProperty('min-height');
    }
  }

  function render() {
    const term = query.value.trim().toLowerCase();
    visible = items.filter(x => (state.value === 'changed' ? x.hasChanges : !state.value || state.value === x.state)
      && (!person.value || person.value === personKey(x.round))
      && (!term || [x.row.targetName, x.row.introducerName].some(name => name?.toLowerCase().includes(term))));
    const count = visible.filter(exportable).length;
    exportButton.disabled = !count;
    exportButton.hidden = !count;
    exportButton.textContent = '만픽 일괄 추출 ' + count + '건';
    const open = visible.filter(pending);
    const all = h('input', { type: 'checkbox', disabled: !open.length, onchange: () => {
      for (const x of open) all.checked ? picked.add(keyOf(x)) : picked.delete(keyOf(x));
      render();
    } });
    function actions() {
      if (!canAssign) return;
      const selectedPending = open.filter(x => picked.has(keyOf(x))).length;
      all.checked = open.length > 0 && selectedPending === open.length;
      all.indeterminate = selectedPending > 0 && !all.checked;
      foot.hidden = !picked.size;
      clear(foot).append(h('strong', { text: '선택 ' + picked.size + '건' }),
        button('콜링자 변경', e => changeCaller(e.currentTarget), 'btn primary small'),
        button('배분 취소', () => apply(null), 'btn small danger'));
    }
    clear(list);
    if (!visible.length) { foot.hidden = true; list.append(notice('info', '조건에 맞는 배분 내역이 없습니다.')); return; }
    list.append(h('div', { class: 'ca-history-summary' },
      canAssign ? h('label', { class: 'cd-check' }, all, '미완료 ' + open.length + '건 전체 선택') : null,
      h('small', { text: '전체 ' + visible.length + '건 · 완료 ' + visible.filter(x => x.state === 'done').length + '건' })));
    list.append(h('ul', { class: 'cd-rows' }, visible.map(x => {
      const { row, round } = x;
      const detail = [districtName(row), row.introducerName && '인도 ' + row.introducerName, x.result].filter(Boolean);
      const checkable = canAssign && pending(x);
      const editable = canRecord && (pending(x) || row.roundResults?.[round.code]);
      return h('li', { class: 'ca-record' }, h('div', { class: 'cd-row-main' },
        checkable ? h('input', { type: 'checkbox', 'aria-label': row.targetName + ' ' + round.code + '차 선택',
          checked: picked.has(keyOf(x)), onchange: e => { e.target.checked ? picked.add(keyOf(x)) : picked.delete(keyOf(x)); actions(); } }) : null,
        h('span', { class: 'cd-row-text' },
          button(row.targetName + ' · ' + round.code + '차', () => showTarget(x), 'ca-target-link'),
          h('small', { text: detail.join(' · ') }))),
        h('span', { class: 'cd-row-text' }, h('strong', { text: round.callerName }),
          round.assignedAt && canAssign ? h('button', { type:'button', class:'ca-date-edit', 'aria-haspopup':'dialog',
            'aria-label':row.targetName + ' ' + round.code + '차 배분일 수정', onclick:()=>editDate(x) },
            '배분 ' + dateTime(round.assignedAt).slice(5,16), h('span', { text:'수정' }))
            : round.assignedAt ? h('small', { text:'배분 ' + dateTime(round.assignedAt).slice(5,16) }) : null),
        h('span', { class: 'cd-tag cd-tag-' + x.state, text: labels[x.state] }),
        h('div', { class: 'ca-record-actions' },
          editable ? button(pending(x) ? '결과 입력' : '결과 수정', e => editResult(x, e.currentTarget), 'btn small primary') : null,
          canRecord || canExport ? h('button', { type:'button', class:'btn small cd-manpik', text:'만픽 추출',
            disabled:!isManpikResult(x.result), onclick:()=>preview(x) }) : null,
          checkable ? button('콜링자 변경', e => changeCaller(e.currentTarget, x)) : null,
          checkable ? button('배분 취소', () => apply(null, x), 'btn small danger') : null),
        h('button', { type: 'button', class: 'btn small ca-log-button', text: '이력', 'aria-haspopup': 'dialog',
          'aria-label': row.targetName + ' ' + round.code + '차 배분 이력', onclick: () => showHistory(x) }));
    })));
    actions();
  }

  async function apply(member, one) {
    if (saving || !canAssign) return;
    const chosen = visible.filter(x => pending(x) && (one ? x === one : picked.has(keyOf(x))) && (!member || x.round.callerEmployeeId !== member.id));
    if (!chosen.length) { clear(message).append(notice('info', '이미 같은 콜링자에게 배분되어 있습니다.')); root.scrollIntoView({ block: 'start' }); return; }
    const operation = member ? '콜링자를 변경' : '배분을 취소';
    const target = one ? one.row.targetName + ' · ' + one.round.code + '차 · ' + one.round.callerName : '선택한 ' + chosen.length + '건';
    const prompt = member ? target + '의 콜링자를 ' + member.name + '(으)로 변경할까요?'
      : target + ' 배분을 취소할까요? 취소 이력은 남지 않으며 다른 차수와 시트 메모는 유지됩니다.';
    if (!window.confirm(prompt)) return;
    saving = body.inert = true;
    clear(message).append(notice('info', '변경 사항을 저장하고 있습니다.'));
    root.scrollIntoView({ block: 'start' });
    let feedback;
    try {
      const count = await saveRounds(chosen.map(x => assignmentChange(x.row, x.round.code, member?.id)));
      feedback = notice('info', count + '건의 ' + operation + '했습니다.' + (member ? ' 새 콜링자 · ' + member.name : ''));
    } catch (error) {
      const reason = error.status === 409 ? '그 사이 결과나 배분이 바뀌었습니다. 새 내역을 확인하세요.' : errorMessage(error);
      feedback = notice('error', (error.saved ? error.saved + '건 저장 후 중단했습니다. ' : '') + reason);
    } finally {
      saving = body.inert = false;
    }
    refresh();
    await load(feedback);
  }
  return { load, busy: () => saving };
}
