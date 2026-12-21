import { clear, errorMessage, field, h, notice } from '../js/ui.js';
import { action } from './business-ui.js';

const path = '/api/admin/after-telegram';
const hint = text => h('p', { class: 'muted', text });
const buttons = (...items) => h('div', { class: 'actions' }, ...items);

export function mount(ctx) {
  const css = '/assets/css/after-telegram.css';
  if (!document.querySelector('link[href="' + css + '"]')) document.head.append(h('link', { rel: 'stylesheet', href: css }));
  const panel = h('div', { class: 'tg-controls' }, hint('연동 상태를 확인하고 있습니다.'));
  const feedback = h('div', { 'aria-live': 'polite' });
  const badge = h('span', { class: 'tg-state', text: '확인 중' });
  const schedule = h('h3', { text: '자동 발송 · 한국 시간' });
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
  const date = h('input', { type: 'date', required: true });
  const refreshPreview = action('다시 조회', () => preview(currentLimit), 'small');
  const today = action('오늘', () => {
    date.value = state.today;
    preview(currentLimit);
  }, 'small');
  const testRoom = h('select');
  const testFeedback = h('div', { class: 'tg-test-feedback', 'aria-live': 'polite' });
  const test = action('테스트 발송', confirmTest, 'primary');
  const testArea = h('div', { class: 'tg-test', hidden: true },
    field('테스트 발송 대화방', testRoom),
    hint('선택한 날짜의 미리보기를 한 번 보냅니다. 자동 발송 설정과 발송 기록은 그대로 유지됩니다.'),
    buttons(test), testFeedback);
  let currentLimit = 5, reviewed = null;
  test.disabled = true;
  testRoom.addEventListener('change', () => clear(testFeedback));
  date.addEventListener('input', () => preview(currentLimit, 180));
  copy.disabled = true;
  const page = h('div', { class: 'after-telegram' },
    h('div', { class: 'tg-grid' },
      h('section', { class: 'panel' }, h('div', { class: 'tg-line' }, schedule, badge), feedback, panel),
      h('section', { class: 'panel' }, h('div', { class: 'tg-line' }, h('h3', { text: '사후 미리보기 · 테스트' }), copy),
        field('사후 날짜', date), buttons(today, refreshPreview), copied, sample, testArea, hint('참여 인원은 중복을 빼고, 시간과 본인 찾기는 두 역할의 제출분을 합산합니다. 랜덤 사후는 당일 작성자 중 한 사람당 한 건씩 뽑습니다.'))));
  let state = {}, pollTimer, expiryTimer, busy = false, waiting = false;
  let previewTimer, previewId = 0;
  const onReturn = () => {
    if (waiting && !document.hidden && page.isConnected) refresh('poll');
  };
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('focus', onReturn);
  function cleanup() {
    clearTimeout(previewTimer);
    previewId++;
    clearTimeout(pollTimer);
    clearTimeout(expiryTimer);
    document.removeEventListener('visibilitychange', onReturn);
    window.removeEventListener('focus', onReturn);
    window.removeEventListener('smoa:navigation', cleanup);
    page.remove();
  }
  window.addEventListener('smoa:navigation', cleanup);
  clear(ctx.container).append(page);
  function preview(limit, delay = 0) {
    currentLimit = limit;
    clearTimeout(previewTimer);
    const id = ++previewId;
    reviewed = null;
    copy.disabled = test.disabled = true;
    clear(testFeedback);
    copied.textContent = '';
    const day = date.value;
    if (!date.validity.valid || !day) {
      sample.textContent = '미리 볼 날짜를 선택해 주세요.';
      return;
    }
    if (!Number.isInteger(limit) || limit < 0) {
      sample.textContent = '랜덤 사후 최대 인원에 0 이상의 정수를 입력해 주세요.';
      return;
    }
    sample.textContent = '사후를 집계하고 있습니다.';
    previewTimer = setTimeout(async () => {
      try {
        const data = await ctx.api.get(path + '/preview?' + new URLSearchParams({ day, commentLimit: limit }));
        if (id !== previewId) return;
        if (data.day !== day) throw new Error('선택한 날짜를 확인하고 다시 조회해 주세요.');
        if (data.people === 0) {
          sample.textContent = day + '에 제출된 사후가 없어 발송하지 않습니다.';
          return;
        }
        sample.textContent = data.text;
        reviewed = { day, commentLimit: limit, previewKey: data.previewKey, version: state.version };
        copy.disabled = false;
        test.disabled = !state.userId || !data.previewKey;
      } catch (error) {
        if (id === previewId) sample.textContent = errorMessage(error);
      }
    }, delay);
  }

  function renderTest() {
    if (!date.value) date.value = state.today;
    testArea.hidden = !state.userId;
    const previous = testRoom.value;
    clear(testRoom);
    if (state.userId) {
      testRoom.append(h('option', { value: state.userId, text: `내 텔레그램 (${state.userId})` }));
      if (state.groupId) testRoom.append(h('option', { value: state.groupId, text: `${state.groupTitle} (${state.groupId})` }));
      if (previous && previous === state.groupId) testRoom.value = previous;
    }
    preview(state.commentLimit);
  }

  function confirmTest() {
    if (busy || !reviewed || !testRoom.value) return;
    stopWaiting();
    const request = { ...reviewed, target: testRoom.value };
    const title = testRoom.selectedOptions[0].textContent;
    const confirm = action('지금 보내기', () => sendTest(request), 'primary');
    clear(testFeedback).append(h('p', { text: `${request.day} 사후를 ‘${title}’에 실제로 전송합니다.${request.target === state.groupId ? ' 그룹 멤버 모두에게 보입니다.' : ''}` }),
      buttons(confirm, action('취소', () => { clear(testFeedback); test.focus(); })));
    confirm.focus();
  }

  async function sendTest(request) {
    if (busy || !reviewed || request.previewKey !== reviewed.previewKey || request.target !== testRoom.value) return;
    busy = true;
    const grid = page.querySelector('.tg-grid');
    grid.inert = true;
    clear(testFeedback).append(hint('텔레그램으로 보내고 있습니다…'));
    try {
      const result = await ctx.api.post(path + '/test-send', request);
      clear(testFeedback).append(notice('success', `${result.day} 사후를 ‘${result.destination}’에 보냈습니다.`));
    } catch (error) {
      clear(testFeedback).append(notice('error', errorMessage(error)));
    } finally {
      busy = false;
      grid.inert = false;
    }
  }

  function stopWaiting() {
    waiting = false;
    clearTimeout(pollTimer);
    clear(feedback);
  }

  function confirmChange(message, label, run) {
    stopWaiting();
    clearTimeout(expiryTimer);
    const confirm = action(label, run, 'primary');
    const cancel = action('취소', render);
    clear(panel).append(h('p', { text: message }), buttons(confirm, cancel));
    cancel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'center' });
  }

  async function refresh(actionName, data = {}) {
    if (busy || !page.isConnected) return;
    busy = true;
    clearTimeout(pollTimer);
    const checking = actionName === 'poll';
    if (!checking) {
      stopWaiting();
      panel.inert = true;
      if (actionName) feedback.append(hint('처리하고 있습니다…'));
    }
    try {
      const next = actionName ? await ctx.api.post(path, { action: actionName, version: state.version, ...data })
        : await ctx.api.get(path);
      if (!page.isConnected) return;
      const changed = next.version !== state.version;
      const expired = checking && next.expires !== state.expires;
      state = next;
      if (checking && !changed && waiting && !expired) {
        pollTimer = setTimeout(onReturn, 2400);
        return;
      }
      stopWaiting();
      render();
      if (actionName === 'unlinkGroup') {
        feedback.append(notice('success', '그룹 연결을 해제했습니다.'));
        feedback.scrollIntoView({ block: 'center' });
      }
      if (actionName === 'enable') feedback.append(hint('매일 ' + next.sendTime + '에 발송하도록 저장했습니다.'));
      if (checking && changed) feedback.append(hint(next.groupId ? '그룹을 연결했습니다. 발송할 대화방을 확인해 주세요.' : '텔레그램 연동을 완료했습니다.'));
      else if (checking && expired) feedback.append(hint('연동 링크를 갱신했습니다. 새 링크를 열어 주세요.'));
    } catch (error) {
      stopWaiting();
      badge.textContent = '확인 필요';
      if (!state.version) clear(panel);
      feedback.append(notice('error', errorMessage(error)), action('상태 다시 확인', () => refresh(), 'small'));
    } finally {
      busy = false;
      panel.inert = false;
    }
  }

  function telegramLink(label, url) {
    return h('a', {
      class: 'btn primary', text: label, href: url, target: '_blank', rel: 'noopener noreferrer',
      onclick: () => {
        stopWaiting();
        waiting = true;
        feedback.append(hint('텔레그램에서 진행해 주세요. 연결되면 이 화면이 자동으로 바뀝니다.'));
        pollTimer = setTimeout(onReturn, 1400);
      },
    });
  }

  function setup() {
    panel.append(h('strong', { text: 'SMOA 알림봇 최초 등록' }),
      hint('총관리자가 전용 봇을 한 번 등록하면 다음부터는 텔레그램에서 시작만 누르면 됩니다.'));
    if (!state.available) {
      panel.append(hint('암호화 저장소가 설정된 서버에서 봇을 등록할 수 있습니다.'));
      return;
    }
    const token = h('input', { type: 'password', autocomplete: 'off', maxlength: 130, placeholder: 'BotFather가 발급한 전용 봇 토큰' });
    panel.append(h('ol', {},
      h('li', {}, h('a', { href: 'https://t.me/BotFather', target: '_blank', rel: 'noopener noreferrer', text: '텔레그램 @BotFather 열기 ↗' }), '에서 /newbot을 보냅니다.'),
      h('li', { text: '이름은 SMOA 알림봇, 사용자 이름은 bot으로 끝나는 고유한 영문 이름으로 정합니다.' }),
      h('li', { text: '받은 토큰을 아래에 붙여 넣고 등록합니다.' })),
      field('봇 토큰', token, '전용 봇만 사용하세요. 토큰은 암호화해 저장하며 다시 표시하지 않습니다.'),
      buttons(action('알림봇 등록', () => {
        const value = token.value.trim();
        token.value = '';
        refresh('register', { token: value });
      }, 'primary')));
  }

  function render() {
    clearTimeout(expiryTimer);
    clear(panel);
    renderTest();
    schedule.textContent = '매일 ' + state.sendTime + ' · 한국 시간';
    badge.textContent = state.enabled ? '자동 발송 중' : '발송 꺼짐';
    badge.classList.toggle('on', Boolean(state.enabled));
    if (!state.username) return setup();
    if (state.expires) expiryTimer = setTimeout(() => refresh(), Math.max(5000, state.expires - Date.now() + 500));
    const check = action('상태 새로고침', () => refresh('poll'));
    panel.append(h('div', { class: 'tg-bot', text: `${state.name} · @${state.username}` }));
    if (!state.userId) {
      panel.append(buttons(telegramLink('텔레그램 연동하기', state.startUrl), check),
        hint('연동하기를 누른 뒤 텔레그램에서 시작(Start)을 눌러 주세요. 이 화면으로 돌아오면 연동 상태가 자동으로 갱신됩니다.'),
        hint('개인 계정 로그인 없이 텔레그램 ID만 연결합니다. 일회용 연동 링크는 10분간 유효하며 다른 사람과 공유하지 마세요.'),
        buttons(action('봇 등록 해제', () => confirmChange('저장한 전용 봇 토큰을 삭제합니다. 다시 쓰려면 토큰을 등록해야 합니다.',
          '봇 등록 해제하기', () => refresh('remove')), 'small')));
      return;
    }

    const unlink = () => refresh('unlink');
    panel.append(h('strong', { text: `연동됨 · 텔레그램 ID ${state.userId}` }),
      buttons(action('연동된 텔레그램 계정 바꾸기', () => confirmChange(
        '기존 계정과 발송 대화방을 해제하고 발송을 중지합니다. 이어서 새 계정으로 연동해 주세요.', '계정 바꾸기', unlink), 'primary'),
        check, action('연동 해제', () => confirmChange(
          '자동 발송을 중지하고 계정과 대화방 연결을 삭제합니다. 봇은 등록된 상태로 유지됩니다.', '연동 해제하기', unlink))),
      hint('다른 계정으로 바꿀 때도 텔레그램에서 시작을 눌러 주세요.'),
      h('h3', { class: 'tg-divider', text: '발송 대화방' }));
    if (state.target) {
      panel.append(h('div', { class: 'tg-target', text: `${state.enabled ? '발송 중' : '중지됨'} · ${state.title} (${state.target})` }));
    }
    if (state.lastDay) panel.append(hint([state.lastDay, state.lastTime, '·', state.lastResult].filter(Boolean).join(' ')));
    if (state.nextCheck) panel.append(hint('다음 발송 예정 · ' + state.nextCheck));
    if (state.enabled) panel.append(buttons(action('자동 발송 중지', () => refresh('pause'))));
    const groupActions = buttons();
    if (state.groupUrl) groupActions.append(telegramLink(state.groupId ? '다른 그룹 연결' : '텔레그램 그룹 연결', state.groupUrl));
    if (state.groupId) {
      const group = state.groupTitle + ' (' + state.groupId + ')';
      const effect = state.target === state.groupId && state.enabled
        ? '이 그룹으로 보내던 자동 발송도 중지됩니다.' : '개인 계정과 개인 발송 설정은 유지됩니다.';
      if (state.target !== state.groupId) panel.append(h('strong', { text: '연결된 그룹 · ' + group }));
      groupActions.append(action('그룹 연결 해제', () => confirmChange(
        'SMOA에서 ‘' + group + '’ 연결을 해제합니다. ' + effect + ' 봇을 그룹에서 내보내려면 텔레그램에서 직접 진행해 주세요.',
        '그룹 연결 해제하기', () => refresh('unlinkGroup', { target: state.groupId }))));
    }
    if (groupActions.childElementCount) panel.append(groupActions);
    if (state.groupUrl) {
      panel.append(hint('연동한 계정으로 그룹을 선택하고 봇을 일반 멤버로 추가하세요. 새 그룹을 연결하면 자동 발송이 꺼집니다.'));
    } else panel.append(hint('그룹 발송은 BotFather에서 그룹 참여를 허용한 봇으로 등록해 주세요.'));
    const options = [{ id: state.userId, title: '내 텔레그램' }];
    if (state.groupId) options.push({ id: state.groupId, title: state.groupTitle });
    const list = h('select', {}, options.map(item => h('option', { value: item.id, text: `${item.title} (${item.id})` })));
    list.value = state.target || state.groupId || state.userId;
    const time = h('input', { type: 'time', value: state.sendTime, step: 60, required: true });
    const limit = h('input', { type: 'number', min: 0, max: 2147483647, step: 1, inputmode: 'numeric',
      value: state.commentLimit, required: true });
    const submit = action(state.enabled ? '발송 설정 변경' : '자동 발송 설정', () => {
      const target = options.find(item => item.id === list.value);
      if (!target || !time.reportValidity() || !limit.reportValidity()) return;
      const commentLimit = limit.valueAsNumber;
      const draw = commentLimit === 0 ? '랜덤 사후는 제외합니다.' : '랜덤 사후는 최대 ' + commentLimit + '명입니다.';
      const sendTime = time.value;
      const when = state.processedToday ? ' 오늘은 이미 발송을 시도해 내일부터 적용됩니다.' : '';
      confirmChange(`${state.name}이 매일 ${sendTime}(한국 시간)에 ‘${target.title}’ (${target.id})에 이름과 사후 내용이 포함된 종합 현황을 보냅니다. ${draw}${when}`,
        state.enabled ? '변경 저장' : '자동 발송 켜기', () => refresh('enable', { target: target.id, sendTime, commentLimit }));
    }, 'primary');
    const mark = () => {
      submit.disabled = !time.validity.valid || !limit.validity.valid || Boolean(state.enabled
        && state.target === list.value && time.value === state.sendTime && limit.valueAsNumber === state.commentLimit);
    };
    const setTime = value => { time.value = value; mark(); };
    const soon = action('2분 뒤', () => {
      const testTime = new Date(Date.now() + 120000);
      setTime(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23' }).format(testTime));
    }, 'small');
    list.addEventListener('change', mark);
    limit.addEventListener('input', () => {
      mark();
      preview(limit.validity.valid ? limit.valueAsNumber : null, 220);
    });
    time.addEventListener('input', mark);
    time.addEventListener('change', mark);
    mark();
    panel.append(field('발송할 대화방', list),
      h('div', { class: 'tg-schedule' },
        field('매일 발송 시간 (한국 시간)', time),
        field('랜덤 사후 최대 인원', limit)),
      buttons(soon, action('기본값 23:29', () => setTime('23:29'), 'small')),
      hint('최대 인원을 0으로 설정하면 랜덤 사후를 제외합니다. 사후가 없는 날은 발송하지 않습니다.'),
      hint('‘2분 뒤’는 매일 발송 시간을 바꿉니다. 한 번만 보내려면 테스트 발송을 이용하세요.'));
    if (state.processedToday) panel.append(hint('오늘은 이미 발송을 시도했습니다. 시간을 바꿔도 다음 발송은 내일입니다.'));
    panel.append(buttons(submit));
  }

  refresh();
}
