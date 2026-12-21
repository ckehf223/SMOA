import { field, h } from '../js/ui.js';

export function callDetails(initial = {}) {
  const build = (label, value, maxlength) => h('input', { type: 'text', maxlength, value: value || '',
    'aria-label': label, autocomplete: 'off' });
  const place = build('선호 장소', initial.preferredPlace, 200);
  const school = build('학교/직장정보', initial.schoolWork, 200);
  const mbti = build('MBTI', initial.mbti, 30);
  return {
    element: h('div', { class: 'calling-detail-fields' },
      field('선호 장소', place), field('학교/직장정보', school), field('MBTI', mbti)),
    controls: [place, school, mbti],
    read: () => ({ preferredPlace: place.value.trim(), schoolWork: school.value.trim(), mbti: mbti.value.trim() }),
  };
}
