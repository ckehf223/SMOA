import { api, login } from './api.js';
import { icon } from './icons.js';
import { mountPasswordVisibility } from './password-visibility.js';

const form = document.getElementById('login-form');
const hidePasswords = mountPasswordVisibility(form);
const errorBox = document.getElementById('login-error');
const submit = document.getElementById('login-submit');
submit.prepend(icon('lock'));
const otp = document.getElementById('otp');
const otpField = document.getElementById('login-otp-field');
const passwordChanged = new URLSearchParams(location.search).get('passwordChanged') === '1';
history.replaceState(null, '', '/');
if (passwordChanged) {
  const message = document.getElementById('login-message');
  message.textContent = '비밀번호를 변경했습니다. 새 비밀번호로 다시 로그인해 주세요.';
  message.hidden = false;
}
const intro = document.getElementById('login-intro');
const defaultIntro = intro.textContent;

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
}

function setOtpRequired(required) {
  otpField.hidden = !required;
  otp.disabled = !required;
  otp.required = required;
  intro.textContent = required ? '관리자가 발급한 계정과 인증 앱의 코드로 접속합니다.' : defaultIntro;
  if (!required) otp.value = '';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  hidePasswords();
  errorBox.hidden = true;
  submit.disabled = true;
  if (!await policyReady) {
    showError('로그인 설정을 확인할 수 없습니다. 페이지를 새로고침해 주세요.');
    return;
  }
  // 양식을 입력하는 동안 OTP가 새로 필요해진 경우에는 코드를 먼저 받는다.
  if (!form.reportValidity()) {
    submit.disabled = false;
    return;
  }
  const code = otp.disabled ? undefined : otp.value;
  otp.value = '';
  try {
    const me = await login(form.username.value.trim(), form.password.value, code);
    if (me.devMemory) document.getElementById('login-dev').hidden = false;
    // 이동 위치는 항상 공통 셸(같은 출처)이다. 외부 주소·임의 경로는 받지 않는다.
    window.location.replace(me.passwordChangeRequired ? '/password.html' : '/index.html');
  } catch (error) {
    if (error.status === 429) showError('로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    else if (error.code === 'OTP_NOT_ENROLLED') showError('OTP 등록 키 발급을 관리자에게 요청하세요.');
    else if (error.code === 'OTP_REQUIRED') {
      setOtpRequired(true);
      showError('비밀번호와 인증 앱의 6자리 코드를 입력해 주세요.');
    } else if (error.code === 'OTP_INVALID') {
      showError('인증 앱에서 새 6자리 코드를 확인하고 다시 시도해 주세요.');
    } else if (error.status === 401) showError('로그인 ID 또는 비밀번호가 올바르지 않습니다.');
    else showError('로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  } finally {
    hidePasswords();
    form.password.value = '';
    otp.value = '';
    submit.disabled = false;
  }
});

async function loadOtpPolicy() {
  try {
    const embedded = document.body.dataset.otpRequired;
    const known = embedded === 'true' || embedded === 'false';
    if (known) {
      setOtpRequired(embedded === 'true');
      submit.disabled = false;
      const nav = performance.getEntriesByType('navigation')[0];
      if (nav?.transferSize > 0 && nav.deliveryType !== 'cache') return true;
    }
    // 보관된 양식은 바로 입력할 수 있다. 제출 전에만 현재 서버 정책을 기다린다.
    const required = (await api.get('/api/auth/otp-policy'))?.required;
    if (typeof required !== 'boolean') throw new Error('Invalid OTP policy');
    setOtpRequired(required);
    if (!known) submit.disabled = false;
    return true;
  } catch {
    submit.disabled = true;
    showError('로그인 설정을 확인할 수 없습니다. 페이지를 새로고침해 주세요.');
    return false;
  }
}

const policyReady = loadOtpPolicy();
