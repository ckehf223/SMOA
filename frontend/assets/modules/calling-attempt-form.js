import { field, h } from '../js/ui.js';
import { callDetails } from './calling-details.js';

let nextTimeId = 0;

// 콜링시트·배분 내역·내 콜링은 같은 입력 필드와 배치를 사용한다. 저장 권한과 동작은 각 화면이 맡는다.
export function attemptFields({ roundLabel, assigned, previous, createResultControl, personal = false }) {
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
    if(previous?.time?.split(':')[0]===selected)return previous.time;
    return selected+':00';
  };
  const caller = h('input', { type: 'text', maxlength: 100, required: true, value: previous?.caller || assigned.callerName });
  const resultPicker = createResultControl(previous?.result || '', '콜링 결과');
  const result = resultPicker.control;
  const details = callDetails(previous?.details, result);
  const notes = h('textarea', { rows: 3, maxlength: 2000, value:previous?.notes || '', class: 'calling-sheet-attempt-notes', placeholder: '이번 콜링에서 확인한 내용을 입력하세요.' });
  if (personal) caller.readOnly = date.readOnly = true;
  const read = () => ({
    date: date.value, time: timeValue(), caller: caller.value.trim(),
    result: result.value.trim(), details: details.read(), notes: notes.value,
  });
  const elements = [
    field('콜링 결과', resultPicker.element),
    h('div', { class: 'calling-sheet-attempt-fields' }, field('차수', round), field('콜링자', caller),
      field('콜링 날짜', date), field('콜링 시간', time)),
    details.element, field('이번 콜링 특이사항', notes),
  ];
  return { elements, read, resultPicker, hour, caller, date, notes };
}

export function attemptForm({ title, messages, fields, prior, actions, onsubmit, readOnly = false, infoFirst = false }) {
  return h('form', { onsubmit },
    h('header', { class: 'calling-sheet-attempt-heading' }, h('h3', { text: title }),
      readOnly ? null : h('p', { class: 'muted', text: '결과 저장을 눌러야 반영됩니다. 닫으면 입력한 내용은 저장되지 않습니다.' })),
    infoFirst ? prior : null, messages, fields.elements, infoFirst ? null : prior,
    h('div', { class: 'row calling-sheet-attempt-actions' }, actions));
}
