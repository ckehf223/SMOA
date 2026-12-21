import { h, toast } from '../js/ui.js';

// 콜링 배분 문자는 로컬에서 처리한다. 만픽 메시지만 선택한 건의 삼동이 연동을 제공한다.
function saveText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copyText(text, area) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    if (!area) throw Error('copy');
    area.focus(); area.select();
    if (!document.execCommand('copy')) throw Error('copy');
  }
}
const fileName = (prefix, name, day) => `${prefix}_${String(name).replace(/[\\/:*?"<>|\s]+/g, '')}_${day}.txt`;

export function openMessageDialog(host, { title, messages, day, prefix = '콜링배분', description = '콜링자별 문자입니다. 복사해서 보내거나 텍스트 파일로 내려받으세요.', emptyText = '보낼 배분이 없습니다.' }) {
  const all = () => messages.map(m => m.text).join('\n\n\n');
  const copy = async (text, area, what) => {
    try { await copyText(text, area); toast(`${what} 복사했습니다.`, 'ok'); }
    catch { toast('복사하지 못했습니다. 글을 길게 눌러 직접 복사해 주세요.', 'error'); }
  };
  const btn = (text, onclick, cls = 'btn small') => h('button', { type: 'button', class: cls, text, onclick });
  const dialog = h('dialog', { class: 'panel cd-dialog cd-message-dialog', onclose: () => dialog.remove() },
    h('header', { class: 'cd-dialog-head' },
      h('div', {}, h('h3', { text: title }), h('small', { text: description })),
      btn('닫기', () => dialog.close(), 'btn small cd-close')),
    messages.length > 1 ? h('div', { class: 'cd-message-all' },
      btn(`${messages.length}명 모두 복사`, () => copy(all(), null, '모두')),
      btn('모두 .txt 내려받기', () => saveText(fileName(prefix, '전체', day), all()))) : null,
    messages.length ? h('div', { class: 'cd-message-list' }, messages.map(m => {
      const area = h('textarea', { class: 'cd-message-text', readonly: true, rows: Math.min(18, m.text.split('\n').length + 1), 'aria-label': `${m.name} ${prefix}` });
      area.value = m.text;
      return h('section', { class: 'cd-message' },
        h('div', { class: 'cd-message-head' }, h('strong', { text: m.name }),
          h('span', { class: 'cd-message-actions' },
            btn('복사', () => copy(m.text, area, `${m.name} 문자를`), 'btn small primary'),
            btn('.txt 내려받기', () => saveText(fileName(prefix, m.name, day), m.text)))),
        area, m.actions?.(text => { m.text = text; area.value = text; }));
    })) : h('div', { class: 'cd-empty', text: emptyText }));
  host.append(dialog);
  dialog.showModal();
  return dialog;
}
