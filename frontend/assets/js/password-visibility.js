import { icon } from './icons.js';

export function mountPasswordVisibility(form) {
  const buttons = [...form.querySelectorAll('.password-visibility')];
  function setVisibility(button, visible) {
    const input = document.getElementById(button.getAttribute('aria-controls'));
    input.type = visible ? 'text' : 'password';
    const label = input.labels[0].textContent.trim() + (visible ? ' 숨기기' : ' 표시');
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(visible));
    button.title = label;
    button.replaceChildren(icon(visible ? 'eyeOff' : 'eye'));
  }
  const hide = () => buttons.forEach(button => setVisibility(button, false));
  for (const button of buttons) {
    setVisibility(button, false);
    button.addEventListener('click', () => setVisibility(button, button.getAttribute('aria-pressed') !== 'true'));
  }
  form.addEventListener('reset', hide);
  window.addEventListener('pagehide', hide);
  return hide;
}
