import { h, select } from './ui.js';

export const TABLE_PAGE_SIZES = Object.freeze([10, 25, 50, 100]);

const STORAGE_PREFIX = 'smoa.table.page-size.';
const TABLES = '.table-wrap > table, .table-scroll > table, .calling-sheet-scroll > table';
const PAGE_HIDDEN = 'data-table-page-hidden';
const TOTAL_ROW = /^(합계|총계|전체 합계|조회 합계|조회 범위 합계|구역 소계|소계)$/;
let nextViewportId = 0;

export function readTablePageSize(key, fallback = 25, allowedSizes = TABLE_PAGE_SIZES) {
  let saved;
  try { saved = Number(localStorage.getItem(STORAGE_PREFIX + key)); } catch {}
  return allowedSizes.includes(saved) ? saved : allowedSizes.includes(fallback) ? fallback : allowedSizes[0];
}

export function tablePageSizeSelect(key, size, onChange, allowedSizes = TABLE_PAGE_SIZES) {
  const field = select(allowedSizes.map((value) => [value, `${value}행`]), size);
  field.addEventListener('change', () => {
    const next = Number(field.value);
    if (!allowedSizes.includes(next)) return;
    try { localStorage.setItem(STORAGE_PREFIX + key, String(next)); } catch {}
    onChange(next);
  });
  return h('label', { class: 'table-page-size' }, h('span', { text: '표시 행 수' }), field);
}

function tableTitle(table, viewport) {
  const own = table.caption?.textContent || table.getAttribute('aria-label') || viewport.getAttribute('aria-label');
  const section = viewport.closest('section, article, dialog');
  const heading = section?.querySelector(':scope > :is(h1, h2, h3, h4), :scope > header :is(h1, h2, h3, h4)');
  return (own || heading?.textContent || '자료 표').trim();
}

function preferenceKey(table, viewport, title) {
  if (viewport.dataset.tableKey) return viewport.dataset.tableKey;
  const route = location.hash.split('?')[0];
  const heading = title.replace(/\d+/g, '#');
  const shape = [...table.tHead?.rows || []].map((row) => [...row.cells].map((cell) =>
    cell.textContent.replace(/\d+/g, '#').trim()).join('|')).join('/');
  let hash = 0;
  for (const character of heading + ':' + viewport.className + ':' + shape) {
    hash = (Math.imul(31, hash) + character.codePointAt(0)) | 0;
  }
  return route + '/' + (hash >>> 0).toString(36);
}

function rowGroups(table) {
  return [...table.tBodies].map((body) => {
    const data = [], pinned = [], headings = [];
    for (const row of body.rows) {
      const [first] = row.cells;
      if (row.classList.contains('member-history-subtotal')) headings.push(row);
      else if (first && (TOTAL_ROW.test(first.textContent.trim()) ||
          row.cells.length === 1 && (first.colSpan > 1 || first.classList.contains('muted')))) pinned.push(row);
      else data.push(row);
    }
    return { data, pinned, headings };
  });
}

