import { h } from '../js/ui.js';
import { showCallingPopover } from './calling-popover.js';

// 행의 순서는 조회 조건으로 정한다. 이 버튼에는 이동 동작을 연결하지 않는다.
export function rowMenuButton(root, row, { edit, duplicate, trash }) {
  const trigger = h('button', {
    type:'button', class:'notion-row-menu-trigger', 'aria-label':row.targetName + ' 행 관리',
    title:'행 관리', 'aria-haspopup':'dialog', 'aria-expanded':'false', onclick:open,
  }, h('span', { class:'notion-six-dots', 'aria-hidden':'true' }));
  function open() {
    if (trigger.getAttribute('aria-expanded') === 'true') return;
    const dialog = h('dialog', {class:'notion-popup notion-row-menu', 'aria-label':row.targetName + ' 행 관리'});
    let picked = false;
    function item(label, action, danger=false) {
      if (!action) return;
      dialog.append(h('button', {type:'button', class:'notion-action' + (danger ? ' danger' : ''),text:label,
        onclick:()=>{
          picked = true;
          dialog.close();
          action(trigger);
        }}));
    }
    if (row.deleted) item('복구', trash);
    else {
      item('속성 편집', edit);
      item('복제', duplicate);
      item('휴지통 이동', trash, true);
    }
    dialog.addEventListener('click',event=>{
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener('close',()=>{
      dialog.remove();
      trigger.setAttribute('aria-expanded','false');
      if (!picked && trigger.isConnected) trigger.focus({preventScroll:true});
    },{once:true});
    trigger.setAttribute('aria-expanded','true');
    root.append(dialog);
    showCallingPopover(dialog,trigger,{preferSide:true,draggable:false});
  }
  return trigger;
}

// 새 등록 폼에 표시 가능한 값만 복사한다. 레코드 ID, 연결, 배정, 통화 이력은 전송하지 않는다.
export function duplicateValues(row, opts, results) {
  const copy = {};
  for (const key of ['targetName','regionCode','districtCode','introducerName','foundDate','ageText',
    'residence','notes','manpikConfirmedAt','manpikInfo']) copy[key] = row[key] ?? '';
  if (opts.contactKeyAvailable && row.phone && !/[*•]/.test(row.phone)) copy.phone = row.phone;
  for (const key of ['sexCode','preferredPlace','consultTopic']) {
    if (opts.propertyOptions?.[key]?.some(option=>option.value===row[key])) copy[key] = row[key];
  }
  if (results.includes(row.callResult)) copy.callResult = row.callResult;
  return copy;
}
