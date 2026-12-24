import { clear, h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';
import { createResultColors } from './calling-result-colors.js';
import { showCallingPopover } from './calling-popover.js';

const BASE = '/api/programs/callingSheetNotion/notion/result-options';
const normalize = value => typeof value === 'string' ? value.trim() : '';
const unique = values => [...new Set((Array.isArray(values) ? values : []).map(normalize).filter(value => value && value.length <= 100))];
let nextId = 0;

// 기존 결과는 현재값과 필터에서만 보인다. 새 선택지는 공통코드 관리(CA02)에서만 변경한다.
export async function createResultOptions({ api, codes, base = BASE, colors, root, host, signal }) {
  const response = codes == null ? await api.get(base) : null;
  const options = unique(codes ?? response.options);
  if (!options.length) throw Error('콜링 결과 공통코드를 불러오지 못했습니다. 다시 조회해 주세요.');
  const shared = colors ?? response?.resultColors;
  return { list: () => [...options], codesOnly: true, writable: false,
    colors:shared ? createResultColors({api,base,colors:shared,options,root,host,signal}) : null };
}

export function fixedResultSelect(store, value = '', label = '콜링 결과', required = false) {
  const options = store.list();
  const control = select([['', '결과 선택'], ...options.map(text => [text, text])], value,
    { required, 'aria-label': label });
  if (value && !options.includes(value)) {
    control.append(h('option', { value, text: value, disabled: true, hidden: true }));
    control.value = value;
  }
  return { element: control, control, get value() { return control.value; },
    set value(next) { control.value = next; }, focus: () => control.focus() };
}

/** A visible select button and a native value input share existing form validation/draft handling. */
export function createResultSelect({ root, store, value = '', label = '콜링 결과', required = false,
  disabled = false, gridCell = false, onChange = () => {}, colorOf = notionColor,
  searchPlaceholder = '옵션 검색' }) {
  let current = normalize(value), dialog;
  const tag = text => store.colors?.tag(text) || h('span', { class:'calling-notion-tag ' + colorOf(text), text });
  const listId = 'calling-result-options-' + ++nextId;
  // A native select keeps required validation and existing form/input hooks intact.
  const native = h('select', { class: 'calling-result-native-value', required, disabled, tabindex: -1,
    'aria-hidden': 'true', 'aria-label': label });
  const button = h('button', { type: 'button', class: 'calling-result-select' + (gridCell ? ' calling-result-grid-select' : ''), role: 'combobox',
    disabled, 'aria-label': label, 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
    'aria-controls': listId, 'aria-required': required ? 'true' : null });
  function paint() {
    // The native value control is never opened. It only needs the blank/current
    // options for form serialization and validation, not one option per result per row.
    native.replaceChildren(h('option', { value: '', text: '' }),
      ...(current ? [h('option', { value: current, text: current })] : []));
    native.value = current;
    if (!gridCell) button.title = current || label;
    button.setAttribute('aria-invalid', String(required && !current));
    button.setAttribute('aria-label', label + (current ? ' · ' + current : ' · 선택 안 됨'));
    clear(button);
    if (current) button.append(tag(current));
    if (!gridCell) button.append(icon('down'));
  }
  const element = h('span', { class: 'calling-result-control' + (gridCell ? ' calling-result-grid-control' : '') }, native, button);
  function choose(next, notify = true) {
    current = normalize(next); paint();
    if (notify) {
      native.dispatchEvent(new Event('input', { bubbles: true }));
      native.dispatchEvent(new Event('change', { bubbles: true }));
      onChange(current);
    }
  }
  native.addEventListener('invalid', event => { event.preventDefault(); button.focus(); open(); });
  native.addEventListener('focus', () => button.focus());
  function open() {
    if (native.disabled || button.disabled || dialog?.open) return;
    const pick = text => {
      if (text !== current) choose(text);
      menu.close();
    };
    const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off',
      placeholder: searchPlaceholder, 'aria-label': label + ' 옵션 검색' });
    const list = h('div', { id: listId, role: 'listbox', class: 'calling-result-option-list', 'aria-label': label + ' 옵션' });
    const feedback = h('p', { class: 'calling-result-feedback muted', role: 'status' });
    const close = () => menu.close();
    const remove = h('button', { type: 'button', class: 'calling-result-clear', text: '선택 해제',
      hidden: required || !current, onclick: () => pick('') });
    const dismiss = h('button', { type: 'button', class: 'calling-result-dismiss', 'aria-label': '닫기', onclick: close }, icon('close'));
    const menu = h('dialog', { class: 'calling-result-menu calling-result-menu-compact', 'aria-label': label + ' 선택' },
      h('div', { class: 'calling-result-search-row' }, search, dismiss), list, feedback, remove);
    dialog = menu;
    const buttons = () => [...list.querySelectorAll('[role="option"]')];
    function draw() {
      const term = search.value.trim(), lowered = term.toLocaleLowerCase();
      const available = store.codesOnly ? store.list() : unique([...store.list(), current]);
      const filtered = available.filter(text => text.toLocaleLowerCase().includes(lowered));
      clear(list);
      for (const text of filtered) {
        const option = h('button', { type: 'button', role: 'option', tabindex: -1,
          class: 'calling-result-option', 'aria-selected': String(current === text),
          onclick: () => pick(text) },
        tag(text), current === text ? icon('check') : null);
        option.addEventListener('keydown', event => {
          const entries = buttons(), index = entries.indexOf(option);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); entries[(index + (event.key === 'ArrowDown' ? 1 : entries.length - 1)) % entries.length]?.focus();
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault(); entries[event.key === 'Home' ? 0 : entries.length - 1]?.focus();
          }
        });
        if (store.colors) {
          const change = h('button',{ type:'button',class:'calling-result-more',text:'⋯',
            'aria-label':text+' 색상 변경',title:'색상 변경','aria-haspopup':'dialog',
            onclick:event=>store.colors.open(event.currentTarget,text) });
          list.append(h('div',{class:'calling-result-pair'},option,change));
        } else list.append(option);
      }
      feedback.textContent = filtered.length ? '' : '일치하는 옵션이 없습니다.';
    }
    search.addEventListener('input', draw);
    search.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); buttons()[0]?.focus(); }
      if (event.key === 'ArrowUp') { event.preventDefault(); buttons().at(-1)?.focus(); }
      if (event.key === 'Enter') { event.preventDefault(); buttons()[0]?.click(); }
    });
    menu.addEventListener('click', event => {
      if (event.target !== menu) return;
      const box = menu.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    });
    menu.addEventListener('close', () => {
      menu.remove();
      button.setAttribute('aria-expanded', 'false'); if (button.isConnected) button.focus({ preventScroll: true });
    }, { once: true });
    root.append(menu); draw(); button.setAttribute('aria-expanded', 'true');
    showCallingPopover(menu, gridCell ? button.closest('td') || button : button);
    search.focus({ preventScroll: true });
  }
  button.addEventListener('click', open);
  button.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); open(); }
  });
  paint();
  return {
    element, control: native, button, open,
    get value() { return current; }, set value(next) { choose(next, false); },
    focus: () => button.focus(),
    setDisabled(value) { native.disabled = button.disabled = value === true; },
  };
}