function buildControls(table, viewport, title, key) {
  let page = 0;
  let size = readTablePageSize(key);
  let groups = [], rows = [];
  const count = h('span', { class: 'table-view-count', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const sets = tablePageSizeSelect(key, size, (next) => {
    size = next;
    page = 0;
    draw(true);
  });
  sets.querySelector('select').setAttribute('aria-controls', viewport.id);
  const step = (direction, text, name) => h('button', { type: 'button', class: 'btn small', text,
    'aria-label': name, 'aria-controls': viewport.id, onclick: (event) => {
      page += direction;
      draw(true);
      if (event.currentTarget.disabled) (direction < 0 ? next : previous).focus({ preventScroll: true });
    } });
  const previous = step(-1, '이전', '표 이전 페이지');
  const next = step(1, '다음', '표 다음 페이지');
  const pager = h('div', { class: 'table-view-pagination' }, previous, next);
  const toolbar = h('div', { class: 'table-view-controls', role: 'group', 'aria-label': title + ' 표시 설정' },
    count, h('div', { class: 'table-view-actions' }, sets, pager));

  function draw(resetScroll) {
    const paging = rows.length > TABLE_PAGE_SIZES[0] && !rows.some((row) =>
      [...row.cells].some((cell) => cell.rowSpan !== 1));
    toolbar.hidden = !paging;
    const pages = Math.max(1, Math.ceil(rows.length / size));
    page = Math.min(Math.max(0, page), pages - 1);
    const start = page * size;
    const end = Math.min(start + size, rows.length);
    const visible = new Set(paging ? rows.slice(start, end) : rows);
    for (const group of groups) {
      for (const row of group.data) row.toggleAttribute(PAGE_HIDDEN, !visible.has(row));
      for (const row of group.pinned) row.removeAttribute(PAGE_HIDDEN);
      for (const row of group.headings) row.toggleAttribute(PAGE_HIDDEN, !group.data.some((item) => visible.has(item)));
    }
    if (!paging) return;
    const countLabel = `전체 ${rows.length.toLocaleString('ko-KR')}행 · ${(start + 1).toLocaleString('ko-KR')}–${end.toLocaleString('ko-KR')}행`;
    if (count.textContent !== countLabel) count.textContent = countLabel;
    pager.hidden = pages < 2;
    previous.disabled = page === 0;
    next.disabled = page >= pages - 1;
    if (resetScroll) viewport.scrollTop = 0;
  }

  return () => {
    groups = rowGroups(table);
    const updated = groups.flatMap((group) => group.data);
    const reordered = rows.length && (rows.length !== updated.length || rows.some((row, i) => row !== updated[i]));
    rows = updated;
    if (reordered) page = 0;
    draw(reordered);
    // Insert beside the existing scroll element so the calling module retains its layout and row references.
    if (toolbar.hidden && !toolbar.isConnected) return;
    if (toolbar.nextElementSibling !== viewport) viewport.before(toolbar);
  };
}

/** Share sizing and scrolling across mounted programs, including their asynchronous detail dialogs. */
export function installTableViewports(root = document.body) {
  const tables = new WeakMap();

  function refresh(table) {
    if (!root.contains(table) || !table.matches(TABLES)) return;
    const viewport = table.parentElement;
    if (!viewport.id) viewport.id = 'table-viewport-' + ++nextViewportId;
    viewport.classList.add('table-scroll-viewport');
    const title = tableTitle(table, viewport);
    if (!viewport.hasAttribute('tabindex')) viewport.tabIndex = 0;
    if (!viewport.hasAttribute('role')) viewport.setAttribute('role', 'region');
    if (!viewport.hasAttribute('aria-label') && !viewport.hasAttribute('aria-labelledby')) {
      viewport.setAttribute('aria-label', title);
    }
    if (viewport.closest('[data-table-paging="external"]')) return;
    let update = tables.get(table);
    if (!update) {
      update = buildControls(table, viewport, title, preferenceKey(table, viewport, title));
      tables.set(table, update);
    }
    update();
  }

  function collect(node, found) {
    if (!(node instanceof Element)) return;
    if (node.matches(TABLES)) found.add(node);
    if (node.firstElementChild) node.querySelectorAll(TABLES).forEach((table) => found.add(table));
  }

  const initial = new Set();
  collect(root, initial);
  initial.forEach(refresh);
  const observer = new MutationObserver((changes) => {
    const found = new Set();
    for (const change of changes) {
      const target = change.target;
      if (target instanceof Element && target.matches('tbody, table')) {
        const table = target.closest(TABLES);
        if (table) found.add(table);
      }
      for (const node of change.addedNodes) collect(node, found);
    }
    found.forEach(refresh);
  });
  observer.observe(root, { childList: true, subtree: true });
}
