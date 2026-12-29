import { icon } from './icons.js';
import { installDatePickers } from './date-picker.js';
import { applicationText } from './application-text.js';
import { mountPasswordVisibility } from './password-visibility.js';

const $ = id => document.getElementById(id);
const login = $('login'), submit = login.querySelector('[type=submit]');
const hidePassword = mountPasswordVisibility(login);
const change = $('password-form'), savePassword = change.querySelector('[type=submit]');
const hideChange = mountPasswordVisibility(change);
const intro = $('intro').textContent;
let sessionKey;
const modal = $('detail'), filters = $('filters');
installDatePickers();
for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));

// 일반 계정의 인증 정보나 전역 로그인 이동을 사용하지 않는다.
const base = '/api/application-viewer/';
let lifetime = new AbortController(), csrf, applied, current, checking = false;
async function request(path, body) {
  const { signal } = lifetime;
  const headers = { Accept: 'application/json' };
  if (body) {
    if (sessionKey && ['password', 'page', 'detail', 'copy'].includes(path)) headers['X-Viewer-Session'] = sessionKey;
    if (!csrf) csrf = await request('/api/auth/csrf');
    signal.throwIfAborted();
    headers[csrf.headerName] = csrf.token;
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(path.startsWith('/') ? path : base + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
  });
  if (!response.ok) {
    // 팝업을 닫는 동안 도착한 응답이어도 열람권이 만료됐으면 목록까지 즉시 비운다.
    if (!signal.aborted && !$('viewer').hidden && [401, 403].includes(response.status)) promptLogin(expired);
    const code = response.status === 400 ? (await response.json().catch(() => ({}))).code : undefined;
    throw Object.assign(new Error(), { status: response.status, code });
  }
  const data = response.status === 204 ? null : await response.json();
  signal.throwIfAborted();
  return data;
}

function message(el, text = '', error = false) {
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('error', error);
}

function closeDetail() {
  selected = detail = undefined;
  modal.close();
  $('detail-title').textContent = '신청서 상세';
  $('submitted').textContent = '';
  $('answers').replaceChildren();
  $('copy-area').hidden = $('copy-text').hidden = true;
  $('copy-text').value = '';
  $('copy').disabled = false;
  message($('copy-message'));
}

function clearViewer() {
  lifetime.abort();
  lifetime = new AbortController();
  csrf = applied = listing = current = undefined;
  checking = false;
  closeDetail();
  $('viewer').hidden = $('logout').hidden = $('pager').hidden = true;
  $('rows').replaceChildren();
  $('page').textContent = $('count').textContent = '';
  $('from').disabled = $('to').disabled = true;
  filters.reset();
  sessionKey = undefined;
  $('change-password').onclick = null;
  $('viewer-name').textContent = '';
  $('gate-title').textContent = '여백 신청서 열람';
  $('intro').textContent = intro;
  login.reset();
  change.reset();
  change.hidden = true;
  message($('change-error'));
  submit.disabled = savePassword.disabled = false;
  $('gate').hidden = false;
  login.hidden = $('retry').hidden = true;
  message($('gate-message'));
  message($('login-error'));
}

function promptLogin(text = '') {
  clearViewer();
  login.hidden = false;
  if (text) message($('login-error'), text, true);
}

function retry(text, action = start) {
  message($('gate-message'), text);
  $('retry').hidden = false;
  $('retry').onclick = action;
}

const throttled = '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
const expired = '열람 시간이 만료되었거나 계정이 변경되었습니다. 다시 로그인해 주세요.';
const disabled = '현재 신청서 열람이 중지되어 있습니다. 관리자에게 문의해 주세요.';
const loginFailed = '이름과 비밀번호를 확인해 주세요. 열람 권한은 관리자에게 문의해 주세요.';

async function start() {
  clearViewer();
  message($('gate-message'), '접속 상태를 확인하고 있습니다.');
  const { signal } = lifetime;
  try {
    const session = await request('session');
    if (!session.enabled) return retry(disabled);
    if (session.active || session.changeRequired) return showSession(session);
    promptLogin();
  } catch (error) {
    if (!signal.aborted) retry(error.status === 429 ? throttled : '접속 상태를 확인하지 못했습니다.');
  }
}

