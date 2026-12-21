import { clear, errorMessage, field, h, notice } from '../js/ui.js';
import { action } from './business-ui.js';

const path = '/api/admin/after-telegram';
const hint = text => h('p', { class: 'muted', text });
const buttons = (...items) => h('div', { class: 'actions' }, ...items);

function qrCanvas(rows) {
  const size = rows.length * 6;
  const canvas = h('canvas', { width: size, height: size, role: 'img', 'aria-label': '텔레그램 로그인 QR 코드' });
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, size, size);
  pen.fillStyle = '#111';
  rows.forEach((row, y) => [...row].forEach((bit, x) => {
    if (bit === '1') pen.fillRect(x * 6, y * 6, 6, 6);
  }));
  return canvas;
}

export function openTelegram(ctx) {
  const trigger = document.activeElement;
  const panel = h('div', { class: 'tg-controls' }, hint('연동 상태를 확인하고 있습니다.'));
  const feedback = h('div', { 'aria-live': 'polite' });
  const badge = h('span', { class: 'tg-state', text: '확인 중' });
  const sample = h('pre', { tabindex: '0', text: '오늘 사후를 집계하고 있습니다.' });
  const copied = h('span', { role: 'status', class: 'muted' });
  const copy = action('내용 복사', async () => {
    try {
      await navigator.clipboard.writeText(sample.textContent);
      copied.textContent = '복사했습니다.';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(sample);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      copied.textContent = '선택한 내용을 복사해 주세요.';
    }
  }, 'small');
  copy.disabled = true;
  const dialog = h('dialog', { class: 'after-telegram', 'aria-labelledby': 'tg-heading' },
    h('header', {}, h('h2', { id: 'tg-heading', text: '텔레그램 연동' }), action('닫기', () => dialog.close(), 'small')),
    h('div', { class: 'tg-grid' },
      h('section', {}, h('div', { class: 'tg-line' }, h('h3', { text: '매일 23:29 · 한국 시간' }), badge), feedback, panel),
      h('section', {}, h('div', { class: 'tg-line' }, h('h3', { text: '오늘 발송문 미리보기' }), copy),
        copied, sample, hint('참여 인원은 중복을 빼고, 시간과 본인 찾기는 두 역할의 제출분을 합산합니다. 의견은 당일 작성자 중 최대 5명입니다.'))));
  let state = {}, timer, busy = false, chats = [], serial = 0;
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    if (state.stage) ctx.api.post(path, { action: 'cancel', version: state.version }).catch(() => {});
    dialog.remove();
    trigger?.focus({ preventScroll: true });
  }, { once: true });
  ctx.container.append(dialog);
  dialog.showModal();
  ctx.api.get(path + '/preview').then(data => {
    sample.textContent = data.text;
    copy.disabled = false;
  }).catch(error => { sample.textContent = errorMessage(error); });

  function confirmChange(message, label, run) {
    clear(panel).append(h('p', { text: message }), buttons(action(label, run, 'primary'), action('취소', render)));
  }

  async function refresh(actionName, data = {}) {
    if (!dialog.open || (busy && (actionName == null || panel.inert))) return;
    const request = ++serial;
    busy = true;
    clearTimeout(timer);
    panel.inert = Boolean(actionName);
    clear(feedback);
    const previous = state;
    if (actionName) feedback.append(hint('처리하고 있습니다…'));
    try {
      const next = actionName ? await ctx.api.post(path, { action: actionName, version: state.version, ...data })
        : await ctx.api.get(path);
      if (request !== serial) return;
      if (!dialog.open) {
        if (next.stage) ctx.api.post(path, { action: 'cancel', version: next.version }).catch(() => {});
        return;
      }
      clear(feedback);
      if (next.userId !== state.userId) chats = [];
      if (next.chats) chats = next.chats;
      state = next;
      if (next.error) feedback.append(notice('error', next.error));
      if (next.stage !== 'password' || previous.stage !== 'password') render();
      if (next.stage) timer = setTimeout(() => refresh(), next.stage === 'password' ? 6000 : 1800);
      if (next.userId && previous.stage) timer = setTimeout(() => refresh('chats'), 0);
    } catch (error) {
      if (request !== serial) return;
      clear(feedback).append(notice('error', errorMessage(error)), action('상태 다시 확인', () => refresh(), 'small'));
      if (!state.userId && !state.stage && !state.available) badge.textContent = '확인 필요';
    } finally {
      if (request === serial) {
        busy = false;
        panel.inert = false;
      }
    }
  }

  function showLink() {
    const id = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 10 });
    const hash = h('input', { type: 'password', autocomplete: 'off', maxlength: 32 });
    const start = action('로그인 QR 코드 열기', () => {
      const data = { apiId: id.value.trim(), apiHash: hash.value.trim() };
      hash.value = '';
      refresh('link', data);
    }, 'primary');
    clear(panel).append(hint('텔레그램 개인 계정으로 보내려면 처음 한 번 앱 정보를 등록하고 휴대폰에서 로그인을 승인해 주세요.'),
      h('a', { href: 'https://my.telegram.org/apps', target: '_blank', rel: 'noopener noreferrer', text: '텔레그램에서 API ID와 API Hash 발급받기 ↗' }),
      field('API ID', id), field('API Hash', hash),
      hint('다른 화면에 QR 코드를 띄운 뒤 휴대폰으로 스캔하세요. 로그인 세션은 서버에 암호화해 보관합니다.'),
      buttons(start, action('취소', render)));
  }

  function showChats() {
    const search = h('input', { type: 'search', placeholder: '이름 또는 대화방 ID', autocomplete: 'off' });
    const list = h('select', { size: 5, 'aria-label': '전송할 대화방' });
    const submit = action('자동 발송 설정', () => {
      const target = chats.find(chat => chat.id === list.value);
      if (!target) return;
      confirmChange(`텔레그램 ID ${state.userId} 계정으로 매일 23:29에 ‘${target.title}’ (${target.id})에 이름과 사후 내용이 포함된 종합 현황을 보냅니다.`,
        '자동 발송 켜기', () => refresh('enable', { target: target.id, title: target.title }));
    }, 'primary');
    function filter() {
      const term = search.value.trim().toLowerCase();
      const matches = chats.filter(item => item.title.toLowerCase().includes(term) || item.id.includes(term));
      clear(list).append(...matches.map(item => h('option', { value: item.id, text: `${item.group ? '그룹' : '개인'} · ${item.title} (${item.id})` })));
      list.value = matches.some(item => item.id === state.target) ? state.target : '';
      submit.disabled = !list.value;
    }
    search.addEventListener('input', filter);
    list.addEventListener('change', () => { submit.disabled = !list.value; });
    filter();
    panel.append(field('대화방 검색', search), list, buttons(submit));
  }

  function render() {
    clear(panel);
    badge.textContent = state.enabled ? '자동 발송 중' : '발송 꺼짐';
    badge.classList.toggle('on', Boolean(state.enabled));
    if (state.stage) {
      if (state.stage === 'qr') {
        panel.append(hint('휴대폰의 텔레그램 설정 → 기기 → 데스크톱 기기 연결에서 아래 QR 코드를 스캔하세요. 코드는 자동으로 갱신됩니다.'), qrCanvas(state.qr));
      } else if (state.stage === 'password') {
        const password = h('input', { type: 'password', autocomplete: 'off', maxlength: 512 });
        panel.append(field('텔레그램 2단계 인증 비밀번호', password, '이번 로그인에만 사용합니다.'),
          action('로그인 승인', () => {
            const value = password.value;
            password.value = '';
            refresh('password', { password: value });
          }, 'primary'));
      } else panel.append(hint('텔레그램에 연결하고 있습니다…'));
      panel.append(action('연동 취소', () => refresh('cancel')));
      return;
    }
    if (state.lastDay) panel.append(hint(`${state.lastDay} · ${state.lastResult}`));
    if (!state.userId) {
      panel.append(hint('계정을 연결하고 대화방을 선택한 뒤 자동 발송을 켜 주세요.'));
      if (state.available) {
        panel.append(buttons(action('텔레그램 계정 연동', state.configured ? () => refresh('link') : showLink, 'primary'),
          action('상태 새로고침', () => refresh())));
        if (state.configured) panel.append(buttons(action('앱 정보 변경', showLink), action('연동 해제', () => refresh('unlink'))));
      } else panel.append(hint('암호화 저장소가 설정된 서버에서 연동할 수 있습니다.'));
      return;
    }
    panel.append(h('strong', { text: `연동됨 · 텔레그램 ID ${state.userId}` }));
    if (state.target) panel.append(h('div', { class: 'tg-target', text: `발송 대화방 · ${state.title} (${state.target})` }));
    if (state.enabled) panel.append(buttons(action('자동 발송 중지', () => refresh('pause'))));
    if (chats.length) showChats();
    else panel.append(buttons(action('대화방 불러오기', () => refresh('chats'), 'primary')));
    if (state.chats?.length === 0) panel.append(hint('선택할 수 있는 대화방이 없습니다.'));
    panel.append(buttons(action('연동된 텔레그램 계정 바꾸기', () =>
      confirmChange('발송을 중지하고 현재 텔레그램 계정의 연결을 종료합니다. 새 계정으로 연동한 뒤 대화방을 다시 선택해 주세요.',
        '계정 바꾸기', () => refresh('switch'))),
      action('상태 새로고침', () => refresh('chats')),
      action('연동 해제', () => confirmChange('자동 발송을 중지하고 로그인 세션과 저장한 앱 정보를 삭제합니다.', '연동 해제하기', () => refresh('unlink')))));
  }

  refresh();
}
