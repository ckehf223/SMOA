import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';

const BASE = '/api/programs/callingSheet/items';
const ROUNDS = [['0', '신규'], ['1', '1차'], ['2', '2차'], ['3', '3차'], ['4', '4차'], ['5', '5차']];
const button = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const stamp = r => [r.date, r.time?.slice(0, 5)].filter(Boolean).join(' ');

export function createRoundAttempts({ ctx, opts, root, hasDraft, reload }) {
  function openDialog(title, opener) {
    const dialog = h('dialog', { class: 'panel calling-sheet-dialog calling-sheet-attempt-dialog', 'aria-label': title });
    const dismiss = () => { if (!dialog.querySelector('[aria-busy="true"]')) dialog.close(); };
    dialog.addEventListener('cancel', event => {
      if (dialog.querySelector('[aria-busy="true"]')) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    }, { once: true });
    root.append(dialog);
    return { dialog, dismiss };
  }

  async function input(row, code, opener) {
    if (hasDraft(row.id)) {
      ctx.toast('이 행의 변경을 먼저 저장한 뒤 결과를 입력하세요.', 'warn');
      return;
    }
    const title = `${row.targetName} · 차수별 결과 입력`;
    const { dialog, dismiss } = openDialog(title, opener);
    const messages = h('div', { role: 'status', tabindex: '-1' });
    const round = select(ROUNDS, code, { 'aria-label': '콜링 차수' });
    const parts = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date()).split(' ');
    const date = h('input', { type: 'date', required: true, min: '1900-01-01', max: '2100-12-31', value: parts[0] });
    const time = h('input', { type: 'time', value: parts[1] });
    const assigned = row.rounds?.find(r => r.code === code)?.callerName;
    const caller = h('input', { type: 'text', maxlength: 100, required: true, value: assigned || opts.defaultCaller || '' });
    const result = h('input', { type: 'text', maxlength: 100, required: true, autocomplete: 'off', placeholder: '예: 부재, 재통화, 만픽' });
    const notes = h('textarea', { rows: 4, maxlength: 2000, class: 'calling-sheet-attempt-notes', placeholder: '이번 콜링에서 확인한 내용을 입력하세요.' });
    const prior = h('div', { class: 'calling-sheet-attempt-prior' });
    const priorHistory = button('이 차수 이력 보기', event => history(row, event.currentTarget, round.value), 'btn small');
    const updatePrior = () => {
      const previous = row.roundResults?.[round.value];
      clear(prior).append(previous ? h('p', {}, h('strong', { text: `이 차수 최근 결과: ${previous.result}` }),
        h('small', { text: `${stamp(previous)} · ${previous.caller}` }))
        : h('p', { class: 'muted', text: '이 차수에 저장된 결과가 없습니다.' }));
      if (previous) prior.append(priorHistory);
    };
    round.addEventListener('change', () => {
      const name = row.rounds?.find(r => r.code === round.value)?.callerName;
      caller.value = name || opts.defaultCaller || '';
      updatePrior();
    });
    updatePrior();
    const requestId = crypto.randomUUID();
    const save = h('button', { type: 'submit', class: 'btn primary', text: '결과 저장 · 콜링 관리 등록' });
    const cancel = button('취소', dismiss);
    const form = h('form', { onsubmit: async event => {
      event.preventDefault();
      if (save.disabled || !form.reportValidity()) return;
      const controls = [...form.querySelectorAll('input, select, textarea, button')];
      controls.forEach(control => { control.disabled = true; });
      form.setAttribute('aria-busy', 'true');
      clear(messages).append(notice('info', '결과를 저장하고 있습니다.'));
      try {
        await ctx.api.post(`${BASE}/${row.id}/attempts`, { rowVersion: row.rowVersion, requestId,
          roundCode: round.value, date: date.value, time: time.value, caller: caller.value.trim(), result: result.value.trim(), notes: notes.value });
        form.removeAttribute('aria-busy');
        dialog.close();
        ctx.toast('차수별 결과와 콜링 관리 기록을 저장했습니다.', 'success');
        await reload();
      } catch (err) {
        clear(messages).append(notice('error', errorMessage(err)));
        messages.focus();
      } finally {
        form.removeAttribute('aria-busy');
        controls.forEach(control => { control.disabled = false; });
      }
    } }, h('header', { class: 'calling-sheet-attempt-heading' }, h('h3', { text: title }),
      h('p', { class: 'muted', text: '저장할 때마다 이력이 추가됩니다. 최신 결과는 콜링 날짜·시간 기준으로 표시합니다.' })),
    messages, h('div', { class: 'calling-sheet-attempt-fields' }, field('차수', round), field('콜링자', caller),
      field('콜링 날짜', date), field('콜링 시간', time)), prior, field('콜링 결과', result),
    field('이번 콜링 특이사항', notes),
    h('p', { class: 'muted calling-sheet-attempt-help', text: '신청 비고와 행의 공통 특이사항은 유지됩니다. 이 입력 내용은 콜링 관리에 새 기록으로 등록됩니다.' }),
    h('div', { class: 'row calling-sheet-attempt-actions' }, save, cancel));
    dialog.append(form);
    dialog.showModal();
    result.focus();
  }

  async function history(row, opener, code = '') {
    const { dialog, dismiss } = openDialog(`${row.targetName} · 콜링 이력`, opener);
    const body = h('div', { class: 'calling-sheet-attempt-history' }, notice('info', '콜링 이력을 불러오는 중입니다.'));
    const round = select([['', '전체 차수'], ...ROUNDS], code, { 'aria-label': '이력 차수' });
    dialog.append(h('h3', { text: `${row.targetName} · 콜링 이력` }),
      h('p', { class: 'muted', text: '최근 날짜·시간 순입니다. 같은 차수의 여러 기록도 함께 보관합니다.' }),
      field('차수별 보기', round), body, button('닫기', dismiss));
    dialog.showModal();
    try {
      const rows = await ctx.api.get(`${BASE}/${row.id}/attempts`);
      if (!dialog.isConnected) return;
      const render = () => {
        const visible = rows.filter(r => !round.value || r.roundCode === round.value);
        clear(body).append(...(visible.length ? visible.map(r => h('article', { class: 'calling-sheet-attempt-entry' },
          h('header', {}, h('span', { class: 'badge', text: r.roundLabel }), h('strong', { text: r.result }),
            rows[0].id === r.id ? h('span', { class: 'calling-sheet-attempt-latest', text: '최신' }) : null),
          h('small', { class: 'muted', text: `${stamp(r)} · ${r.caller}` }),
          r.notes ? h('p', { text: r.notes }) : null)) : [h('p', { class: 'muted', text: '저장된 콜링 기록이 없습니다.' })]));
      };
      round.addEventListener('change', render);
      render();
    } catch (err) { clear(body).append(notice('error', errorMessage(err))); }
  }

  function resultCell(row) {
    const latest = row.latestAttempt;
    return h('div', { class: 'calling-sheet-latest-result', title: latest ? `${row.callResult || '결과 미입력'} · ${latest.roundLabel} · ${stamp(latest)}` : row.callResult || '결과 미입력' }, h('strong', { text: row.callResult || '결과 미입력' }),
      latest ? h('small', { class: 'muted', text: `${latest.roundLabel} · ${stamp(latest)}` })
        : row.callResult ? h('small', { class: 'muted', text: '기존 결과 · 차수 이력 없음' }) : null,
      button(`이력 ${row.attemptCount || 0}건`, event => history(row, event.currentTarget), 'btn small calling-sheet-history-button'));
  }

  function roundCell(row, round, assignment) {
    const saved = row.roundResults?.[round.code];
    const canRecord = opts.canRecordAttempts && !row.deleted;
    const result = button(saved?.result || '결과 입력', event => canRecord
      ? input(row, round.code, event.currentTarget) : history(row, event.currentTarget, round.code),
    'btn small calling-sheet-round-outcome');
    result.setAttribute('aria-label', `${row.targetName} ${round.label} ${canRecord ? '결과 입력' : '결과 이력'}${saved ? ': ' + saved.result : ''}`);
    result.title = saved ? `${saved.result} · ${stamp(saved)} · ${saved.caller}` : '이 차수 결과 입력';
    if (assignment instanceof HTMLElement) assignment.classList.add('calling-sheet-round-owner');
    return h('div', { class: 'calling-sheet-round-result' },
      assignment || h('span', { class: 'muted', text: '미배정' }),
      canRecord || saved ? result : h('span', { class: 'muted', text: '결과 미입력' }));
  }
  return { resultCell, roundCell, history };
}