function showSession(session) {
  sessionKey = session.sessionKey;
  if (session.changeRequired) return showPasswordForm(true, session.name);
  login.reset();
  change.reset();
  change.hidden = true;
  $('viewer-name').textContent = session.name + ' 님';
  $('change-password').onclick = () => {
    clearViewer();
    sessionKey = session.sessionKey;
    showPasswordForm(false);
  };
  $('from').disabled = $('to').disabled = false;
  $('gate').hidden = true;
  $('viewer').hidden = $('logout').hidden = false;
  $('title').focus();
  search();
}

login.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;
  const { signal } = lifetime;
  submit.disabled = true;
  hidePassword();
  const username = $('username').value.trim(), password = $('password').value;
  $('password').value = '';
  message($('login-error'));
  try {
    const session = await request('login', { username, password });
    csrf = null;
    if (!session.enabled) { clearViewer(); return retry(disabled); }
    if (!session.active && !session.changeRequired) return promptLogin(loginFailed);
    showSession(session);
  } catch (error) {
    if (signal.aborted) return;
    csrf = null;
    const text = error.status === 429 ? throttled : error.status === 401 ? loginFailed
      : error.status === 403 ? '접속 상태가 변경되었습니다. 다시 시도해 주세요.' : '접속하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    message($('login-error'), text, true);
    submit.disabled = false;
    $('password').focus();
  }
});

function showPasswordForm(required, name) {
  login.reset();
  login.hidden = true;
  change.hidden = $('gate').hidden = $('logout').hidden = false;
  $('gate-title').textContent = required ? '개인 비밀번호 설정' : '비밀번호 변경';
  $('intro').textContent = required
    ? name + ' 님, 처음 로그인했거나 비밀번호가 초기화되었습니다. 8자 이상으로 변경하면 신청서를 볼 수 있습니다.'
    : '새 비밀번호는 8자 이상으로 입력해 주세요.';
  $('current-field').hidden = $('current-password').disabled = $('cancel-change').hidden = required;
  $(required ? 'new-password' : 'current-password').focus();
}
$('cancel-change').addEventListener('click', start);

change.addEventListener('submit', async event => {
  event.preventDefault();
  if (savePassword.disabled) return;
  const currentPassword = $('current-password').value, newPassword = $('new-password').value;
  const fail = text => message($('change-error'), text, true);
  if ([...newPassword].length < 8) return fail('비밀번호를 8자 이상 입력해 주세요.');
  if (newPassword !== $('confirm-password').value) return fail('새 비밀번호가 일치하지 않습니다.');
  const { signal } = lifetime;
  savePassword.disabled = $('cancel-change').disabled = $('logout').disabled = true;
  hideChange();
  message($('change-error'));
  try {
    const session = await request('password', { currentPassword, newPassword });
    csrf = null;
    if (!session.active) return promptLogin(expired);
    showSession(session);
  } catch (error) {
    if (signal.aborted) return;
    if (error.status === 401 || error.status === 403) return promptLogin(expired);
    fail(error.status === 429 ? throttled : error.code === 'VIEWER_CURRENT_PASSWORD' ? '현재 비밀번호가 올바르지 않습니다.'
      : error.code === 'VIEWER_REUSE' ? '초기 비밀번호 및 현재 비밀번호와 다른 비밀번호를 입력해 주세요.'
      : '비밀번호를 변경하지 못했습니다. 다시 시도해 주세요.');
  } finally {
    savePassword.disabled = $('cancel-change').disabled = $('logout').disabled = false;
  }
});

async function logout() {
  clearViewer();
  const { signal } = lifetime;
  message($('gate-message'), '로그아웃하고 있습니다.');
  try {
    await request('logout', {});
    promptLogin();
    message($('gate-message'), '로그아웃했습니다.');
  } catch (error) {
    if (signal.aborted) return;
    if (error.status === 401) return promptLogin();
    retry('로그아웃을 확인하지 못했습니다. 다시 시도해 주세요.', logout);
  }
}
$('logout').addEventListener('click', logout);

