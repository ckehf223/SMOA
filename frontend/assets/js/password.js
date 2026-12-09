import { api, logout } from './api.js';
import { icon } from './icons.js';

const form = document.getElementById('password-form');
const submit = document.getElementById('password-submit');
const errorBox = document.getElementById('password-error');
const controls = [...form.querySelectorAll('input, .password-visibility')];
const visibilityButtons = [...form.querySelectorAll('.password-visibility')];
submit.prepend(icon('lock'));
window.addEventListener('smoa:unauthorized', () => window.location.replace('/login.html'));

function setVisibility(button, visible) {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  input.type = visible ? 'text' : 'password';
  const label = input.labels[0].textContent.trim() + (visible ? ' 숨기기' : ' 표시');
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(visible));
  button.title = label;
  button.replaceChildren(icon(visible ? 'eyeOff' : 'eye'));
}
const hidePasswords = () => visibilityButtons.forEach(button => setVisibility(button, false));
for (const button of visibilityButtons) {
  setVisibility(button, false);
  button.addEventListener('click', () => setVisibility(button, button.getAttribute('aria-pressed') !== 'true'));
}
form.addEventListener('reset', hidePasswords);
window.addEventListener('pagehide', hidePasswords);

function error(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  errorBox.focus();
}
function validateConfirmation() {
  form.confirmPassword.setCustomValidity(form.newPassword.value !== form.confirmPassword.value ? '새 비밀번호와 확인 입력이 일치하지 않습니다.' : '');
}
for (const field of [form.newPassword, form.confirmPassword]) field.addEventListener('input', validateConfirmation);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled || !form.reportValidity()) return;
  hidePasswords();
  errorBox.hidden = true;
  submit.disabled = true;
  controls.forEach(control => { control.disabled = true; });
  try {
    await api.post('/api/auth/password', {
      currentPassword: form.currentPassword.value,
      newPassword: form.newPassword.value,
      confirmPassword: form.confirmPassword.value,
    });
    form.reset();
    window.location.replace('/login.html?passwordChanged=1');
  } catch (failure) {
    form.currentPassword.value = '';
    error(failure.message || '비밀번호를 변경하지 못했습니다. 다시 시도해 주세요.');
    controls.forEach(control => { control.disabled = false; });
    submit.disabled = false;
  }
});

document.getElementById('password-logout').addEventListener('click', async () => {
  form.reset();
  await logout().catch(() => {});
  window.location.replace('/login.html');
});

try {
  const account = await api.get('/api/auth/me');
  document.getElementById('password-account').textContent = account.displayName + ' · ' + account.username;
  document.getElementById('password-intro').textContent = account.passwordChangeRequired
    ? '초기화된 비밀번호로 로그인했습니다. 새 비밀번호로 변경해야 업무 화면을 이용할 수 있습니다.'
    : '변경을 완료하면 로그인 세션이 종료됩니다. 새 비밀번호로 다시 로그인해 주세요.';
  document.getElementById('password-back').hidden = account.passwordChangeRequired;
  controls.forEach(control => { control.disabled = false; });
  submit.disabled = false;
  form.currentPassword.focus();
} catch (failure) {
  if (failure.status !== 401) error('계정을 확인하지 못했습니다. 페이지를 새로고침해 주세요.');
}
