import { field, h } from '../js/ui.js';

// The same 24-hour value is used for result entry, the sheet and Telegram.
export function normalizeMeetingTime(raw) {
  const match = /^(\d{1,2})(?::?([0-5]\d))?$/.exec(raw.trim());
  if (!match || Number(match[1]) > 23) return '';
  return match[1].padStart(2, '0') + ':' + (match[2] || '00');
}

export function meetingClock(value = '', required = false) {
  const input = h('input', { type:'text', inputmode:'numeric', maxlength:5, autocomplete:'off', required:required || null,
    'aria-label':'만남 시간', value, placeholder:'19:30', title:'24시간제 숫자 입력 (예: 19 또는 1930)' });
  const validate = () => {
    const normalized = normalizeMeetingTime(input.value);
    input.setCustomValidity?.(input.value && !normalized ? '24시간제로 입력하세요. 예: 19, 1930, 19:30' : '');
    return normalized;
  };
  input.addEventListener('input', validate);
  input.addEventListener('change', () => {
    const normalized = validate();
    if (normalized) input.value = normalized;
  });
  const open = h('button', { type:'button', class:'meeting-clock-open', 'aria-label':'만남 시간 선택', title:'시간 선택', onclick:choose },
    h('span', { 'aria-hidden':'true' }));
  function choose() {
    if (input.disabled || input.readOnly) return;
    const dialog = h('dialog', { class:'panel meeting-clock-dialog', 'aria-label':'만남 시간 선택' });
    const btn = (text, onclick, cls='btn') => h('button', { type:'button', class:cls, text, onclick });
    let [hour, minute='00'] = normalizeMeetingTime(input.value).split(':');
    const display = h('strong', { 'aria-live':'polite' });
    const apply = btn('적용', () => set(hour + ':' + minute), 'btn primary');
    const hours = h('div', { class:'meeting-clock-hours' });
    const minutes = h('div', { class:'meeting-clock-minutes' });
    const options = Array.from(new Set(['00','10','15','20','30','40','45','50', minute])).sort();
    for (let n=0; n<24; n++) {
      const v = String(n).padStart(2,'0');
      hours.append(btn(v, () => { hour=v; render(); }));
    }
    for (const v of options) minutes.append(btn(v, () => { minute=v; render(); }));
    function render() {
      display.textContent = (hour || '--') + ':' + minute;
      apply.disabled = !hour;
      for (const [group, choice] of [[hours,hour],[minutes,minute]])
        for (const button of group.children) {
          const selected = button.textContent === choice;
          button.setAttribute('aria-pressed', String(selected));
          button.classList.toggle('primary', selected);
        }
    }
    function set(next) {
      input.value = next;
      dialog.close();
      input.dispatchEvent(new Event('input', {bubbles:true}));
      input.dispatchEvent(new Event('change', {bubbles:true}));
    }
    dialog.append(h('header', {}, h('b', {text:'만남 시간'}), display, btn('닫기', () => dialog.close())),
      h('p',{text:'시 · 24시간제'}),hours,h('p',{text:'분'}),minutes,
      h('footer',{}, btn('지우기', () => set('')),apply));
    dialog.addEventListener('close', () => { dialog.remove(); open.focus({preventScroll:true}); }, {once:true});
    document.body.append(dialog);
    render();
    dialog.showModal();
  }
  const element = h('div', { class:'field meeting-clock' }, h('span', {class:'field-label',text:'만남 시간'}),
    h('div', {class:'meeting-clock-control'}, input, open));
  return { input, element, read: () => normalizeMeetingTime(input.value) };
}

export function callDetails(initial = {}, result) {
  const build = (label, value, maxlength) => h('input', { type: 'text', maxlength, value: value || '',
    'aria-label': label, autocomplete: 'off' });
  const date = h('input', { type: 'date', 'aria-label': '만남 일자', value: initial.meetingDate || '', min: '1900-01-01', max: '2100-12-31' });
  const clock = meetingClock(initial.meetingTime || '');
  const time = clock.input;
  const place = build('선호 장소', initial.preferredPlace, 200);
  const school = build('학교/직장정보', initial.schoolWork, 200);
  const mbti = build('MBTI', initial.mbti, 30);
  const element = h('div', { class: 'calling-detail-fields' },
    field('만남 일자', date), clock.element,
    field('선호 장소', place), field('MBTI', mbti), field('학교/직장정보', school));
  const controls = [date, time, place, mbti, school];
  function sync() {
    element.hidden = result.value !== '만픽';
    for (const input of controls) {
      input.disabled = element.hidden;
      if (element.hidden) {
        input.value = '';
        input.setCustomValidity?.('');
      }
    }
    if (element.hidden) date.dispatchEvent?.(new Event('input', { bubbles: true }));
  }
  result.addEventListener('change', sync);
  sync();
  return {
    element,
    read: () => ({ meetingDate: date.value, meetingTime: clock.read(), preferredPlace: place.value.trim(), schoolWork: school.value.trim(), mbti: mbti.value.trim() }),
  };
}
