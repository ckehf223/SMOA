import { clear, confirmAction, errorMessage, field, h, notice, select } from '../js/ui.js';

const BASE = '/api/programs/callingSheet/items';
const button = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const stamp = r => [r.date, r.time?.slice(0, 5)].filter(Boolean).join(' ');
let nextTimeId = 0;

export function createRoundAttempts({ ctx, opts, root, hasDraft, reload }) {
  const rounds = opts.defaultRounds.map(({code, label}) => [code, label]);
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
    const previous = row.roundResults?.[code];
    const roundLabel = rounds.find(([value]) => value === code)?.[1] || code;
    const title = `${row.targetName} · ${roundLabel} 결과 ${previous ? '수정' : '입력'}`;
    const { dialog, dismiss } = openDialog(title, opener);
    const messages = h('div', { role: 'status', tabindex: '-1' });
    const round = h('input', { type:'text', value:roundLabel, readonly:true, 'aria-label':'콜링 차수' });
    const parts = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date()).split(' ');
    const date = h('input', { type: 'date', required: true, min: '1900-01-01', max: '2100-12-31', value: previous?.date || parts[0] });
    const clock = (previous ? previous.time : parts[1]) || '';
    const hoursId = 'calling-hours-' + ++nextTimeId;
    const hour = h('input', {type:'text', inputmode:'numeric', maxlength:2, pattern:'(?:[01]?[0-9]|2[0-3])',
      list:hoursId, value:clock.split(':')[0], placeholder:'00~23', 'aria-label':'콜링 시 (24시간제)'});
    const minute = h('input', {type:'number', min:0, max:59, step:1, value:clock.split(':')[1] || '', placeholder:'00', 'aria-label':'콜링 분'});
    const time = h('div', {class:'calling-sheet-clock', role:'group', 'aria-label':'콜링 시간 (24시간제)'}, hour,h('span',{text:'시'}),minute,h('span',{text:'분'}),
      h('datalist',{id:hoursId},Array.from({length:24},(_,i)=>h('option',{value:String(i).padStart(2,'0'),label:i+'시'}))));
    const timeValue = () => hour.value.trim() ? hour.value.trim().padStart(2,'0')+':'+(minute.value || '0').padStart(2,'0') : '';
    const assigned = row.rounds?.find(r => r.code === code)?.callerName;
    const caller = h('input', { type: 'text', maxlength: 100, required: true, value: previous?.caller || assigned || opts.defaultCaller || '' });
    const result = h('input', { type: 'text', maxlength: 100, required: true, autocomplete: 'off', value:previous?.result || '', placeholder: '예: 부재, 재통화, 만픽' });
    const notes = h('textarea', { rows: 3, maxlength: 2000, value:previous?.notes || '', class: 'calling-sheet-attempt-notes', placeholder: '이번 콜링에서 확인한 내용을 입력하세요.' });
    const prior = h('div', { class: 'calling-sheet-attempt-prior' });
    const priorHistory = button('이 차수 이력 보기', event => history(row, event.currentTarget, code), 'btn small');
    const updatePrior = () => {
      clear(prior).append(previous ? h('p', {}, h('strong', { text: `이 차수 최근 결과: ${previous.result}` }),
        h('small', { text: `${stamp(previous)} · ${previous.caller}` }))
        : h('p', { class: 'muted', text: '이 차수에 저장된 결과가 없습니다.' }));
      if (previous) prior.append(priorHistory);
    };
    updatePrior();
    const requestId = crypto.randomUUID();
    const save = h('button', { type: 'submit', class: 'btn primary', text: previous ? '수정 저장' : '결과 저장' });
    const cancel = button('취소', dismiss);
    const reset = previous ? button('이 차수 초기화', () => {
      const count = row.roundAttemptCounts?.[code] || 1;
      if (confirmAction(`${roundLabel} 결과 ${count}건을 초기화할까요?\n연결된 콜링 관리 기록도 ${count}건 삭제됩니다. 다른 차수의 결과와 담당 배정은 유지됩니다.`)) void persist(true);
    },'btn danger') : null;
    async function persist(resetAll = false) {
      if (save.disabled) return;
      const controls = [...form.querySelectorAll('input, select, textarea, button')];
      controls.forEach(control => { control.disabled = true; });
      form.setAttribute('aria-busy', 'true');
      clear(messages).append(notice('info', resetAll ? '이 차수 결과를 초기화하고 있습니다.' : '결과를 저장하고 있습니다.'));
      try {
        if (resetAll) await ctx.api.post(`${BASE}/${row.id}/attempts/reset`,{rowVersion:row.rowVersion,roundCode:code,revision:row.roundRevisions?.[code]});
        else {
          const body = {rowVersion:row.rowVersion,roundCode:code,date:date.value,time:timeValue(),caller:caller.value.trim(),result:result.value.trim(),notes:notes.value};
          if (previous) await ctx.api.put(`${BASE}/${row.id}/attempts`,{...body,callingId:previous.id,callingVersion:previous.rowVersion});
          else await ctx.api.post(`${BASE}/${row.id}/attempts`,{...body,requestId});
        }
        form.removeAttribute('aria-busy'); dialog.close();
        ctx.toast(resetAll ? '이 차수 결과와 연결된 콜링 관리 기록을 초기화했습니다.' : '결과와 콜링 관리 기록을 저장했습니다.','success');
        await reload();
      } catch(err) {clear(messages).append(notice('error',errorMessage(err)));messages.focus();}
      finally {form.removeAttribute('aria-busy');controls.forEach(control=>{control.disabled=false;});}
    }
    const form = h('form', { onsubmit: async event => {
      event.preventDefault();
      if (save.disabled || !form.reportValidity()) return;
      if (minute.value && !hour.value.trim()) {hour.setCustomValidity('시(00~23)를 함께 입력하세요.');hour.reportValidity();return;}
      await persist();
    } }, h('header', { class: 'calling-sheet-attempt-heading' }, h('h3', { text: title }),
      h('p', { class: 'muted', text: previous ? '기존 최신 결과를 수정합니다. 콜링 관리의 같은 기록에도 반영됩니다.' : '선택한 차수에 결과를 저장합니다. 콜링 관리에도 함께 등록됩니다.' })),
    messages, h('div', { class: 'calling-sheet-attempt-fields' }, field('차수', round), field('콜링자', caller),
      field('콜링 날짜', date), field('콜링 시간', time)), prior, field('콜링 결과', result),
    field('이번 콜링 특이사항', notes),
    h('div', { class: 'row calling-sheet-attempt-actions' }, reset, save, cancel));
    hour.addEventListener('input',()=>hour.setCustomValidity(''));
    minute.addEventListener('input',()=>hour.setCustomValidity(''));
    dialog.append(form);
    dialog.showModal();
    result.focus();
  }

  async function history(row, opener, code = '') {
    const { dialog, dismiss } = openDialog(`${row.targetName} · 콜링 이력`, opener);
    const body = h('div', { class: 'calling-sheet-attempt-history' }, notice('info', '콜링 이력을 불러오는 중입니다.'));
    const round = select([['', '전체 차수'], ...rounds], code, { 'aria-label': '이력 차수' });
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
