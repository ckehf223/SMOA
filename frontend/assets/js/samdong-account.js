import { clear, errorMessage, h, notice } from './ui.js';

const endpoint = '/api/auth/samdong';
export const samdongStatus = api => api.post(endpoint, { action: 'status' });

export function openSamdongAccount(api, onChange) {
  const button = (text, onclick, primary = false) => h('button', {
    class: primary ? 'btn primary' : 'btn', type: 'button', text, onclick
  });
  const row = (...items) => h('div', { class: 'actions' }, ...items);
  const hint = text => h('p', { class: 'muted', text });
  const content = h('div', { class: 'samdong-controls' }, hint('연결 상태를 확인하고 있습니다.'));
  const feedback = h('div', { role: 'status' });
  const dialog = h('dialog', { class: 'panel samdong-account', 'aria-label': '내 텔레그램 연동' },
    h('header', {}, h('h2', { text: '내 텔레그램 연동' }), button('닫기', () => dialog.close())),
    h('p', { text: '현재 SMOA 계정에서 만픽 양식을 보낼 때 사용하는 삼동이(@samdong_bot) 전용 연결입니다.' }),
    content, feedback);
  document.body.append(dialog);
  dialog.showModal();
  let busy = false, timer, until = 0;
  const stop = () => { clearTimeout(timer); until = 0; };
  const returned = () => { if (until && !document.hidden) change('status'); };
  const leave = () => dialog.close();
  document.addEventListener('visibilitychange', returned);
  window.addEventListener('focus', returned);
  window.addEventListener('smoa:navigation', leave);
  dialog.addEventListener('close', () => {
    stop();
    document.removeEventListener('visibilitychange', returned);
    window.removeEventListener('focus', returned);
    window.removeEventListener('smoa:navigation', leave);
    dialog.remove();
  }, { once: true });

  function show(state) {
    stop();
    clear(content);
    if (state.candidateId) {
      content.append(h('strong', { text: '텔레그램 계정을 확인해 주세요.' }),
        h('p', { text: [state.candidateName, 'ID ' + state.candidateId].filter(Boolean).join(' · ') }),
        hint(state.linked ? '연결을 바꾸면 이전 계정의 미완료 만픽 양식은 취소됩니다.' : '본인 계정이 맞을 때만 연결해 주세요.'),
        row(button('이 계정 연결', () => change('confirm', { confirm: state.confirm }), true),
          button('취소', () => change('cancel'))));
    } else if (state.linked) {
      content.append(h('strong', { text: '연결됨 · 텔레그램 ID ' + state.telegramId }),
        row(button('계정 바꾸기', () => change('begin')), button('연결 해제', () => {
          clear(content).append(hint('내 삼동이 연결을 해제하고 아직 등록하지 않은 만픽 양식을 취소합니다. 기존 그룹과 알림은 유지됩니다.'),
            row(button('연결 해제하기', () => change('unlink', { version: state.version }), true),
              button('취소', () => show(state))));
        })));
    } else {
      content.append(hint('텔레그램에서 시작을 누른 뒤 이 화면으로 돌아와 계정을 확인하세요. 개인 로그인이나 인증번호가 필요하지 않습니다.'),
        row(button('텔레그램 연결하기', () => change('begin'), true)));
    }
    content.append(button('상태 새로고침', () => change('status')));
  }

  async function change(action, data = {}) {
    if (!dialog.open || busy) return;
    clearTimeout(timer);
    busy = true;
    if (action !== 'status') content.inert = true;
    clear(feedback);
    try {
      const state = await api.post(endpoint, { action, ...data });
      if (!dialog.open) return;
      if (action === 'begin') {
        if (!/^[A-Za-z0-9_-]{32}$/.test(state.code)) throw Error('연결을 다시 시작해 주세요.');
        const start = h('a', { href: 'https://t.me/samdong_bot?start=sl_' + state.code,
          class: 'btn primary', target: '_blank', rel: 'noopener noreferrer', text: '삼동이 열기' });
        until = Date.now() + 300000;
        clear(content).append(hint('삼동이 개인 대화에서 시작(Start)을 누르고 돌아오세요. 5분 동안 유효한 본인 전용 링크입니다.'),
          row(start, button('상태 새로고침', () => change('status')), button('취소', () => change('cancel'))));
        content.inert = false;
        start.click();
      } else if (action !== 'status' || !until || state.candidateId || Date.now() >= until) {
        show(state);
        if (action === 'confirm' || action === 'unlink') {
          onChange?.(state);
          feedback.append(notice('success', state.linked ? '삼동이와 연결했습니다.' : '삼동이 연결을 해제했습니다.'));
        }
      }
      if (until) timer = setTimeout(returned, 2200);
    } catch (error) {
      stop();
      clear(feedback).append(notice('error', errorMessage(error)), button('다시 확인', () => change('status')));
    } finally {
      busy = false;
      content.inert = false;
    }
  }
  change('status');
  return dialog;
}
