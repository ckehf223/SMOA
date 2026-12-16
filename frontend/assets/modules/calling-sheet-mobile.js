import { clear, field, h } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { callingRowState, preferredCallingRound, notionCallingStatus } from './calling-sheet-state.js';

const button = (text, onclick, className = 'btn') => h('button', { type: 'button', class: className, text, onclick });

/** A short work list and one person workspace share the worksheet's draft map. */
export function createCallingMobile({ root, opts, rounds, districtName, getDraft, draftCount, isSaving, showPopup, narrowScreen,
  getQuery, isFresh, refresh, renderField, renderAssignment, renderManualResult, attempts, saveRow, removeRow,
  notion=false,saveStatus,getDisplayRow=row=>row }) {
  let rows = [], dialog, currentId, selectedRound, body, footer, heading, position, previous, next, close;
  const state = row => {
    const value=callingRowState(row,getDraft(row),rounds);
    return notion?{...value,status:notionCallingStatus(row,getDraft(row))}:value;
  };
  const current = () => rows.find(row => row.id === currentId);

  function paintRow(node, row) {
    const shown=getDisplayRow(row);
    const value = state(row), latest = value.latest;
    const selected = preferredCallingRound(row, getDraft(row), rounds, getQuery());
    const owner = value.assignments.find(round => round.code === selected);
    const ownerName=notion?shown.assignedUserName:owner?.callerName;
    node.classList.toggle('is-dirty', value.dirty);
    clear(node).append(h('div', { class: 'calling-work-row-head' },
      h('strong', { text: shown.targetName }),
      h('span', { class: 'calling-work-status', text: value.dirty && !notion ? '미저장' : value.status === 'NEW' ? '신규' : value.status || '신규' })),
    h('div', { class: 'calling-work-row-meta', text: [districtName(shown), shown.introducerName || '인도자 미지정',
      ownerName ? '담당 ' + ownerName : '담당 미지정'].join(' · ') }),
    h('div', { class: 'calling-work-row-bottom' },
      h('span', { class: value.result ? 'calling-work-result' : 'muted', text: value.result || '아직 콜링 결과가 없습니다.' }),
      h('small', { class: 'muted', text: latest?.date ? latest.date.slice(5).replace('-', '.') : row.foundDate ? '찾기 ' + row.foundDate.slice(5).replace('-', '.') : '' }),
      h('span', { class: 'calling-work-open', text: opts.canWrite && !row.deleted ? '기록' : '보기' }), icon('chevron')));
  }

  function list(nextRows, emptyText) {
    rows = nextRows;
    return h('div', { class: 'calling-work-list', role: 'list', 'aria-label': '콜링 대상자 목록' },
      rows.length ? rows.map(row => {
        const open = button('', event => show(row, event.currentTarget), 'calling-work-row');
        open.dataset.mobileTargetId = String(row.id);
        open.setAttribute('aria-label', row.targetName + ' 콜링 열기');
        paintRow(open, row);
        return h('article', { class: 'calling-work-item', role: 'listitem' }, open);
      }) : h('p', { class: 'calling-work-empty muted', text: emptyText }));
  }

  function refreshRow(row) {
    for (const node of root.querySelectorAll('[data-mobile-target-id]'))
      if (node.dataset.mobileTargetId === String(row.id)) paintRow(node, row);
    update();
  }

  function update() {
    if (!dialog?.open) return;
    const row = current();
    if (!row) return;
    const busy = isSaving(), dirty = state(row).dirty;
    body.inert = busy;
    close.disabled = previous.disabled = next.disabled = busy;
    if (!busy) {
      previous.disabled = rows.indexOf(row) === 0;
      next.disabled = rows.indexOf(row) === rows.length - 1;
    }
    if(saveStatus) {
      const shown=getDisplayRow(row);
      heading.textContent=shown.targetName;
      position.textContent=[districtName(shown),(rows.indexOf(row)+1)+' / '+rows.length+'명'].join(' · ');
      return;
    }
    const save = footer.querySelector('[data-work-save]');
    if (save) {
      save.disabled = busy || !dirty;
      save.textContent = busy ? '저장 중…' : dirty ? '변경 저장' : '저장됨';
    }
    footer.querySelector('[role="status"]').textContent = busy ? '저장하고 있습니다.' : dirty
      ? '이 대상자의 변경 내용이 미저장 상태입니다.' : draftCount() ? '다른 대상자 ' + draftCount() + '건이 미저장 상태입니다.' : '모든 변경이 저장되었습니다.';
  }

  function afterSaved(row) {
    if(saveStatus){refreshRow(row);return;}
    if (!dialog?.open || currentId !== row.id) return;
    const fresh = current();
    if (!fresh) { dialog.close(); return; }
    render(fresh);
  }

  function show(row, opener) {
    if (!isFresh()) {
      void refresh().then(ok => { const fresh = rows.find(item => item.id === row.id); if (ok && fresh) show(fresh, opener); });
      return;
    }
    if (dialog?.open) { currentId = row.id; render(row); return; }
    currentId = row.id;
    selectedRound = preferredCallingRound(row, getDraft(row), rounds, getQuery());
    dialog = h('dialog', { class: 'calling-work-dialog', 'aria-label': '콜링 대상자 기록' });
    heading = h('h2', { tabindex: -1 });
    position = h('span', { class: 'muted' });
    close = button('', () => dialog.close(), 'btn calling-work-back');
    close.append(icon('back')); close.setAttribute('aria-label', '목록으로 돌아가기');
    previous = button('', () => move(-1), 'btn'); previous.append(icon('back')); previous.setAttribute('aria-label', '이전 대상자');
    next = button('', () => move(1), 'btn'); next.append(icon('chevron')); next.setAttribute('aria-label', '다음 대상자');
    body = h('div', { class: 'calling-work-body' });
    footer = h('footer', { class: 'calling-work-footer' });
    dialog.append(h('header', { class: 'calling-work-head' }, close,
      h('div', {}, heading, position), h('div', { class: 'calling-work-paging' }, previous, next)), body, footer);
    dialog.addEventListener('cancel', event => { if (isSaving()) event.preventDefault(); });
    dialog.addEventListener('close', () => { dialog.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); });
    root.append(dialog);
    render(row);
    if (showPopup && !narrowScreen.matches && opener) showPopup(dialog, opener, { preferSide:true });
    else dialog.showModal();
    heading.focus({ preventScroll: true });
    update();
  }

  function move(direction) {
    if (isSaving()) return;
    const row = rows[rows.findIndex(row => row.id === currentId) + direction];
    if (!row) return;
    currentId = row.id;
    selectedRound = preferredCallingRound(row, getDraft(row), rounds, getQuery());
    render(row); body.scrollTop = 0; heading.focus({ preventScroll: true });
  }

  function render(row) {
    const shown=getDisplayRow(row);
    const value = state(row), writable = opts.canWrite && !row.deleted;
    heading.textContent = shown.targetName;
    position.textContent = [districtName(shown), (rows.indexOf(row) + 1) + ' / ' + rows.length + '명'].join(' · ');
    const contact = h('section', { class: 'calling-work-contact' },
      notion?h('div',{class:'notion-mobile-contact-fields'},
        field('대상자',renderField('targetName',row)),field('연락처',renderField('phone',row)),
        field('인도자',renderField('introducerName',row)),field('구역',renderField('district',row)),
        field('찾기일',renderField('foundDate',row))) :
      h('div', {}, h('strong', { text: row.phone || (row.phoneLast4 ? '연락처 끝 ' + row.phoneLast4 : '연락처 없음') }),
        h('small', { class: 'muted calling-work-contact-meta' },
          row.introducerName ? h('span', { text: '인도자 ' + row.introducerName }) : null,
          row.foundDate ? h('span', { class:'calling-work-contact-date', text: '찾기 ' + row.foundDate }) : null)));
    const record = h('section', { class: 'calling-work-record' });
    if(notion)record.append(field('콜링 상태',renderField('callStatus',row)),field('콜링 담당',renderField('assignedUserName',row)));
    if (attempts) {
      const round = h('select', { 'aria-label': '기록할 콜링 차수' }, rounds.map(option =>
        h('option', { value: option.code, text: option.label })));
      round.value = selectedRound || rounds[0]?.code || '';
      const selected = h('div', { class: 'calling-work-selected-round' });
      // Keep the popover's anchor across pending, saved and conflict updates.
      const recordButton = button('결과 입력', event => attempts.input(row, round.value, event.currentTarget),
        'btn primary calling-work-record-action');
      function renderRound() {
        selectedRound = round.value;
        const option = rounds.find(option => option.code === round.value);
        clear(selected);
        if (!option) return;
        const rowState = state(row), assigned = rowState.assignments.find(entry => entry.code === option.code);
        const result = getDraft(row)?.attempts.get(option.code);
        const stored = result ? result.action === 'reset' ? null : result : row.roundResults?.[option.code];
        recordButton.textContent=stored?'결과 수정':'결과 입력';
        recordButton.disabled = !opts.canRecordAttempts || row.deleted || !assigned?.callerName;
        const parts = [field('담당자', renderAssignment(row, option)),
          h('div', { class: 'calling-work-last' }, h('small', { class: 'muted', text: '선택한 차수의 결과' }),
            h('strong', { text: stored?.result || '아직 입력하지 않았습니다.' }),
            stored?.notes ? h('p', { text: stored.notes }) : null,
            stored?.date ? h('small', { class: 'muted', text: [stored.date, stored.caller].filter(Boolean).join(' · ') }) : null),
          writable && opts.canRecordAttempts ? recordButton : null,
          writable && !assigned?.callerName ? h('p', { class: 'muted calling-work-help', text: '담당자를 선택하면 바로 결과를 입력할 수 있습니다.' }) : null];
        selected.append(...parts.filter(Boolean));
      }
      round.addEventListener('change', renderRound);
      record.append(field('콜링 차수', round), selected);
      renderRound();
    } else {
      if(!notion)record.append(field('콜링 상태',renderField('callStatus',row)));
      record.append(field('콜링 결과',renderField('callResult',row)));
    }
    if (attempts && renderManualResult) record.append(field('콜링 결과 직접 입력',renderManualResult(row),
      '구역자체콜링 등 일반 결과를 입력합니다.'));
    if (attempts) record.append(attempts.historyToggle(row));
    const extras = h('details', { class: 'calling-work-extra' }, h('summary', { text: '만픽 정보 · 콜링 특이사항' }),
      h('div', { class: 'calling-work-extra-fields' }, ['manpikConfirmedAt', 'manpikInfo', 'notes'].map(key =>
        field({ manpikConfirmedAt: '만픽 날짜', manpikInfo: '만픽 정보', notes: '콜링 특이사항' }[key], renderField(key, row)))));
    const details = h('details', { class: 'calling-work-extra' }, h('summary', { text: '대상자 정보' }),
      notion?h('div',{class:'notion-mobile-details'},[
        ['sexCode','성별'],['ageText','나이'],['residence','거주지'],['preferredPlace','선호 장소'],['consultTopic','컨설팅 주제'],
      ].map(([key,label])=>field(label,renderField(key,row)))) :
      h('dl', {}, [['성별 · 나이', [row.sexCode, row.ageText].filter(Boolean).join(' · ')], ['거주지', row.residence],
        ['선호 장소', row.preferredPlace], ['컨설팅 주제', row.consultTopic], ['신청 비고', row.applicationRemarks]].map(([label, text]) =>
        h('div', {}, h('dt', { text: label }), h('dd', { text: text || '—' })))),
      removeRow ? button(row.deleted ? '휴지통에서 복구' : '휴지통으로 이동', async event => {
        await removeRow(row, event.currentTarget);
        if (!current()) dialog.close(); else render(current());
      }, 'btn danger') : null);
    clear(body).append(contact, record, extras, details);
    if(saveStatus) {
      clear(footer).append(saveStatus.create());
      update();return;
    }
    clear(footer).append(h('small', { role: 'status' }));
    if (writable) footer.append(button('변경 저장', async event => {
      event.currentTarget.disabled = true;
      if (await saveRow(row)) afterSaved(row);
      update();
    }, 'btn primary'));
    footer.querySelector('button')?.setAttribute('data-work-save', '');
    update();
  }

  function assignmentChanged(row) {
    refreshRow(row);
    if (dialog?.open && currentId === row.id && !isSaving()) {
      const active = dialog.querySelector('[aria-label="기록할 콜링 차수"]');
      if (active) active.dispatchEvent(new Event('change'));
    }
  }

  return { list, setRows: values => { rows = values; }, show, refreshRow, assignmentChanged, update, afterSaved,
    requireRefresh: () => { if (dialog?.open) dialog.close(); } };
}
