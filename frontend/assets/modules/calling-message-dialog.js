import { errorMessage, h, toast } from '../js/ui.js';
import { koreaDay } from './calling-distribute-model.js';

// 콜링 배분 문자는 로컬에서 처리한다. 만픽 메시지만 선택한 건의 삼동이 연동을 제공한다.
async function copyText(text, area) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    if (!area) throw Error('copy');
    area.focus(); area.select();
    if (!document.execCommand('copy')) throw Error('copy');
  }
}

async function copy(text, area, what) {
  try { await copyText(text, area); toast(`${what} 복사했습니다.`, 'ok'); }
  catch { toast('복사하지 못했습니다. 글을 길게 눌러 직접 복사해 주세요.', 'error'); }
}
const btn = (text, onclick, cls = 'btn small') => h('button', { type: 'button', class: cls, text, onclick });

// 배분 목록의 기간·탭과 독립된 조회. 날짜 변경 중에는 이전 문자를 복사할 수 없게 한다.
export function openResultMessageDialog(host, callerName, load) {
  const from = h('input', { type: 'date', value: koreaDay(), required: true, 'aria-label': '콜링일' });
  const to = h('input', { type: 'date', value: from.value, required: true, 'aria-label': '콜링 종료일' });
  const end = h('span', { class: 'cd-range', hidden: true }, '–', to);
  const range = h('input', { type: 'checkbox', onchange: () => {
    end.hidden = !range.checked;
    to.value = from.value;
    refresh();
  } });
  const status = h('div', { class: 'muted', role: 'status' });
  const area = h('textarea', { class: 'cd-message-text', readonly: true, 'aria-label': '콜링 결과 문자' });
  const action = btn('복사', () => copy(area.value, area, '콜링 결과를'), 'btn small primary');
  function selectDay(offset) {
    range.checked = false;
    end.hidden = true;
    from.value = to.value = koreaDay(new Date(), offset);
    refresh();
  }
  const dialog = h('dialog', { class: 'panel cd-dialog cd-message-dialog cd-result-message',
    'aria-label': '내 콜링 문자', onclose: () => dialog.remove() },
    h('header', { class: 'cd-dialog-head' },
      h('div', {}, h('h3', { text: '내 콜링 문자' }), h('small', { text: '선택한 콜링일에 진행한 결과만 표시합니다.' })),
      btn('닫기', () => dialog.close(), 'btn small cd-close')),
    h('div', { class: 'cd-result-days' }, h('strong', { text: '콜링일' }),
      btn('오늘', () => selectDay(0)), btn('어제', () => selectDay(-1)),
      h('label', {}, range, '기간 선택')),
    h('div', { class: 'cd-result-dates' }, h('span', { class: 'cd-range' }, from), end),
    h('div', { class: 'cd-message-head' }, h('strong', { text: callerName }), action),
    status, area);
  let request = 0;
  async function refresh() {
    const token = ++request;
    const start = from.value, finish = range.checked ? to.value : start;
    action.disabled = true;
    area.value = '';
    area.hidden = true;
    if (!start || !finish || start > finish) {
      status.textContent = '콜링일을 확인해 주세요.';
      return;
    }
    status.textContent = '콜링 결과를 조회하고 있습니다.';
    try {
      const text = await load(start, finish);
      if (token !== request || !dialog.open) return;
      status.textContent = text ? '' : '선택한 콜링일에 저장된 결과가 없습니다.';
      area.value = text;
      area.rows = Math.min(18, text.split('\n').length + 1);
      area.hidden = action.disabled = !text;
    } catch (error) {
      if (token === request && dialog.open) status.textContent = errorMessage(error);
    }
  }
  for (const input of [from, to]) input.addEventListener('input', refresh);
  host.append(dialog);
  dialog.showModal();
  refresh();
}

export function openMessageDialog(host, { title, messages, prefix = '콜링배분', description = '콜링자별 문자를 복사해서 보내세요.', emptyText = '보낼 배분이 없습니다.' }) {
  const all = () => messages.map(m => m.text).join('\n\n\n');
  const dialog = h('dialog', { class: 'panel cd-dialog cd-message-dialog', onclose: () => dialog.remove() },
    h('header', { class: 'cd-dialog-head' },
      h('div', {}, h('h3', { text: title }), h('small', { text: description })),
      btn('닫기', () => dialog.close(), 'btn small cd-close')),
    messages.length > 1 ? h('div', { class: 'cd-message-all' },
      btn(`${messages.length}명 모두 복사`, () => copy(all(), null, '모두'))) : null,
    messages.length ? h('div', { class: 'cd-message-list' }, messages.map(m => {
      const area = h('textarea', { class: 'cd-message-text', readonly: true, rows: Math.min(18, m.text.split('\n').length + 1), 'aria-label': `${m.name} ${prefix}` });
      area.value = m.text;
      return h('section', { class: 'cd-message' },
        h('div', { class: 'cd-message-head' }, h('strong', { text: m.name }),
          h('span', { class: 'cd-message-actions' },
            btn('복사', () => copy(m.text, area, `${m.name} 문자를`), 'btn small primary'))),
        area, m.actions?.(text => { m.text = text; area.value = text; }));
    })) : h('div', { class: 'cd-empty', text: emptyText }));
  host.append(dialog);
  dialog.showModal();
  return dialog;
}
