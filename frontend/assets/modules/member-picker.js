import { clear, errorMessage, h, notice } from '../js/ui.js';
import { icon } from '../js/icons.js';

let nextId = 0;
const normalize = value => String(value || '').normalize('NFKC').replace(/\s/g, '').toLocaleLowerCase('ko-KR');
const collator = new Intl.Collator('ko-KR', { numeric: true });
export function useMemberPickerStyles() {
  const css = '/assets/css/member-picker.css';
  if (!document.querySelector(`link[href="${css}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: css }));
}

/** Names are searchable; organization details only distinguish people in the result list. */
export function openMemberPicker({ host = document.body, title = '인도자 선택', selected = '', current,
  emptyLabel = '전체 인도자', loadOptions, onSelect, trigger, recentIds = [], compact = false, showPopup }) {
  useMemberPickerStyles();
  const id = 'member-picker-title-' + ++nextId;
  const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off', placeholder: '이름을 입력하세요', 'aria-label': '이름 검색' });
  const status = h('p', { class: 'muted member-picker-count', role: 'status' });
  const results = h('div', { class: 'member-picker-results', role: 'group', 'aria-label': '구성원 선택 목록' });
  const dialog = h('dialog', { class: 'panel member-picker-dialog' + (compact ? ' member-picker-compact' : ''), 'aria-labelledby': id, onclose: () => {
    ++request; clearTimeout(timer); dialog.remove(); if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  } }, h('header', { class: 'member-picker-head' }, h('h3', { id, text: title }),
    h('button', { type: 'button', class: 'btn small', 'aria-label': '선택 창 닫기', onclick: () => dialog.close() }, icon('close'))), search, status, results);
  let request = 0, timer;
  function choose(row) { onSelect(row); dialog.close(); }
  function choice(row, shortcut = false) {
    return h('button', { type: 'button', class: 'btn member-picker-choice' + (shortcut ? ' small member-picker-shortcut' : ''),
      title: shortcut ? row.detail : null, 'data-member-id': String(row.id), 'aria-pressed': String(String(row.id) === String(selected)),
      // 검색칸이 포커스를 잃으면 한글 조합이 끝나면서 클릭할 행이 사라질 수 있다.
      // 검색칸에 포커스를 유지하고, 실제 선택은 click에서만 처리한다.
      onmousedown: event => { if (event.button === 0 && document.activeElement === search) event.preventDefault(); },
      onclick: () => choose(row) }, h('span', {}, h('strong', { text: row.name }), !shortcut && row.detail ? h('small', { text: row.detail }) : null),
    !shortcut && String(row.id) === String(selected) ? icon('check') : null);
  }
  async function load() {
    const token = ++request;
    status.textContent = '명부를 불러오는 중입니다.';
    results.setAttribute('aria-busy', 'true');
    clear(results);
    try {
      const rows = await loadOptions(search.value.trim());
      if (token !== request || !dialog.open || !dialog.isConnected) return;
      const values = [...new Map(rows.map(row => [String(row.id), { ...row, id: String(row.id) }])).values()];
      if (current?.id && !values.some(row => row.id === String(current.id))) values.unshift({ ...current, id: String(current.id) });
      const term = normalize(search.value);
      const found = values.filter(row => normalize(row.name).includes(term)).sort((a, b) =>
        collator.compare(a.group || '', b.group || '') || collator.compare(a.name, b.name) || collator.compare(a.id, b.id));
      status.textContent = `${found.length.toLocaleString('ko-KR')}명` + (rows.length >= 500 ? ' · 이름을 입력해 범위를 좁혀 주세요.' : '');
      if (emptyLabel) results.append(choice({ id: '', name: emptyLabel }));
      if (!term && recentIds.length) {
        const recent = recentIds.map(id => rows.find(row => String(row.id) === String(id))).filter(Boolean).slice(0, 5);
        if (recent.length) results.append(h('section', { class: 'member-picker-recent' },
          h('h4', { text: '최근 배정한 담당자' }), h('div', {}, recent.map(row => choice(row, true)))));
      }
      let group, section;
      for (const row of found) {
        const label = row.group || '구역 미입력';
        if (group !== label) {
          group = label;
          section = h('section', { class: 'member-picker-group' }, h('h4', { text: label }));
          results.append(section);
        }
        section.append(choice(row));
      }
      if (!found.length) results.append(h('p', { class: 'muted', text: '이름과 일치하는 구성원이 없습니다.' }));
    } catch (error) {
      if (token !== request || !dialog.open) return;
      clear(status).append(notice('error', errorMessage(error)));
      results.append(h('button', { type: 'button', class: 'btn', text: '다시 조회', onclick: () => void load() }));
    } finally { if (token === request) results.removeAttribute('aria-busy'); }
  }
  const schedule = event => {
    if (event.isComposing) return;
    ++request; clearTimeout(timer); clear(results); status.textContent = '이름을 검색하는 중입니다.';
    timer = setTimeout(() => void load(), 180);
  };
  search.addEventListener('input', schedule);
  search.addEventListener('compositionend', schedule);
  dialog.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const choices = [...results.querySelectorAll('.member-picker-choice')];
    if (event.key === 'Enter' && event.target === search) { event.preventDefault(); choices.find(b => b.dataset.memberId)?.focus(); }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !choices.length) return;
    event.preventDefault();
    const index = choices.indexOf(document.activeElement), step = event.key === 'ArrowDown' ? 1 : -1;
    choices[index < 0 ? (step > 0 ? 0 : choices.length - 1) : (index + step + choices.length) % choices.length].focus();
  });
  host.append(dialog);
  if (showPopup && trigger) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    showPopup(dialog, trigger, {maxHeight:420,placementHeight:420});
  } else dialog.showModal();
  search.focus({ preventScroll: true });
  void load();
  return dialog;
}
