import { clear, errorMessage, h } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { notionColor } from './calling-notion-views.js';

const BASE = '/api/programs/callingSheet/notion/result-options';
const normalize = value => typeof value === 'string' ? value.trim() : '';
const unique = values => [...new Set((Array.isArray(values) ? values : []).map(normalize).filter(value => value && value.length <= 100))];
let nextId = 0;

/** Server options are shared. Existing row labels are display-only until explicitly added. */
export async function createResultOptions({ api, initial = [] }) {
  const legacy = unique(initial);
  let options = [], revision, writable = false, queue = Promise.resolve();
  function accept(result) {
    if (!result || typeof result.revision !== 'string' || !Array.isArray(result.options))
      throw Error('콜링 결과 옵션을 불러오지 못했습니다. 다시 조회해 주세요.');
    options = unique(result.options);
    revision = result.revision;
    writable = result.writable === true;
  }
  async function refresh() { accept(await api.get(BASE)); }
  async function persist(value) {
    if (!value || value.length > 100) throw Error('옵션 이름을 1~100자로 입력하세요.');
    if (!writable) throw Error('콜링 결과 옵션을 추가할 권한이 없습니다.');
    if (options.includes(value)) return value;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (options.length >= 100) throw Error('콜링 결과 옵션은 최대 100개까지 추가할 수 있습니다.');
      try {
        accept(await api.put(BASE, { revision, options: [...options, value] }));
        return value;
      } catch (error) {
        if (error.status !== 409 || attempt) throw error;
        await refresh();
        if (!writable) throw Error('콜링 결과 옵션을 추가할 권한이 없습니다.');
        if (options.includes(value)) return value;
      }
    }
  }
  await refresh();
  return {
    list: () => unique([...options, ...legacy]),
    get writable() { return writable; },
    refresh,
    add(raw) {
      const value = normalize(raw);
      const operation = queue.then(() => persist(value));
      queue = operation.catch(() => {});
      return operation;
    },
  };
}

