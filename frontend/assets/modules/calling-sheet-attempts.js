import { clear, confirmAction, errorMessage, field, h, notice, select } from '../js/ui.js';
import { callDetails } from './calling-details.js';
import { icon } from '../js/icons.js';
import { callingSheetApiBase } from './calling-sheet-api.js';

const button = (text, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, text, onclick });
const stamp = r => [r.date, r.time ? `${Number(r.time.slice(0,2))}시` : ''].filter(Boolean).join(' ');
let nextTimeId = 0;
let nextHistoryId = 0;

export function createRoundAttempts({ ctx, opts, root, getAssigned, getDraft, setDraft,
  saveImmediately = () => false, saveRow = async () => false, afterSaved = () => {}, inlineHistory = () => false,
  createResultControl = null, showPopup, beforeResult, isAttemptReplay=()=>false, attemptProblem=()=>null }) {
  const BASE=callingSheetApiBase(ctx.programId)+'/items';
  const rounds = opts.defaultRounds.map(({code, label}) => [code, label]);
  const inlinePanels = new WeakMap();
  const bindings = new WeakMap();
  let opening, activeEditor;
  function bind(row,node,update,code) {
    if(!bindings.has(row))bindings.set(row,new Set());
    const controls=bindings.get(row);
    controls.add({node,update,code});
    update();
    if (!controls.pruneQueued) {
      controls.pruneQueued=true;
      queueMicrotask(()=>{
        controls.pruneQueued=false;
        for(const entry of controls)if(!entry.node.isConnected)controls.delete(entry);
      });
    }
  }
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

  async function input(row, code, opener, manualSave) {
    if (!opts.canRecordAttempts || row.deleted) return history(row, opener, code);
    const immediate = !!manualSave || saveImmediately() === true;
    const auto = !manualSave && immediate && ['callingSheetNotion','callingAssign'].includes(ctx.programId);
    if ((auto || manualSave) && beforeResult) {
      if (opening?.row===row) return;
      const check=opening={row};
      try {
        if (!await beforeResult(row) || opening!==check || row.deleted || !root.isConnected || opener && !opener.isConnected) return;
      } catch (error) { ctx.toast(errorMessage(error),'warn');return; }
      finally {if(opening===check)opening=null;}
    }
    const assigned = getAssigned(row,code);
    if (!assigned?.callerName?.trim() || assigned.remove) {
      ctx.toast(immediate ? '이 차수의 담당자를 먼저 선택해 주세요.'
        : '이 차수의 담당자를 먼저 선택하세요. 저장 전에도 결과를 함께 입력할 수 있습니다.', 'warn');
      return;
    }
    let stored = row.roundResults?.[code];
    const pending = getDraft(row,code);
    let previous = pending ? pending.action === 'reset' ? null : pending : stored;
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
    const timeValue = () => {
      const selected=hour.value.trim().padStart(2,'0');
      if(!hour.value.trim())return '';
      if(stored?.time?.split(':')[0]===selected)return stored.time;
      return selected+':00';
    };
    const caller = h('input', { type: 'text', maxlength: 100, required: true, value: previous?.caller || assigned.callerName });
    const resultPicker = createResultControl?.(previous?.result || '', '콜링 결과');
    const result = resultPicker?.control || h('input', { type: 'text', maxlength: 100, required: true, autocomplete: 'off', value:previous?.result || '', placeholder: '예: 부재, 재통화, 만픽' });
    const details = callDetails(previous?.details);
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
    const saveLabel = auto ? '다시 시도' : immediate ? '결과 저장' : '입력 적용';
    const save = h('button', { type: 'submit', class: 'btn primary', text: saveLabel });
    const cancel = button(auto || manualSave ? '닫기' : '취소', auto ? () => finish() : dismiss);
    const resetLabel = immediate ? '이 차수 초기화 저장' : '이 차수 초기화';
    const reset = stored || auto ? button(resetLabel, () => {
      const count = row.roundAttemptCounts?.[code] || 1;
      const effect = immediate ? `연결된 콜링 관리 기록도 ${count}건 삭제하고 저장합니다.`
        : `상단 저장을 누르면 연결된 콜링 관리 기록도 ${count}건 삭제됩니다.`;
      if (confirmAction(`${roundLabel} 결과 ${count}건을 초기화할까요?\n${effect} 다른 차수의 결과와 담당 배정은 유지됩니다.`)) {
        clearTimeout(timer);
        inFlight=persist(true);
      }
    },'btn danger') : null;
    const read = () => ({date:date.value,time:timeValue(),caller:caller.value.trim(),result:result.value.trim(),details:details.read(),notes:notes.value});
    const attempt = fields => ({action:stored?'edit':'create',roundCode:code,...fields,
      ...(stored ? {callingId:stored.id,callingVersion:stored.rowVersion} : {requestId})});
    async function persist(resetAll = false) {
      if (save.disabled) return;
      const value = resetAll ? {action:'reset',roundCode:code,revision:row.roundRevisions?.[code]} : attempt(read());
      if (!manualSave && !setDraft(row,code,value)) return;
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
          saved = await (manualSave ? manualSave(value) : saveRow(row)) === true;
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
          if (auto) {
            lock('reset');
            messages.textContent='초기화 여부를 확인하지 못했습니다. 닫은 뒤 시트에서 저장 상태를 확인해 주세요.';
          }
          messages.focus({ preventScroll: true });
          return;
        }
        dialog.close('saved');
        if (manualSave) return;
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
      if (auto) return autosave(true);
      await persist();
    } }, h('header', { class: 'calling-sheet-attempt-heading' }, h('h3', { text: title }),
      h('p', { class: 'muted', text: manualSave ? '결과 저장을 눌러야 반영됩니다. 닫으면 입력한 내용은 저장되지 않습니다.' : auto ? '결과를 선택하면 콜링 관리에 바로 저장됩니다. 이후 수정도 같은 기록에 반영됩니다.' : showPopup
        ? stored ? '담당 변경을 반영하고 기존 콜링 기록을 수정합니다.' : '담당 변경을 반영하고 콜링 관리에 새 기록을 추가합니다.'
        : immediate
        ? '결과 저장을 누르면 이 대상자의 변경한 담당과 결과를 함께 저장합니다. 기존 결과는 같은 콜링 기록을 수정합니다.'
        : '입력 적용 후 상단 저장을 누르면 담당과 결과가 함께 저장됩니다. 기존 결과는 같은 콜링 기록을 수정합니다.' })),
    messages, showPopup ? resultField : null,
    h('div', { class: 'calling-sheet-attempt-fields' }, field('차수', round), field('콜링자', caller),
      field('콜링 날짜', date), field('콜링 시간', time)), showPopup ? null : resultField,
    details.element, field('이번 콜링 특이사항', notes), prior,
    h('div', { class: 'row calling-sheet-attempt-actions' }, showPopup ? null : reset,
      pending && !auto ? button('미저장 입력 되돌리기',()=>{if(setDraft(row,code,null))dialog.close();}) : null, save, cancel));
    let timer, inFlight, composing=false, queued=false, closing=false, locked='';
    const frozen=new Map();
    let baseline=JSON.stringify(read()), failed=Boolean(pending && pending.action!=='reset');
    const dirty=()=>JSON.stringify(read())!==baseline;
    const hasPending=()=>dialog.open && (save.disabled || dirty());
    async function flushPending() {
      while (dialog.open && save.disabled && inFlight)await inFlight;
      if(!hasPending())return true;
      if(composing || locked || save.disabled)return false;
      await autosave();
      return !hasPending() && !failed;
    }
    function finish() {
      if (!dirty() && !save.disabled) return dismiss();
      if (locked) {
        if (confirmAction('저장 요청 이후에 바꾼 내용이 남아 있습니다. 저장되지 않은 내용을 닫을까요?')) dismiss();
        return;
      }
      if (!result.value.trim() || !caller.value.trim() || !date.value || !form.reportValidity()) {
        if (confirmAction('입력이 완료되지 않아 저장할 수 없습니다. 저장하지 않고 닫을까요?')) dismiss();
        return;
      }
      if (failed && !getDraft(row,code)) {
        if (confirmAction('입력 내용을 저장하지 못했습니다. 저장하지 않고 닫을까요?')) dismiss();
        return;
      }
      closing=true;
      void autosave();
    }
    function lock(reason) {
      locked=reason;
      clearTimeout(timer);
      for (const node of form.querySelectorAll('input,select,textarea,button')) {
        if (node===cancel || node===save)continue;
        const state=node===hour || node===notes || node===caller || details.controls.includes(node)?'readOnly':'disabled';
        if(!frozen.has(node))frozen.set(node,{state,original:node[state]});
        node[state]=true;
      }
      save.hidden=reason!=='uncertain';
    }
    function showFailure(reason) {
      failed=true;closing=false;save.hidden=false;
      const problem=attemptProblem(row);
      if (problem && problem!=='invalid')lock(problem);
      if (problem==='invalid') {
        reason='입력 값을 확인하고 수정하면 다시 저장됩니다.';
        save.hidden=true;
      }
      if (problem==='conflict')reason='다른 사용자가 먼저 수정해 저장을 중지했습니다.';
      if (problem==='uncertain')reason='저장 응답을 확인하지 못했습니다. 같은 요청으로 다시 시도할 수 있습니다.';
      clear(messages).append(notice('error',reason+' 입력 내용은 유지됩니다. 닫은 뒤 시트에서 저장 상태를 확인할 수 있습니다.'));
    }
    function autosave(retry=false) {
      clearTimeout(timer);
      const uncertain=retry && locked==='uncertain';
      if (!dialog.open || locked && !uncertain || composing) return;
      if (save.disabled) {queued=true;return;}
      inFlight=send(retry,uncertain);
      return inFlight;
    }
    async function send(retry,uncertain) {
      const fields=read(), fingerprint=uncertain?baseline:JSON.stringify(fields);
      if (fingerprint===baseline && !(failed && retry)) {
        if (closing) dismiss();
        return;
      }
      if (!uncertain && (!fields.result || !fields.caller || !fields.date || !form.reportValidity())) {
        closing=false;
        messages.textContent='콜링자와 날짜, 시간 형식을 확인하고 결과를 선택해 주세요.';
        return;
      }
      // Never replace a pending create on retry. Its request ID and original payload
      // must survive a lost response, even if the user subsequently edits the form.
      const staged=getDraft(row,code);
      if (uncertain && !staged) {lock('stale');return;}
      if (!(retry && failed && fingerprint===baseline && staged) && !setDraft(row,code,attempt(fields))) {
        showFailure('저장할 수 없습니다.');return;
      }
      save.disabled=reset.disabled=true;save.hidden=true;
      form.setAttribute('aria-busy','true');
      messages.textContent='저장 중…';
      let saved=false,reason='저장하지 못했습니다.';
      try { saved=await saveRow(row)===true; }
      catch (err) { reason=errorMessage(err); }
      finally {
        form.removeAttribute('aria-busy');
        save.disabled=reset.disabled=false;
      }
      baseline=fingerprint;
      if (!saved) {queued=false;showFailure(reason);return;}
      failed=false;
      const latest=row.roundResults?.[code];
      // Backdating a record can make a different call the latest one for the round.
      // No subsequent edit in this dialog may silently target that other call.
      if (isAttemptReplay(row) || !latest?.id || latest.rowVersion==null || stored && stored.id!==latest.id) {
        lock('stale');
        messages.textContent='저장 요청을 확인했습니다. 이력을 확인한 뒤 다시 열어 주세요.'
          +(dirty()?' 요청 후 변경한 내용은 아직 저장되지 않았습니다.':'');
      } else {
        if(uncertain) {
          for(const [node,{state,original}] of frozen)node[state]=original;
          frozen.clear();locked='';
          queued=dirty();
        }
        previous=stored=latest;
        inlinePanels.delete(priorHistory);
        updatePrior();if(showPopup)prior.append(reset);
        reset.hidden=false;
        messages.textContent=dirty()?'자동 저장 대기 중…':'저장됨';
      }
      if (closing && !dirty()) dismiss();
      else if (queued || closing) {queued=false;void autosave();}
      try {await afterSaved(row);}
      catch (err) {ctx.toast('저장했습니다. 화면을 다시 확인해 주세요. '+errorMessage(err),'warn');}
    }
    if (auto) {
      reset.hidden=!stored;save.hidden=!failed;
      if (failed) showFailure('저장되지 않은 결과가 있습니다.');
      result.addEventListener('change',()=>autosave());
      date.addEventListener('change',()=>autosave());
      for (const control of details.schedule) control.addEventListener('change', () => {
        if (result.value.trim()) return autosave();
      });
      const delay=event=>{
        clearTimeout(timer);
        if (!composing && !event.isComposing && !locked && result.value.trim()) {
          if(!save.disabled&&!failed)messages.textContent=dirty()?'자동 저장 대기 중…':'저장됨';
          timer=setTimeout(()=>void autosave(),1000);
        }
      };
      for (const control of [caller,hour,notes,...details.controls]) {
        control.addEventListener('compositionstart',()=>{composing=true;clearTimeout(timer);});
        control.addEventListener('compositionend',event=>{composing=false;delay(event);});
        control.addEventListener('input',delay);
        control.addEventListener('blur',()=>{if(result.value.trim())return autosave();});
      }
      activeEditor={hasPending,flushPending};
      const warn=event=>{if(hasPending()){event.preventDefault();event.returnValue=true;}};
      const cleanup=()=>{
        clearTimeout(timer);
        if(activeEditor?.hasPending===hasPending)activeEditor=null;
        globalThis.removeEventListener?.('beforeunload',warn);
        ctx.signal?.removeEventListener('abort',cleanup);
      };
      globalThis.addEventListener?.('beforeunload',warn);
      ctx.signal?.addEventListener('abort',cleanup,{once:true});
      dialog.addEventListener('cancel',event=>{event.preventDefault();finish();});
      dialog.addEventListener('close',cleanup,{once:true});
    }
    dialog.append(form);
    show();
    (resultPicker || result).focus();
    return dialog;
  }

  function historyRows(body, visible, all = visible) {
    clear(body).append(...(visible.length ? visible.map(r => h('article', { class: 'calling-sheet-attempt-entry' },
      h('header', {}, h('span', { class: 'badge', text: r.roundLabel }), h('strong', { text: r.result }),
        all[0].id === r.id ? h('span', { class: 'calling-sheet-attempt-latest', text: '최신' }) : null),
      h('small', { class: 'muted', text: `${stamp(r)} · ${r.caller}` }),
      r.details?.meetingDate || r.details?.meetingTime
        ? h('small', { text: ['만남', r.details.meetingDate, r.details.meetingTime].filter(Boolean).join(' ') }) : null,
      r.details ? h('small', { text: [r.details.preferredPlace, r.details.schoolWork, r.details.mbti].filter(Boolean).join(' · ') }) : null,
      r.notes ? h('p', { text: r.notes }) : null)) : [h('p', { class: 'muted', text: '저장된 콜링 기록이 없습니다.' })]));
  }

  function historyToggle(row) {
    const body = h('div', { class: 'calling-sheet-attempt-history', role: 'region', 'aria-label': row.targetName + ' 전체 콜링 이력' });
    const summary=h('summary');
    const disclosure = h('details', { class: 'calling-sheet-history-inline', id: 'calling-history-' + ++nextHistoryId },
      summary, body);
    let loaded = false, loading = false, revision;
    async function load() {
      if (loaded || loading) return;
      const requested=revision;
      loading = true;
      body.setAttribute('aria-busy', 'true');
      clear(body).append(notice('info', '전체 콜링 이력을 불러오는 중입니다.'));
      try {
        const rows = await ctx.api.get(`${BASE}/${row.id}/attempts`);
        if (!disclosure.isConnected || requested!==revision) return;
        historyRows(body, rows);
        loaded = true;
      } catch (err) {
        if (disclosure.isConnected) clear(body).append(notice('error', errorMessage(err)), button('다시 불러오기', load, 'btn small'));
      } finally {
        loading = false;
        body.removeAttribute('aria-busy');
        if (requested!==revision && disclosure.isConnected && disclosure.open)void load();
      }
    }
    bind(row,disclosure,()=>{
      summary.textContent=`전체 콜링 이력 ${row.attemptCount || 0}건`;
      const current=JSON.stringify([row.attemptCount,row.roundRevisions]);
      if(current===revision)return;
      revision=current;loaded=false;
      if(disclosure.open)void load();
    });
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
    const trigger = button('', event => history(row, event.currentTarget), 'notion-result-history');
    const label=h('span', { class: 'notion-history-count' });
    trigger.append(icon('clock'), h('span', { text: '이력' }), label);
    bind(row,trigger,()=>{
      const count=row.attemptCount || 0;
      label.textContent=String(count);
      trigger.setAttribute('aria-label', `${row.targetName} 콜링 이력 ${count}건`);
      trigger.title = `전체 콜링 이력 ${count}건`;
    });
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

  /** 노션에서 옮긴 차수 결과: 콜링 기록이 없어 표시만 하고, 누르면 새 결과로 입력한다. */
  const migratedText = (row, code) => !row.roundResults?.[code] && row.roundMigrated?.[code] ? row.roundMigrated[code] + ' (노션)' : '';
  function roundCell(row, round, assignment) {
    const saved = row.roundResults?.[round.code];
    const canRecord = opts.canRecordAttempts && !row.deleted;
    const result = button(saved?.result || migratedText(row, round.code) || '결과 입력', event => canRecord
      ? input(row, round.code, event.currentTarget) : history(row, event.currentTarget, round.code),
    'btn small calling-sheet-round-outcome');
    result.setAttribute('aria-label', `${row.targetName} ${round.label} ${canRecord ? '결과 입력' : '결과 이력'}${saved ? ': ' + saved.result : ''}`);
    result.title = saved ? `${saved.result} · ${stamp(saved)} · ${saved.caller}` : '이 차수 결과 입력';
    result.dataset.callingOutcome = round.code;
    result.dataset.callingRow = String(row.id);
    bind(row,result,()=>paint(result,row,round.code),round.code);
    if (assignment instanceof HTMLElement) assignment.classList.add('calling-sheet-round-owner');
    return h('div', { class: 'calling-sheet-round-result' },
      assignment || h('span', { class: 'muted', text: '미배정' }),
      canRecord || saved ? result : h('span', { class: 'muted', text: migratedText(row, round.code) || '결과 미입력' }));
  }
  function paint(button,row,code) {
    const pending = getDraft(row,code), saved=row.roundResults?.[code];
    const text = pending ? pending.action==='reset'?'초기화 예정':pending.result+' · 미저장' : saved?.result || migratedText(row,code) || '결과 입력';
    if(button.textContent!==text)button.textContent=text;
    button.classList.toggle('calling-sheet-outcome-pending',Boolean(pending));
    button.title=pending ? saveImmediately() === true ? '미저장 · 결과 입력 창에서 다시 저장해 주세요.' : '미저장 · 상단 저장을 누르면 반영됩니다.'
      : saved?`${saved.result} · ${stamp(saved)} · ${saved.caller}`:migratedText(row,code)?'노션에서 옮긴 결과(통화 기록 없음) · 눌러서 새 결과 입력':'이 차수 결과 입력';
    const label = rounds.find(([value])=>value===code)?.[1] || code;
    const action = opts.canRecordAttempts && !row.deleted ? '결과 입력' : '결과 이력';
    button.setAttribute('aria-label',`${row.targetName} ${label} ${action}${pending?' · 미저장':saved?': '+saved.result:''}`);
  }
  function refresh(row,code) {
    const controls=bindings.get(row);
    if(controls)for(const entry of controls) {
      if(!entry.node.isConnected)controls.delete(entry);
      else if(!code || code===entry.code)entry.update();
    }
  }
  return { resultCell, roundCell, history, historyButton, historyToggle, refresh, input,
    hasPending:()=>activeEditor?.hasPending()??false,
    flushPending:async()=>activeEditor?.flushPending()??true };
}
