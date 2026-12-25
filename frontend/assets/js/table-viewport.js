import { h, select } from './ui.js';
import { attachHeaderGrid } from './header-grid.js';
import { pinnedGridRow } from './grid-sort.js';
import { programPreferenceRoute } from './app-route.js';
import { preserveScrollPosition } from './scroll-position.js';
export { preserveScrollPosition } from './scroll-position.js';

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
    void preserveScrollPosition(field.parentElement, () => onChange(next), field, { descendants: false });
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
  try { await preserveScrollPosition(parent, () => onPage(target), nav, { descendants: false }); }
  finally { nav.removeAttribute('aria-busy'); }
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
  return section.querySelector(':scope > :is(h2,h3,h4), :scope > :is(header,[data-table-controls-host],.calling-report-head,.table-section-title) :is(h2,h3,h4)');
}

function existingHeadingRow(viewport) {
  const section=viewport.closest('section, article, dialog');
  return section?.querySelector(':scope > :is(header,[data-table-controls-host],.calling-report-head,.calling-sheet-list-summary):has(.table-page-size)');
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
  const headingHadTitleClass=heading?.classList.contains('table-section-title');
  let headingRow,createdHeadingRow=false,headingRowHadClass=false;
  if(heading) {
    heading.classList.add('table-section-title');heading.append(count);
    const section=viewport.closest('section, article, dialog');
    headingRow=heading.closest('header,[data-table-controls-host],.calling-report-head');
    if(!headingRow || !section.contains(headingRow) || headingRow===section) {
      headingRow=h('div',{class:'table-view-heading-row'});
      heading.before(headingRow);headingRow.append(heading);createdHeadingRow=true;
    } else {
      headingRowHadClass=headingRow.classList.contains('table-view-heading-row');
      headingRow.classList.add('table-view-heading-row');
    }
  }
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
    // Keep the existing heading, count and page size together as rows change.
    if (toolbar.hidden && !toolbar.isConnected) return;
    const controlsHost = viewport.closest('section, article, dialog')?.querySelector(':scope > [data-table-controls-host]');
    const host=controlsHost||headingRow;
    if (host) {
      host.classList.add('table-view-heading-row');
      if (toolbar.parentElement !== host) host.append(toolbar);
    } else if (toolbar.nextElementSibling !== viewport) viewport.before(toolbar);
    if (viewport.nextElementSibling !== pager) viewport.after(pager);
  }
  function remove() {
    toolbar.remove();
    count.remove();
    if(heading&&!headingHadTitleClass)heading.classList.remove('table-section-title');
    if(createdHeadingRow && heading.parentElement===headingRow) {
      headingRow.before(heading);headingRow.remove();
    } else if(headingRow&&!headingRowHadClass)headingRow.classList.remove('table-view-heading-row');
    pager?.remove();
    for (const row of table.querySelectorAll('tr[' + PAGE_HIDDEN + ']')) row.removeAttribute(PAGE_HIDDEN);
  }
  return { viewport, update, remove, get page() { return page; },
    restorePage(value) {
      if (Number.isSafeInteger(value) && value > 0) { page = value; draw(false); }
    } };
}

const tables = new WeakMap();
const grids = new WeakMap();

// Restore only the generic grid's own local presentation. Server paging belongs to its module.
export function gridSnapshot(viewport) {
  const table = viewport.querySelector(':scope > table');
  const grid = grids.get(table);
  const page = tables.get(table)?.page;
  const sort = grid?.sorting.snapshot();
  if (grid && (page || sort)) return { key:grid.key, page, sort };
}

export function restoreGrid(viewport, saved) {
  const table = viewport.querySelector(':scope > table');
  const grid = grids.get(table);
  if (!grid || saved?.key !== grid.key) return;
  grid.sorting.restore(saved.sort);
  const paging = tables.get(table);
  paging?.update();
  paging?.restorePage(saved.page);
}

/** Share sizing and scrolling across mounted programs, including their asynchronous detail dialogs. */
export function installTableViewports(root = document.body) {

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
      existingHeadingRow(viewport)?.classList.add('table-view-heading-row');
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
      if (state && ((!root.contains(table) && !table.closest('[data-workspace-suspended]')) || state.viewport !== table.parentElement)) {
        state.remove();
        tables.delete(table);
      }
    }
    found.forEach(refresh);
  });
  observer.observe(root, { childList: true, subtree: true });
}
