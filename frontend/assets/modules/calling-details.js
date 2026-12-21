import { field, h } from '../js/ui.js';

export function callDetails(initial = {}) {
  const build = (label, value, maxlength) => h('input', { type: 'text', maxlength, value: value || '',
    'aria-label': label, autocomplete: 'off' });
  const date = h('input', { type: 'date', 'aria-label': '만남 일자', value: initial.meetingDate || '', min: '1900-01-01', max: '2100-12-31' });
  const time = h('input', { type: 'time', 'aria-label': '만남 시간', value: initial.meetingTime || '', step: 60 });
  const place = build('선호 장소', initial.preferredPlace, 200);
  const school = build('학교/직장정보', initial.schoolWork, 200);
  const mbti = build('MBTI', initial.mbti, 30);
  return {
    element: h('div', { class: 'calling-detail-fields' },
      field('만남 일자', date), field('만남 시간', time),
      field('선호 장소', place), field('MBTI', mbti), field('학교/직장정보', school)),
    controls: [date, time, place, mbti, school],
    schedule: [date, time],
    read: () => ({ meetingDate: date.value, meetingTime: time.value, preferredPlace: place.value.trim(), schoolWork: school.value.trim(), mbti: mbti.value.trim() }),
  };
}