// 새 탭에서의 로그아웃, 열람 중지와 비밀번호 변경을 확인한다. 상태 조회는 열람 시간을 연장하지 않는다.
async function verify() {
  if (document.hidden || ($('viewer').hidden && change.hidden) || checking || savePassword.disabled) return;
  const { signal } = lifetime;
  checking = true;
  try {
    const session = await request('session');
    if (savePassword.disabled || signal.aborted) return;
    if (!session.enabled) { clearViewer(); retry(disabled); }
    else if (session.sessionKey !== sessionKey || (!session.active && !session.changeRequired)) promptLogin(expired);
  } catch {
    if (!signal.aborted) { clearViewer(); retry('접속 상태를 확인하지 못했습니다.'); }
  } finally {
    if (!signal.aborted) checking = false;
  }
}
window.addEventListener('pagehide', clearViewer);
window.addEventListener('pageshow', event => { if (event.persisted) start(); });
window.addEventListener('focus', verify);
document.addEventListener('visibilitychange', verify);
setInterval(verify, 120_000);

function dataError(error, target) {
  message(target, error.status === 429 ? throttled : error.status === 404 ? '해당 신청서를 찾을 수 없습니다.'
    : error.status === 400 ? '조회 조건을 확인해 주세요.' : '신청서를 불러오지 못했습니다. 다시 시도해 주세요.', true);
}

const submitted = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
function timestamp(value) {
  const date = new Date(value);
  return value && !Number.isNaN(date.getTime()) ? submitted.format(date).replaceAll('-', '.') : '—';
}
const display = value => typeof value === 'string' && value.trim() ? value.trim() : '—';
const digits = row => /^[0-9]{4}$/.test(row.phoneLast4) ? row.phoneLast4 : '—';

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function entry(row) {
  const item = element('li'), button = element('button', '', 'entry');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  const name = element('span', display(row.name), 'name');
  if (row.gender) name.append(element('small', row.gender));
  button.append(name);
  for (const [key, label, value] of [
    ['digits', '끝 4자리', digits(row)], ['district', '구역', row.districtName], ['referral', '추천인', row.referral],
    ['place', '선호 장소', row.location], ['submitted', '접수', timestamp(row.submittedAt)],
  ]) {
    const field = element('span', '', key);
    field.append(element('small', label + ' '), display(value));
    button.append(field);
  }
  button.append(icon('chevron'));
  button.addEventListener('click', () => showDetail(row.applicationId));
  item.append(button);
  return item;
}

let listing;
async function page(number, scroll = false) {
  const { signal } = lifetime;
  const query = listing = { ...applied, page: String(number), size: '25' };
  $('rows').replaceChildren();
  $('pager').hidden = true;
  $('count').textContent = '';
  message($('list-message'), '신청서를 불러오고 있습니다.');
  if (scroll) $('title').focus();
  try {
    const data = await request('page', query);
    if (query !== listing) return;
    current = data.page;
    const pages = Math.ceil(data.total / data.size);
    if (current > 1 && current > pages) return page(Math.max(1, pages));
    $('count').textContent = data.total.toLocaleString('ko-KR') + '건';
    message($('list-message'), data.items.length ? '' : '조회 조건에 맞는 신청서가 없습니다.');
    $('rows').replaceChildren(...data.items.map(entry));
    $('pager').hidden = pages <= 1;
    $('page').textContent = current + ' / ' + pages;
    $('previous').disabled = current <= 1;
    $('next').disabled = current >= pages;
  } catch (error) {
    if (!signal.aborted && listing === query) dataError(error, $('list-message'));
  }
}

