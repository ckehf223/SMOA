import { h, select } from './ui.js';
import { attachHeaderGrid } from './header-grid.js';
import { pinnedGridRow } from './grid-sort.js';
import { programPreferenceRoute } from './app-route.js';

export const TABLE_PAGE_SIZES = Object.freeze([10, 25, 50, 100]);

const STORAGE_PREFIX = 'smoa.table.page-size.';
const TABLES = '.table-wrap > table, .table-scroll > table, .calling-sheet-scroll > table';
const PAGE_HIDDEN = 'data-table-page-hidden';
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

// Keep space while an async list is loading, then restore the document and any
// surrounding scroll panels. onPage must return its loading promise.
async function changeTablePage(nav, onPage, target) {
  if (nav.getAttribute('aria-busy') === 'true') return;
  const parent = nav.parentElement;
  if (!parent) return;
  nav.setAttribute('aria-busy', 'true');
  try { await preserveScrollPosition(parent, () => onPage(target), nav); }
  finally { nav.removeAttribute('aria-busy'); }
}

/** Preserve the surrounding view while a table is saved, refreshed or paged. */
export async function preserveScrollPosition(parent, operation, interaction = parent) {
  const position = { x: window.scrollX, y: window.scrollY };
  const ancestors = [];
  for (let node = parent; node && node !== document.body; node = node.parentElement) {
    ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  const holds = [...new Set([parent, document.body])].map(node => ({ node,
    value: node.style.getPropertyValue('min-height'), priority: node.style.getPropertyPriority('min-height') }));
  for (const {node} of holds) node.style.setProperty('min-height', node.getBoundingClientRect().height + 'px');
  let interrupted = false;
  const cancel = () => { interrupted = true; };
  const pointer = event => { if (!interaction.contains(event.target)) cancel(); };
  const keys = event => { if (['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)) cancel(); };
  window.addEventListener('wheel', cancel, {passive:true});
  window.addEventListener('touchstart', cancel, {passive:true});
  window.addEventListener('keydown', keys);
  window.addEventListener('pointerdown', pointer);
  try {
    await operation();
    // Allow table observers and responsive column sizing to finish first.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  } finally {
    for (const {node,value,priority} of holds) {
      if (value) node.style.setProperty('min-height', value, priority);
      else node.style.removeProperty('min-height');
    }
    if (!interrupted && (parent.isConnected || ancestors.some(({node}) => node.isConnected))) {
      for (const {node,top,left} of ancestors.reverse()) if (node.isConnected) node.scrollTo({top,left,behavior:'instant'});
      window.scrollTo({left:position.x, top:position.y, behavior:'instant'});
    }
    window.removeEventListener('wheel', cancel);
    window.removeEventListener('touchstart', cancel);
    window.removeEventListener('keydown', keys);
    window.removeEventListener('pointerdown', pointer);
  }
}

/** Page numbers are one-based. Async callbacks return the complete load promise. */
export function tablePagination({ page, pages, onPage, label = '표 페이지 이동', controls }) {
  const nav = h('nav', { class: 'table-view-pagination', 'aria-label': label, hidden: pages < 2 });
  if (pages < 2) return nav;
  function button(target, text, name, extra = false) {
    const current = text === String(page) && target === page;
    return h('button', { type: 'button', class: 'btn small' + (extra ? ' table-page-extra' : ''), text,
      'aria-label': name, 'aria-controls': controls, 'aria-current': current ? 'page' : null,
      disabled: target < 1 || target > pages, onclick: () => { if (target !== page) void changeTablePage(nav, onPage, target); } });
  }
  const number = (target, extra = false) => button(target, String(target), target + '페이지', extra);
  const gap = () => h('span', { class: 'table-page-extra table-page-gap', 'aria-hidden': 'true', text: '…' });
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  const last = Math.min(pages, first + 4);
  nav.append(button(page - 1, '‹', '이전 페이지'));
  if (first > 1) nav.append(number(1, true));
  if (first === 3) nav.append(number(2, true));
  if (first > 3) nav.append(gap());
  for (let n = first; n <= last; n++) nav.append(number(n));
  if (last < pages - 2) nav.append(gap());
  if (last === pages - 2) nav.append(number(pages - 1, true));
  if (last < pages) nav.append(number(pages, true));
  nav.append(button(page + 1, '›', '다음 페이지'));
  return nav;
}

function tableTitle(table, viewport) {
  const own = table.caption?.textContent || table.getAttribute('aria-label') || viewport.getAttribute('aria-label');
  const section = viewport.closest('section, article, dialog');
  const heading = section?.querySelector(':scope > :is(h1, h2, h3, h4), :scope > header :is(h1, h2, h3, h4)');
  return (own || heading?.textContent || '자료 표').trim();
}

function tableHeading(table, viewport) {
  const section=viewport.closest('section, article, dialog');
  if(!section||section.querySelectorAll(TABLES).length!==1)return null;
  return section.querySelector(':scope > :is(h2,h3,h4), :scope > header :is(h2,h3,h4), :scope > .calling-report-head :is(h2,h3,h4)');
}

function preferenceKey(table, viewport, title) {
  if (viewport.dataset.tableKey) return viewport.dataset.tableKey;
  const route = programPreferenceRoute();
  const heading = title.replace(/\d+/g, '#');
  const visibleColumns = [...table.tHead?.rows || []].map((row) =>
    [...row.cells].map((cell) => cell.textContent.trim()).join('|')).join('/');
  function keyFor(columns) {
    let hash = 0;
    for (const character of heading + ':' + viewport.className + ':' + columns.replace(/\d+/g, '#')) {
      hash = (Math.imul(31, hash) + character.codePointAt(0)) | 0;
    }
    return route + '/' + (hash >>> 0).toString(36);
  }
  const original = table.dataset.originalColumns;
  if (!original || original === visibleColumns) return keyFor(visibleColumns);
  const key = keyFor(original);
  // Older versions keyed this preference by the visible column order.
  try {
    const previous = localStorage.getItem(STORAGE_PREFIX + keyFor(visibleColumns));
    if (previous !== null && localStorage.getItem(STORAGE_PREFIX + key) === null)
      localStorage.setItem(STORAGE_PREFIX + key, previous);
  } catch {}
  return key;
}

function rowGroups(table) {
  return [...table.tBodies].map((body) => {
    const data = [], pinned = [], headings = [];
    for (const row of body.rows) {
      if (row.classList.contains('member-history-subtotal')) headings.push(row);
      else if (pinnedGridRow(row)) pinned.push(row);
      else data.push(row);
    }
    return { data, pinned, headings };
  });
}

function buildControls(table, viewport, title, key) {
  let page = 0;
  let size = readTablePageSize(key);
  let groups = [], rows = [];
  const count = h('span', { class: 'table-view-count table-title-count', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const heading=tableHeading(table,viewport);
  const titleGroup=h('div',{class:'table-section-title'},h('strong',{text:title}),count);
  if(heading){heading.classList.add('table-section-title');heading.append(count);}
  const sets = tablePageSizeSelect(key, size, (next) => {
    size = next;
    page = 0;
    draw(true);
  });
  sets.querySelector('select').setAttribute('aria-controls', viewport.id);
  let pager;
  let lastPage, lastPageCount;
  const toolbar = h('div', { class: 'table-view-controls', role: 'group', 'aria-label': title + ' 표시 설정' },
    heading?null:titleGroup, h('div', { class: 'table-view-actions' }, sets));

  function draw(resetScroll) {
    const paging = rows.length > TABLE_PAGE_SIZES[0] && !rows.some((row) =>
      [...row.cells].some((cell) => cell.rowSpan !== 1));
    toolbar.hidden = !!heading&&!paging;
    sets.hidden=!paging;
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
    const pageCount = paging ? pages : 0;
    if (lastPage !== page || lastPageCount !== pageCount) {
      const focus = pager?.contains(document.activeElement);
      const replacement = tablePagination({ page: page + 1, pages: pageCount, controls: viewport.id,
        label: title + ' 페이지 이동', onPage: (target) => { page = target - 1; draw(true); } });
      pager?.replaceWith(replacement);
      pager = replacement;
      if (focus) pager.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
      lastPage = page;
      lastPageCount = pageCount;
    }
    const countLabel = `${rows.length.toLocaleString('ko-KR')}건`;
    if (count.textContent !== countLabel) count.textContent = countLabel;
    count.setAttribute('aria-label',countLabel+(paging?` · ${start+1}–${end}번째 표시`:''));
    if(heading&&!heading.contains(count))heading.append(count);
    if (resetScroll) viewport.scrollTop = 0;
  }

  function update() {
    groups = rowGroups(table);
    const updated = groups.flatMap((group) => group.data);
    const reordered = rows.length && (rows.length !== updated.length || rows.some((row, i) => row !== updated[i]));
    rows = updated;
    if (reordered) page = 0;
    draw(reordered);
    // A report can opt into a shared heading row; other toolbars stay beside the scroll element.
    if (toolbar.hidden && !toolbar.isConnected) return;
    const controlsHost = viewport.closest('section, article, dialog')?.querySelector(':scope > [data-table-controls-host]');
    if (controlsHost) {
      if (toolbar.parentElement !== controlsHost) controlsHost.append(toolbar);
    } else if (toolbar.nextElementSibling !== viewport) viewport.before(toolbar);
    if (viewport.nextElementSibling !== pager) viewport.after(pager);
  }
  function remove() {
    toolbar.remove();
    count.remove();
    pager?.remove();
    for (const row of table.querySelectorAll('tr[' + PAGE_HIDDEN + ']')) row.removeAttribute(PAGE_HIDDEN);
  }
  return { viewport, update, remove };
}

/** Share sizing and scrolling across mounted programs, including their asynchronous detail dialogs. */
export function installTableViewports(root = document.body) {
  const tables = new WeakMap();
  const grids = new WeakMap();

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
    if (!table.tHead?.rows.length) return;
    let grid = grids.get(table);
    if (grid) grid.refresh();
    else {
      const key = preferenceKey(table, viewport, title);
      grid = { ...attachHeaderGrid(table, key), key };
      grids.set(table, grid);
      // Old report page sizes could be keyed by the user's reordered column names.
      if (table.dataset.originalColumns) preferenceKey(table, viewport, title);
    }
    if (viewport.closest('[data-table-paging="external"]')) {
      tables.get(table)?.remove();
      tables.delete(table);
      return;
    }
    if (!tables.has(table)) tables.set(table, buildControls(table, viewport, title, grid.key));
    tables.get(table).update();
  }

  function collect(node, found, selector = TABLES) {
    if (!(node instanceof Element)) return;
    if (node.matches(selector)) found.add(node);
    if (node.firstElementChild) node.querySelectorAll(selector).forEach((table) => found.add(table));
  }

  const initial = new Set();
  collect(root, initial);
  initial.forEach(refresh);
  const observer = new MutationObserver((changes) => {
    const found = new Set(), removed = new Set();
    for (const change of changes) {
      const target = change.target;
      if (target instanceof Element && target.matches('thead, tbody, tfoot, tr, table')) {
        const table = target.closest(TABLES);
        if (table) found.add(table);
      }
      for (const node of change.addedNodes) collect(node, found);
      for (const node of change.removedNodes) collect(node, removed, 'table');
    }
    for (const table of removed) {
      if (!root.contains(table)) grids.get(table)?.suspend();
      const state = tables.get(table);
      if (state && (!root.contains(table) || state.viewport !== table.parentElement)) {
        state.remove();
        tables.delete(table);
      }
    }
    found.forEach(refresh);
  });
  observer.observe(root, { childList: true, subtree: true });
}