/** A visible select button and a native value input share existing form validation/draft handling. */
export function createResultSelect({ root, store, value = '', label = '콜링 결과', required = false,
  disabled = false, onChange = () => {} }) {
  let current = normalize(value), dialog;
  const listId = 'calling-result-options-' + ++nextId;
  // A native select keeps required validation and existing form/input hooks intact.
  const native = h('select', { class: 'calling-result-native-value', required, disabled, tabindex: -1,
    'aria-hidden': 'true', 'aria-label': label });
  const button = h('button', { type: 'button', class: 'calling-result-select', role: 'combobox',
    disabled, 'aria-label': label, 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
    'aria-controls': listId, 'aria-required': required ? 'true' : null });
  function paint() {
    native.replaceChildren(h('option', { value: '', text: '' }),
      ...unique([...store.list(), current]).map(text => h('option', { value: text, text })));
    native.value = current;
    button.title = current ? '콜링 결과 선택 · ' + current : '콜링 결과 선택';
    button.setAttribute('aria-invalid', String(required && !current));
    button.setAttribute('aria-label', label + (current ? ' · ' + current : ' · 선택 안 됨'));
    clear(button).append(h('span', { class: current ? 'calling-notion-tag ' + notionColor(current) : 'calling-result-placeholder',
      text: current || '결과 선택' }), icon('down'));
  }
  const element = h('span', { class: 'calling-result-control' }, native, button);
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
    let busy = false, menu;
    const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off',
      placeholder: '옵션 검색 또는 추가', 'aria-label': label + ' 옵션 검색' });
    const list = h('div', { id: listId, role: 'listbox', class: 'calling-result-option-list', 'aria-label': label + ' 옵션' });
    const feedback = h('p', { class: 'calling-result-feedback muted', role: 'status' });
    const add = h('button', { type: 'button', class: 'calling-result-add', hidden: true });
    const close = () => menu.close();
    const remove = h('button', { type: 'button', class: 'calling-result-clear', text: '선택 해제',
      hidden: required, onclick: () => { choose(''); close(); } });
    const dismiss = h('button', { type: 'button', class: 'calling-result-dismiss', 'aria-label': '닫기', onclick: close }, icon('close'));
    menu = h('dialog', { class: 'calling-result-menu', 'aria-label': label + ' 선택' },
      h('div', { class: 'calling-result-menu-heading' }, h('strong', { text: label }), dismiss),
      search, list, feedback, add, remove);
    dialog = menu;
    const buttons = () => [...list.querySelectorAll('[role="option"]')];
    function draw() {
      const term = search.value.trim(), lowered = term.toLocaleLowerCase();
      const available = unique([...store.list(), current]);
      const filtered = available.filter(text => text.toLocaleLowerCase().includes(lowered));
      clear(list);
      for (const text of filtered) {
        const option = h('button', { type: 'button', role: 'option', tabindex: -1,
          class: 'calling-result-option', 'aria-selected': String(current === text), disabled: busy,
          onclick: () => { choose(text); close(); } },
        h('span', { class: 'calling-notion-tag ' + notionColor(text), text }), current === text ? icon('check') : null);
        option.addEventListener('keydown', event => {
          const entries = buttons(), index = entries.indexOf(option);
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); entries[(index + (event.key === 'ArrowDown' ? 1 : entries.length - 1)) % entries.length]?.focus();
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault(); entries[event.key === 'Home' ? 0 : entries.length - 1]?.focus();
          }
        });
        list.append(option);
      }
      add.hidden = !store.writable || !term || available.includes(term);
      add.disabled = busy;
      add.textContent = '+ “' + term + '” 옵션 추가';
      feedback.textContent = filtered.length ? '' : '일치하는 옵션이 없습니다.';
    }
    add.addEventListener('click', async () => {
      if (busy || add.hidden) return;
      const text = search.value.trim();
      busy = true; search.disabled = true; remove.disabled = true;
      menu.setAttribute('aria-busy', 'true'); draw(); feedback.textContent = '옵션을 저장하고 있습니다.';
      try {
        await store.add(text);
        if (menu.open && menu.isConnected) { choose(text); close(); }
      } catch (error) {
        if (menu.open && menu.isConnected) feedback.textContent = errorMessage(error);
      } finally {
        busy = false; search.disabled = false; remove.disabled = false;
        menu.removeAttribute('aria-busy');
        if (menu.open && menu.isConnected) {
          const failure = feedback.textContent;
          draw(); feedback.textContent = failure; search.focus();
        }
      }
    });
    search.addEventListener('input', draw);
    search.addEventListener('keydown', event => {
      if (event.isComposing || busy) return;
      if (event.key === 'ArrowDown') { event.preventDefault(); buttons()[0]?.focus(); }
      if (event.key === 'ArrowUp') { event.preventDefault(); buttons().at(-1)?.focus(); }
      if (event.key === 'Enter') { event.preventDefault(); buttons()[0]?.click(); }
    });
    const position = () => {
      const anchor = button.getBoundingClientRect(), box = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(anchor.bottom + 4, innerHeight - box.height - 8)) + 'px';
    };
    menu.addEventListener('click', event => {
      if (event.target !== menu) return;
      const box = menu.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    });
    menu.addEventListener('close', () => {
      observer.disconnect(); window.removeEventListener('resize', position); menu.remove();
      button.setAttribute('aria-expanded', 'false'); if (button.isConnected) button.focus({ preventScroll: true });
    }, { once: true });
    const observer = new ResizeObserver(position);
    root.append(menu); draw(); button.setAttribute('aria-expanded', 'true'); menu.showModal(); position();
    observer.observe(menu);
    window.addEventListener('resize', position); search.focus({ preventScroll: true });
  }
  button.addEventListener('click', open);
  button.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); open(); }
  });
  paint();
  return {
    element, control: native, button,
    get value() { return current; }, set value(next) { choose(next, false); },
    focus: () => button.focus(),
    setDisabled(value) { native.disabled = button.disabled = value === true; },
  };
}