function search() {
  let q = $('keyword').value.normalize('NFKC').trim();
  if (/^(?:\+82|01[016789])[\d ().-]+$/.test(q) && q.replace(/\D/g, '').length >= 10) {
    q = q.replace(/\D/g, '').slice(-4);
    $('keyword').value = q;
  }
  current = 1;
  applied = { q, from: $('from').value, to: $('to').value };
  page(1);
}
function updateRange() {
  $('from').max = $('to').value || '9998-12-31';
  $('to').min = $('from').value || '1900-01-01';
}
$('from').addEventListener('input', updateRange);
$('to').addEventListener('input', updateRange);
filters.addEventListener('submit', event => {
  event.preventDefault();
  search();
});
filters.addEventListener('reset', event => {
  event.preventDefault();
  $('keyword').value = $('from').value = $('to').value = '';
  updateRange();
  if (!$('viewer').hidden) search();
});
$('previous').addEventListener('click', () => page(current - 1, true));
$('next').addEventListener('click', () => page(current + 1, true));
$('refresh').addEventListener('click', () => page(current || 1));

function group(title, entries) {
  const fields = element('dl');
  for (const [label, value, wide] of entries) {
    const field = element('div', '', wide ? 'wide' : '');
    field.append(element('dt', label), element('dd', display(value)));
    fields.append(field);
  }
  $('answers').append(element('h3', title), fields);
}

let selected, detail;
async function showDetail(applicationId) {
  const { signal } = lifetime;
  const selection = selected = { applicationId };
  message($('answers'), '신청서를 불러오고 있습니다.');
  modal.showModal();
  try {
    const row = await request('detail', selection);
    if (!modal.open || selected !== selection) return;
    $('detail-title').textContent = display(row.name) + ' 신청서';
    $('submitted').textContent = timestamp(row.submittedAt) + ' 접수';
    $('answers').replaceChildren();
    group('신청자 정보', [
      ['성별 · 한국나이', [row.gender, row.age].filter(Boolean).join(' · ')], ['연락처', row.phone],
      ['배정 구역', row.districtName], ['추천인', row.referral], ['공부·종사 분야', row.field], ['직종', row.occupation],
    ]);
    group('신청 내용', [
      ['선호 장소', row.location], ['가능 일정', row.availability],
      ['필요한 디렉팅', row.directing, true],
      ['1–2년 이내 계획', [...(row.plans?.selected ?? []), row.plans?.other].filter(Boolean).join(' · '), true],
      ['비고', row.notes, true],
    ]);
    $('answers').scrollTop = 0;
    detail = row;
    $('copy-area').hidden = false;
  } catch (error) {
    if (!signal.aborted && modal.open && selected === selection) dataError(error, $('answers'));
  }
}
// Safari는 터치 직후 권한을 확인하므로 서버가 응답하기 전에 클립보드 쓰기를 시작한다.
async function writeClipboard(pending) {
  if (window.ClipboardItem && navigator.clipboard?.write) {
    const content = pending.then(text => new Blob([text], { type: 'text/plain' }));
    content.catch(() => {}); // 권한이 먼저 거절되어도 아래의 수동 복사 경로에서 요청 결과를 처리한다.
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })]);
  }
  return navigator.clipboard.writeText(await pending);
}

$('copy').addEventListener('click', async () => {
  const selection = selected, text = $('copy-text'), status = $('copy-message');
  if (!selection || !detail || $('copy').disabled) return;
  $('copy').disabled = true;
  text.hidden = true;
  text.value = '';
  message(status, '복사하고 있습니다.');
  const pending = request('copy', selection).then(result => {
    if (selected !== selection) throw new DOMException('Closed', 'AbortError');
    return applicationText(detail, result.phone);
  });
  try {
    await writeClipboard(pending);
    if (selection === selected) message(status, '신청서 내용을 복사했습니다.');
  } catch {
    try {
      const value = await pending;
      if (selection !== selected) return;
      message(status, '아래 내용을 선택해 복사해 주세요.');
      text.value = value;
      text.hidden = false;
      text.focus();
      text.select();
    } catch (error) {
      if (selection === selected) dataError(error, status);
    }
  } finally {
    if (selection === selected) $('copy').disabled = false;
  }
});
$('close').addEventListener('click', closeDetail);
modal.addEventListener('cancel', event => { event.preventDefault(); closeDetail(); });
modal.addEventListener('click', event => { if (event.target === modal) closeDetail(); });

start();
