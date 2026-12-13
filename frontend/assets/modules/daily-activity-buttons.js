import { h } from '../js/ui.js';

const shortLabels = new Map([
  ['적극적 활동자', '적극'], ['전도비 후원자', '후원'],
  ['소극적 활동자', '소극'], ['비활동자', '비활동'],
]);

/** A direct choice changes only the local form; the owning screen performs the save. */
export function activityButtons({ name, options, value = '', onchange }) {
  let current = String(value ?? '');
  let disabled = false;
  const buttons = [...options, ['', '미기록']].map(([code, label]) => {
    const status = String(code);
    return h('button', {
      type: 'button', class: 'daily-activity-choice', 'data-activity-status': status,
      'aria-label': `${name} · ${status ? status + ' · ' : ''}${label}`,
      title: status ? status + ' · ' + label : label,
      onclick: () => {
        if (disabled || current === status) return;
        setValue(status);
        onchange(status);
      },
    }, h('span', { class: 'daily-activity-choice-code', text: status || '—', 'aria-hidden': 'true' }),
    h('span', { class: 'daily-activity-choice-label', text: shortLabels.get(label) || label, 'aria-hidden': 'true' }));
  });
  const element = h('div', { class: 'daily-activity-choices', role: 'group', 'aria-label': name + ' 활동 상태' }, buttons);
  function setValue(next) {
    current = String(next ?? '');
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.getAttribute('data-activity-status') === current));
  }
  setValue(current);
  return { element, setValue, setDisabled(next) {
    disabled = Boolean(next);
    for (const button of buttons) button.disabled = disabled;
  } };
}
