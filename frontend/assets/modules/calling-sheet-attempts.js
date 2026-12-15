import { clear, confirmAction, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { callingSheetApiBase } from './calling-sheet-api.js';

const button = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const stamp = r => [r.date, r.time ? `${Number(r.time.slice(0,2))}시` : ''].filter(Boolean).join(' ');
let nextTimeId = 0;
let nextHistoryId = 0;

export function createRoundAttempts({ ctx, opts, root, getAssigned, getDraft, setDraft,
  saveImmediately = () => false, saveRow = async () => false, afterSaved = () => {}, inlineHistory = () => false,
  createResultControl = null, showPopup }) {
  const BASE=callingSheetApiBase(ctx.programId)+'/items';
  const rounds = opts.defaultRounds.map(({code, label}) => [code, label]);
  const inlinePanels = new WeakMap();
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
    const show = () => showPopup && opener ? showPopup(dialog, opener, { preferSide: true }) : dialog.showModal();
    return { dialog, dismiss, show };
  }

  async function input(row, code, opener) {
    if (!opts.canRecordAttempts || row.deleted) return history(row, opener, code);
    const immediate = saveImmediately() === true;
    const assigned = getAssigned(row,code);
    if (!assigned?.callerName?.trim() || assigned.remove) {
      ctx.toast(immediate ? '이 차수의 담당자를 먼저 선택해 주세요.'
        : '이 차수의 담당자를 먼저 선택하세요. 저장 전에도 결과를 함께 입력할 수 있습니다.', 'warn');
      return;
    }
    const stored = row.roundResults?.[code];
    const pending = getDraft(row,code);
    const previous = pending ? pending.action === 'reset' ? null : pending : stored;
    const roundLabel = rounds.find(([value]) => value === code)?.[1] || code;
    const title = `${row.targetName} · ${roundLabel} 결과 ${previous ? '수정' : '입력'}`;
    const { dialog, dismiss, show } = openDialog(title, opener);
    const messages = h('div', { role: 'status', tabindex: '-1' });
    const round = h('input', { type:'text', value:roundLabel, readonly:true, 'aria-label':'콜링 차수' });
    const parts = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date()).split(' ');
    const date = h('input', { type: 'date', required: true, min: '1900-01-01', max: '2100-12-31', value: previous?.date || parts[0] });
    const clock = (previous ? previous.time : parts[1]) || '';
    const hoursId = 'calling-hours-' + ++nextTimeId;
    const hour = h('input', {type:'text', inputmode:'numeric', maxlength:2, pattern:'(?:[01]?[0-9]|2[0-3])',
      list:hoursId, value:clock.split(':')[0], placeholder:'00~23', 'aria-label':'콜링 시 (24시간제)'});
    const time = h('div', {class:'calling-sheet-clock', role:'group', 'aria-label':'콜링 시간 (24시간제)'}, hour,h('span',{text:'시'}),
      h('datalist',{id:hoursId},Array.from({length:24},(_,i)=>h('option',{value:String(i).padStart(2,'0'),label:i+'시'}))));
    const timeValue = () => hour.value.trim() ? hour.value.trim().padStart(2,'0')+':00' : '';
    const caller = h('input', { type: 'text', maxlength: 100, required: true, value: previous?.caller || assigned.callerName });
    const resultPicker = createResultControl?.(previous?.result || '', '콜링 결과');
    const result = resultPicker?.control || h('input', { type: 'text', maxlength: 100, required: true, autocomplete: 'off', value:previous?.result || '', placeholder: '예: 부재, 재통화, 만픽' });
    const notes = h('textarea', { rows: 3, maxlength: 2000, value:previous?.notes || '', class: 'calling-sheet-attempt-notes', placeholder: '이번 콜링에서 확인한 내용을 입력하세요.' });
    const prior = h('div', { class: 'calling-sheet-attempt-prior' });
    const priorHistory = button(inlineHistory() ? '전체 이력 보기' : '이 차수 이력 보기', event => history(row, event.currentTarget, code), 'btn small');
    const updatePrior = () => {
      clear(prior).append(previous ? h('p', {}, h('strong', { text: `이 차수 최근 결과: ${previous.result}` }),
        h('small', { text: `${stamp(previous)} · ${previous.caller}` }))
        : h('p', { class: 'muted', text: '이 차수에 저장된 결과가 없습니다.' }));
      if (previous) prior.append(priorHistory);
    };
    updatePrior();
    const requestId = pending?.requestId || crypto.randomUUID();
    const saveLabel = immediate ? '결과 저장' : '입력 적용';
    const save = h('button', { type: 'submit', class: 'btn primary', text: saveLabel });
    const cancel = button('취소', dismiss);
    const resetLabel = immediate ? '이 차수 초기화 저장' : '이 차수 초기화';
    const reset = stored ? button(resetLabel, () => {
      const count = row.roundAttemptCounts?.[code] || 1;
      const effect = immediate ? `연결된 콜링 관리 기록도 ${count}건 삭제하고 저장합니다.`
        : `상단 저장을 누르면 연결된 콜링 관리 기록도 ${count}건 삭제됩니다.`;
      if (confirmAction(`${roundLabel} 결과 ${count}건을 초기화할까요?\n${effect} 다른 차수의 결과와 담당 배정은 유지됩니다.`)) void persist(true);
    },'btn danger') : null;
    async function persist(resetAll = false) {
      if (save.disabled) return;
      const value = resetAll ? {action:'reset',roundCode:code,revision:row.roundRevisions?.[code]} : {
        action:stored?'edit':'create',roundCode:code,date:date.value,time:timeValue(),caller:caller.value.trim(),result:result.value.trim(),notes:notes.value,
        ...(stored ? {callingId:stored.id,callingVersion:stored.rowVersion} : {requestId})};
      if (!setDraft(row,code,value)) return;
      if (immediate) {
        const controls = [...form.querySelectorAll('input, select, textarea, button')].filter(control => !control.disabled);
        const body = [...form.children].filter(child => child !== messages).map(node => ({ node, inert: node.inert }));
        controls.forEach(control => { control.disabled = true; });
        body.forEach(({node}) => { node.inert = true; });
        form.setAttribute('aria-busy', 'true');
        save.textContent = resetAll ? '초기화 저장 중…' : '저장 중…';
        if (resetAll) reset.textContent = '초기화 저장 중…';
        messages.textContent = resetAll ? '이 차수의 결과를 초기화하고 있습니다.' : '콜링 결과를 저장하고 있습니다.';
        let saved = false;
        try {
          saved = await saveRow(row) === true;
          if (!saved) clear(messages).append(notice('error', '저장하지 못했습니다. 입력 내용은 유지됩니다. 다시 저장해 주세요.'));
        } catch (err) {
          clear(messages).append(notice('error', errorMessage(err)));
        } finally {
          form.removeAttribute('aria-busy');
          body.forEach(({node,inert}) => { node.inert = inert; });
          controls.forEach(control => { control.disabled = false; });
          save.textContent = saveLabel;
          if (reset) reset.textContent = resetLabel;
        }
        if (!saved) {
          messages.focus({ preventScroll: true });
          return;
        }
        dialog.close();
        try { await afterSaved(row); }
        catch (err) { ctx.toast('저장했습니다. 화면을 다시 확인해 주세요. ' + errorMessage(err), 'warn'); }
        return;
      }
      dialog.close();
      ctx.toast('입력을 적용했습니다. 상단 저장을 누르면 담당과 결과가 함께 저장됩니다.','info');
    }
    // In a short anchored editor the selected result must be visible above the sticky actions.
    const resultField = field('콜링 결과', resultPicker?.element || result);
    if (showPopup && reset) prior.append(reset);
    const form = h('form', { onsubmit: async event => {
      event.preventDefault();
      if (save.disabled || !form.reportValidity()) return;
      await persist();
    } }, h('header', { class: 'calling-sheet-attempt-heading' }, h('h3', { text: title }),
      h('p', { class: 'muted', text: showPopup
        ? stored ? '담당 변경을 반영하고 기존 콜링 기록을 수정합니다.' : '담당 변경을 반영하고 콜링 관리에 새 기록을 추가합니다.'
        : immediate
        ? '결과 저장을 누르면 이 대상자의 변경한 담당과 결과를 함께 저장합니다. 기존 결과는 같은 콜링 기록을 수정합니다.'
        : '입력 적용 후 상단 저장을 누르면 담당과 결과가 함께 저장됩니다. 기존 결과는 같은 콜링 기록을 수정합니다.' })),
    messages, showPopup ? resultField : null,
    h('div', { class: 'calling-sheet-attempt-fields' }, field('차수', round), field('콜링자', caller),
      field('콜링 날짜', date), field('콜링 시간', time)), prior, showPopup ? null : resultField,
    field('이번 콜링 특이사항', notes),
    h('div', { class: 'row calling-sheet-attempt-actions' }, showPopup ? null : reset,
      pending ? button('미저장 입력 되돌리기',()=>{if(setDraft(row,code,null))dialog.close();}) : null, save, cancel));
    dialog.append(form);
    show();
    (resultPicker || result).focus();
  }

  function historyRows(body, visible, all = visible) {
    clear(body).append(...(visible.length ? visible.map(r => h('article', { class: 'calling-sheet-attempt-entry' },
      h('header', {}, h('span', { class: 'badge', text: r.roundLabel }), h('strong', { text: r.result }),
        all[0].id === r.id ? h('span', { class: 'calling-sheet-attempt-latest', text: '최신' }) : null),
      h('small', { class: 'muted', text: `${stamp(r)} · ${r.caller}` }),
      r.notes ? h('p', { text: r.notes }) : null)) : [h('p', { class: 'muted', text: '저장된 콜링 기록이 없습니다.' })]));
  }

  function historyToggle(row) {
    const body = h('div', { class: 'calling-sheet-attempt-history', role: 'region', 'aria-label': row.targetName + ' 전체 콜링 이력' });
    const disclosure = h('details', { class: 'calling-sheet-history-inline', id: 'calling-history-' + ++nextHistoryId },
      h('summary', { text: `전체 콜링 이력 ${row.attemptCount || 0}건` }), body);
    let loaded = false, loading = false;
    async function load() {
      if (loaded || loading) return;
      loading = true;
      body.setAttribute('aria-busy', 'true');
      clear(body).append(notice('info', '전체 콜링 이력을 불러오는 중입니다.'));
      try {
        const rows = await ctx.api.get(`${BASE}/${row.id}/attempts`);
        if (!disclosure.isConnected) return;
        historyRows(body, rows);
        loaded = true;
      } catch (err) {
        if (disclosure.isConnected) clear(body).append(notice('error', errorMessage(err)), button('다시 불러오기', load, 'btn small'));
      } finally {
        loading = false;
        body.removeAttribute('aria-busy');
      }
    }
    disclosure.addEventListener('toggle', () => { if (disclosure.open) void load(); });
    return disclosure;
  }

  async function history(row, opener, code = '') {
    if (inlineHistory() && opener) {
      let panel = inlinePanels.get(opener);
      const tableRow = opener.closest('.calling-sheet-grid tbody > tr');
      if (!panel) {
        const disclosure = historyToggle(row);
        disclosure.querySelector('summary').hidden = true;
        const host = tableRow ? h('tr', { class: 'calling-sheet-history-row' }, h('td', {
          colspan: [...tableRow.cells].reduce((count, cell) => count + cell.colSpan, 0),
        }, h('section', { class: 'calling-sheet-history-panel' },
          h('header', { class: 'calling-sheet-inline-history-head' }, h('strong', { text: row.targetName + ' · 전체 콜링 이력' }),
            button('접기', () => history(row, opener), 'btn small')), disclosure))) : disclosure;
        opener.setAttribute('aria-controls', disclosure.id);
        disclosure.addEventListener('toggle', () => opener.setAttribute('aria-expanded', String(disclosure.open)));
        panel = { disclosure, host };
        inlinePanels.set(opener, panel);
      }
      const { disclosure, host } = panel;
      if (!host.isConnected) {
        if (tableRow) {
          tableRow.after(host);
          tableRow.closest('table').tHead.addEventListener('click', () => {
            disclosure.open = false; opener.setAttribute('aria-expanded', 'false'); host.remove();
          }, { capture: true, once: true });
        } else opener.after(host);
      }
      disclosure.open = !disclosure.open;
      host.hidden = !disclosure.open;
      opener.setAttribute('aria-expanded', String(disclosure.open));
      return;
    }
    const { dialog, dismiss, show } = openDialog(`${row.targetName} · 콜링 이력`, opener);
    dialog.classList.add('calling-history-dialog');
    if (showPopup) dialog.setAttribute('closedby', 'any');
    const body = h('div', { class: 'calling-sheet-attempt-history' }, notice('info', '콜링 이력을 불러오는 중입니다.'));
    const round = select([['', '전체 차수'], ...rounds], code, { 'aria-label': '이력 차수' });
    dialog.append(h('h3', { text: `${row.targetName} · 콜링 이력` }),
      h('p', { class: 'muted', text: '최근 날짜·시간 순입니다. 같은 차수의 여러 기록도 함께 보관합니다.' }),
      field('차수별 보기', round), body, button('닫기', dismiss));
    show();
    try {
      const rows = await ctx.api.get(`${BASE}/${row.id}/attempts`);
      if (!dialog.isConnected) return;
      const render = () => {
        const visible = rows.filter(r => !round.value || r.roundCode === round.value);
        historyRows(body, visible, rows);
      };
      round.addEventListener('change', render);
      render();
    } catch (err) { clear(body).append(notice('error', errorMessage(err))); }
  }

  function historyButton(row) {
    const count = row.attemptCount || 0;
    const trigger = button('', event => history(row, event.currentTarget), 'notion-result-history');
    trigger.append(icon('clock'), h('span', { text: '이력' }), h('span', { class: 'notion-history-count', text: String(count) }));
    trigger.setAttribute('aria-label', `${row.targetName} 콜링 이력 ${count}건`);
    trigger.title = `전체 콜링 이력 ${count}건`;
    if (inlineHistory()) trigger.setAttribute('aria-expanded', 'false');
    else trigger.setAttribute('aria-haspopup', 'dialog');
    return trigger;
  }

  function resultCell(row) {
    const latest = row.latestAttempt;
    const manual = latest && (row.callResult || '') !== (latest.result || '');
    const detail = manual ? '직접 입력 결과' : latest ? `${latest.roundLabel} · ${stamp(latest)}`
      : row.callResult ? '기존 결과 · 차수 이력 없음' : '';
    const trigger = button(`${inlineHistory() ? '전체 이력' : '이력'} ${row.attemptCount || 0}건`,
      event => history(row, event.currentTarget), 'btn small calling-sheet-history-button');
    if (inlineHistory()) trigger.setAttribute('aria-expanded', 'false');
    return h('div', { class: 'calling-sheet-latest-result', title: [row.callResult || '결과 미입력', detail].filter(Boolean).join(' · ') }, h('strong', { text: row.callResult || '결과 미입력' }),
      detail ? h('small', { class: 'muted', text: detail }) : null,
      trigger);
  }

  function roundCell(row, round, assignment) {
    const saved = row.roundResults?.[round.code];
    const canRecord = opts.canRecordAttempts && !row.deleted;
    const result = button(saved?.result || '결과 입력', event => canRecord
      ? input(row, round.code, event.currentTarget) : history(row, event.currentTarget, round.code),
    'btn small calling-sheet-round-outcome');
    result.setAttribute('aria-label', `${row.targetName} ${round.label} ${canRecord ? '결과 입력' : '결과 이력'}${saved ? ': ' + saved.result : ''}`);
    result.title = saved ? `${saved.result} · ${stamp(saved)} · ${saved.caller}` : '이 차수 결과 입력';
    result.dataset.callingOutcome = round.code;
    result.dataset.callingRow = String(row.id);
    paint(result,row,round.code);
    if (assignment instanceof HTMLElement) assignment.classList.add('calling-sheet-round-owner');
    return h('div', { class: 'calling-sheet-round-result' },
      assignment || h('span', { class: 'muted', text: '미배정' }),
      canRecord || saved ? result : h('span', { class: 'muted', text: '결과 미입력' }));
  }
  function paint(button,row,code) {
    const pending = getDraft(row,code), saved=row.roundResults?.[code];
    button.textContent = pending ? pending.action==='reset'?'초기화 예정':pending.result+' · 미저장' : saved?.result || '결과 입력';
    button.classList.toggle('calling-sheet-outcome-pending',Boolean(pending));
    button.title=pending ? saveImmediately() === true ? '미저장 · 결과 입력 창에서 다시 저장해 주세요.' : '미저장 · 상단 저장을 누르면 반영됩니다.'
      : saved?`${saved.result} · ${stamp(saved)} · ${saved.caller}`:'이 차수 결과 입력';
    const label = rounds.find(([value])=>value===code)?.[1] || code;
    const action = opts.canRecordAttempts && !row.deleted ? '결과 입력' : '결과 이력';
    button.setAttribute('aria-label',`${row.targetName} ${label} ${action}${pending?' · 미저장':saved?': '+saved.result:''}`);
  }
  function refresh(row,code) {
    for(const button of root.querySelectorAll('[data-calling-outcome]'))
      if(button.dataset.callingOutcome===code && button.dataset.callingRow===String(row.id)) paint(button,row,code);
  }
  return { resultCell, roundCell, history, historyButton, historyToggle, refresh, input };
}
