import { createGridColumns, fillGridSpace } from './grid-columns.js';
import { createHeaderSort } from './grid-sort.js';
import { gridPinning } from './grid-pinning.js';

const MIN_WIDTH = 44;
const MIN_DEFAULT_WIDTH = 60;
const MAX_WIDTH = 1600;
const clamp = (width) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));

export function attachHeaderGrid(table, key) {
  const model = createGridColumns(table);
  const fill = table.hasAttribute('data-grid-fill');
  if (fill) {
    for (const [cell, ids] of model.headers) {
      if (cell.hidden && ids.length === 1) model.cols[ids[0]].hidden = true;
    }
  }
  const sorting = createHeaderSort(table, model);
  const pinnedCount = table.hasAttribute('data-grid-pin-first') ? Math.max(1, Number(table.dataset.gridPinFirst) || 1) : 0;
  const storageKey = table.dataset.reportColumnsKey || 'smoa.grid.columns.' + key;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  // Widths saved by older versions still define part of the unadjusted fit.
  const widths = new Map(), defaults = [], headings = new Map();
  const adjustments = new Map();
  let fittedWidths = [], renderedWidths = [], viewportWidth, available = 0;
  for (const [index, value] of Object.entries(saved?.widths || {})) {
    if (Number.isInteger(value) && model.cols[Number(index)]) widths.set(Number(index), clamp(value));
  }
  for (const [index, value] of Object.entries(saved?.adjustments || {})) {
    if (Number.isInteger(value) && Math.abs(value) <= MAX_WIDTH && model.cols[Number(index)]) adjustments.set(Number(index), value);
  }
  if (Array.isArray(saved?.order)) model.apply(saved.order);
  table.classList.add('smoa-grid');
  let active, suppressClick = false, observing = true, lastPinState;
  const viewport = table.parentElement;
  const collapsedBorder = getComputedStyle(table).borderCollapse === 'collapse' ? 1 : 0;
  let resizeFrame=0,needsMeasure=false;
  const observer = new ResizeObserver(entries => {
    needsMeasure ||= entries.some(entry => entry.target !== viewport);
    if(resizeFrame)return;
    resizeFrame=requestAnimationFrame(()=>{
      resizeFrame=0;
      if(!observing||!table.isConnected)return;
      const refreshSizes=needsMeasure;needsMeasure=false;
      if(refreshSizes)measure();else layout();
    });
  });

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ order: model.order,
        widths: Object.fromEntries(widths), adjustments: Object.fromEntries(adjustments) }));
    } catch {}
  }

  function layout() {
    const outerWidth = viewport.getBoundingClientRect().width;
    // Adding a horizontal scrollbar can also change the vertical scrollbar.
    // Keep the fit stable while the panel itself has the same width.
    if (outerWidth !== viewportWidth || (!adjustments.size && !active?.resizing)) {
      const style = getComputedStyle(viewport);
      // Borders can be fractional at 125%/150% display scaling; offsetWidth/clientWidth round them,
      // which made the table 1px wider than the viewport and showed a needless horizontal scrollbar.
      const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      const scrollbar = Math.max(0, viewport.offsetWidth - viewport.clientWidth - Math.round(borders));
      available = Math.max(0, outerWidth - borders - scrollbar -
        parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      viewportWidth = outerWidth;
    }
    fittedWidths = model.cols.map((_, i) => widths.get(i) ?? defaults[i] ?? MIN_DEFAULT_WIDTH);
    const preferred = fittedWidths.reduce((sum, width) => sum + width, 0);
    // Collapsed tables add their outer border to the sum of the col widths.
    fillGridSpace(fittedWidths, Math.floor(available) - preferred - collapsedBorder, widths);
    // Fit against the same baseline on all tabs, then reclaim hidden and reduced widths.
    let change = 0;
    renderedWidths = fittedWidths.map((width, i) => {
      const resized = fill && model.cols[i].hidden ? 0 :
        adjustments.has(i) ? clamp(width + adjustments.get(i)) : width;
      change += resized - width;
      return resized;
    });
    const tableWidth = Math.max(preferred, available) + change;
    if (fill) fillGridSpace(renderedWidths, Math.floor(available) - Math.floor(tableWidth), adjustments);
    model.cols.forEach((col, i) => {
      const css = renderedWidths[i] + 'px';
      if (col.style.width !== css) col.style.width = css;
    });
    table.style.width = (fill ? Math.max(available, tableWidth) : tableWidth) + 'px';
    // Leave room to read moving columns on narrow screens; the mobile card view
    // remains the default. Column identities/order stay fixed at every width.
    const configurable = table.hasAttribute('data-grid-pin-through');
    const columnKeys = new Map([...model.headers].filter(([, ids]) => ids.length === 1)
      .map(([cell, ids]) => [ids[0], cell.dataset.gridColumnKey]));
    const through = table.dataset.gridPinThrough;
    const requested = configurable ? model.order.findIndex(id => columnKeys.get(id) === through) + 1 : pinnedCount;
    const pinnedWidth = renderedWidths.slice(0, pinnedCount).reduce((sum, width) => sum + width, 0);
    const legacyCount = pinnedCount > 1 && pinnedWidth + 100 > viewport.clientWidth ? 1 : pinnedCount;
    const pin = gridPinning(model.order, renderedWidths, configurable ? requested : legacyCount,
      configurable ? viewport.clientWidth : Infinity);
    for (const cell of table.querySelectorAll('tr > th, tr > td')) {
      const index = model.columnOf(cell);
      const sticky = pin.offsets[index] != null && cell.colSpan === 1;
      if (cell.hasAttribute('data-grid-sticky') !== sticky) cell.toggleAttribute('data-grid-sticky', sticky);
      if (sticky) cell.style.setProperty('--grid-sticky-left', pin.offsets[index] + 'px');
      else cell.style.removeProperty('--grid-sticky-left');
    }
    if (configurable) {
      const state = { order: model.order.map(id => columnKeys.get(id)), requested, count: pin.count };
      const serialized = JSON.stringify(state);
      if (lastPinState !== serialized) {
        lastPinState = serialized;
        table.dispatchEvent(new CustomEvent('grid-pin-layout', { detail: state }));
      }
    }
    const lastColumn = fill ? model.order.findLast(i => renderedWidths[i] > 0) : model.order.at(-1);
    for (const [cell, { handle }] of headings) {
      const ids = model.headers.get(cell);
      if (!ids) continue;
      handle.classList.toggle('grid-resizer-edge', ids.includes(lastColumn));
      handle.setAttribute('aria-valuenow', String(ids.reduce((sum, i) => sum + renderedWidths[i], 0)));
    }
  }

  function measure() {
    defaults.fill(MIN_DEFAULT_WIDTH);
    const spans = [];
    for (const [cell, { heading }] of headings) {
      const ids = model.headers.get(cell);
      if (!ids?.length) continue;
      const style = getComputedStyle(cell);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const declaredWidth = parseFloat(style.getPropertyValue('--grid-default-width')) || 0;
      const sortSpace = heading.querySelector('.report-column-sort') ? 28
        : heading.querySelector('.grid-sort-button') ? parseFloat(style.getPropertyValue('--grid-sort-gutter')) || 0 : 0;
      const width = clamp(Math.max(MIN_DEFAULT_WIDTH, declaredWidth,
        heading.getBoundingClientRect().width + padding + sortSpace + 2));
      if (ids.length === 1) defaults[ids[0]] = Math.max(defaults[ids[0]] || MIN_WIDTH, width);
      else spans.push({ ids, width });
    }
    // A group caption can be longer than the sum of its leaf captions.
    spans.sort((a, b) => a.ids.length - b.ids.length);
    for (const { ids, width } of spans) {
      const used = ids.reduce((sum, i) => sum + (defaults[i] || MIN_WIDTH), 0);
      if (width > used) ids.forEach(i => { defaults[i] = (defaults[i] || MIN_WIDTH) + Math.ceil((width - used) / ids.length); });
    }
    layout();
  }

  function refresh() {
    model.refresh();
    for (const [cell, { heading }] of headings) {
      if (!model.headers.has(cell)) { observer.unobserve(heading); headings.delete(cell); }
    }
    let added = false;
    for (const [cell, ids] of model.headers) {
      if (headings.has(cell)) continue;
      const label = cell.getAttribute('aria-label') || cell.textContent.trim() || '열';
      const heading = document.createElement('span');
      heading.className = 'grid-heading';
      heading.append(...cell.childNodes);
      if (!heading.hasChildNodes()) heading.textContent = label;
      const noSort = cell.hasAttribute('data-grid-no-sort');
      if (!noSort && !heading.querySelector('button, input, select, a[href], [tabindex]')) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'grid-sort-button';
        button.setAttribute('aria-label', label + ' 정렬');
        button.append(...heading.childNodes);
        heading.append(button);
        button.addEventListener('click', () => sorting.toggle(cell));
      }
      const handle = document.createElement('span');
      handle.className = 'grid-resizer';
      handle.tabIndex = 0;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute('aria-label', label + ' 너비 조절');
      handle.setAttribute('aria-valuemin', String(MIN_WIDTH * ids.length));
      handle.setAttribute('aria-valuemax', String(MAX_WIDTH * ids.length));
      handle.title = '끌어서 너비 조절 · 두 번 클릭하면 기본 너비';
      heading.title = label + (noSort ? '' : ' · 클릭하여 정렬') + (model.isPinned(cell) ? '' : ' · 끌어서 열 이동 (Alt + ←/→)');
      const clip = document.createElement('div');
      clip.className = 'grid-heading-clip';
      clip.append(heading);
      cell.append(clip, handle);
      headings.set(cell, { heading, handle });
      observer.observe(heading);
      added = true;
    }
    if (added || !observing) measure();
    sorting.refresh();
    if (!observing) {
      observer.observe(viewport);
      for (const { heading } of headings.values()) observer.observe(heading);
      observing = true;
    }
  }

  function resize(ids, original, delta) {
    const total = original.reduce((a, b) => a + b, 0);
    let remaining = Math.min(MAX_WIDTH * ids.length - total, Math.max(MIN_WIDTH * ids.length - total, Math.round(delta)));
    let weight = total;
    const next = original.map(width => {
      const resized = clamp(width + remaining * width / weight);
      weight -= width;
      remaining -= resized - width;
      return resized;
    });
    // Individual limits can leave part of a group adjustment for an earlier leaf.
    ids.forEach((id, i) => {
      const resized = clamp(next[i] + remaining);
      remaining -= resized - next[i];
      const adjustment = resized - fittedWidths[id];
      if (adjustment || fill) adjustments.set(id, adjustment);
      else adjustments.delete(id);
    });
    layout();
  }
  const sizes = ids => ids.map(i => renderedWidths[i]);

  function reset(cell) {
    for (const id of model.headers.get(cell)) {
      if (!adjustments.delete(id)) widths.delete(id);
    }
    layout();
    save();
  }

  table.addEventListener('keydown', event => {
    const cell = event.target.closest('th');
    if (!model.headers.has(cell) || active) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      if (event.target.matches('.grid-resizer')) {
        const ids = model.headers.get(cell);
        resize(ids, sizes(ids), direction * (event.shiftKey ? 24 : 8));
        save();
      } else if (event.altKey) {
        const focused = document.activeElement;
        if (model.step(cell, direction)) {
          layout();
          focused.focus({ preventScroll: true });
          save();
        }
      } else return;
      event.preventDefault();
    } else if (event.key === 'Home' && event.target.matches('.grid-resizer')) {
      reset(cell);
      event.preventDefault();
    }
  });

  table.addEventListener('dblclick', event => {
    if (!event.target.matches('.grid-resizer')) return;
    reset(event.target.closest('th'));
    event.preventDefault();
  });
  table.addEventListener('click', event => {
    if (suppressClick || event.target.matches('.grid-resizer')) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  table.addEventListener('click', event => {
    if (event.target.closest('button, input, select, a[href]')) return;
    headings.get(event.target.closest('th'))?.heading.querySelector('.grid-sort-button, .report-column-sort')?.click();
  });

  table.addEventListener('pointerdown', event => {
    const cell = event.target.closest('th');
    if (active || !event.isPrimary || event.button !== 0 || !model.headers.has(cell)) return;
    const resizing = event.target.closest('.grid-resizer');
    const ids = model.headers.get(cell);
    const pinned = model.isPinned(cell);
    if (!resizing && pinned) return;
    if (!resizing && event.pointerType === 'touch') return;
    if (!resizing && event.target.closest('input, select, a, button:not(.report-column-sort, .grid-sort-button, [data-column-filter-key])')) return;
    const startX = event.clientX, startScroll = viewport.scrollLeft;
    const prior = ids.map(id => adjustments.get(id));
    const startWidths = fill && resizing ? sizes(ids) : null;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let dragging = false, target, side, frame = 0, x = startX, y = event.clientY;
    active = { cancel: () => finish(true), resizing };
    suppressClick = false;

    function mark(next, edge) {
      if (next === target && side === edge) return;
      target?.classList.remove('grid-drop-before', 'grid-drop-after');
      target = next; side = edge;
      if (target) target.classList.add('grid-drop-' + side);
    }
    function pick() {
      const over = document.elementFromPoint(x, y)?.closest('th');
      if (!model.headers.has(over) || over === cell) return mark(null);
      const rect = over.getBoundingClientRect();
      const edge = x < rect.left + rect.width / 2 ? 'before' : 'after';
      mark(model.canMove(cell, over, edge) ? over : null, edge);
    }
    function autoScroll() {
      frame = 0;
      const box = viewport.getBoundingClientRect();
      if (y < box.top || y > box.bottom) return;
      const amount = x < box.left + 26 ? -12 : x > box.right - 26 ? 12 : 0;
      const before = viewport.scrollLeft;
      if (amount) viewport.scrollLeft += amount;
      if (viewport.scrollLeft !== before) { pick(); frame = requestAnimationFrame(autoScroll); }
    }
    function move(e) {
      if (event.pointerId !== e.pointerId) return;
      x = e.clientX; y = e.clientY;
      if (!dragging) {
        if (Math.abs(x - startX) < (resizing ? 2 : 5)) return;
        dragging = true;
        table.classList.add(resizing ? 'grid-resizing' : 'grid-moving');
        cell.classList.add('grid-active-column');
      }
      if (resizing) {
        const original = startWidths || ids.map((id, i) => prior[i] === undefined ? fittedWidths[id] : clamp(fittedWidths[id] + prior[i]));
        resize(ids, original, x - startX + (pinned ? 0 : viewport.scrollLeft - startScroll));
      } else { pick(); if (!frame) frame = requestAnimationFrame(autoScroll); }
      if (e.cancelable) e.preventDefault();
    }
    function finish(cancelled) {
      controller.abort();
      cancelAnimationFrame(frame);
      if (dragging) {
        if (cancelled && resizing) {
          ids.forEach((id, i) => prior[i] === undefined ? adjustments.delete(id) : adjustments.set(id, prior[i]));
          layout();
        } else if (!cancelled) {
          if (!resizing && target && model.move(cell, target, side)) layout();
          save();
        }
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
      }
      mark(null);
      table.classList.remove('grid-moving', 'grid-resizing');
      cell.classList.remove('grid-active-column');
      active = null;
    }
    window.addEventListener('pointermove', move, { ...options, passive: false });
    window.addEventListener('pointerup', e => { if (e.pointerId === event.pointerId) finish(false); }, options);
    window.addEventListener('pointercancel', e => { if (e.pointerId === event.pointerId) finish(true); }, options);
    window.addEventListener('blur', () => finish(true), options);
    window.addEventListener('keydown', e => { if (e.key === 'Escape') finish(true); }, options);
  });
  function suspend() {
    active?.cancel();
    observer.disconnect();
    cancelAnimationFrame(resizeFrame);resizeFrame=0;needsMeasure=false;
    observing = false;
  }
  observer.observe(viewport);
  table.addEventListener('grid-pin-change', layout);
  // 터치 화면의 열 이동도 드래그와 동일한 순서 검증, 너비와 고정 위치 계산을 거친다.
  table.addEventListener('grid-column-move', event => {
    const { source, target, side } = event.detail;
    if (!active && model.move(source, target, side)) {
      layout();
      save();
    }
  });
  refresh();
  return { refresh, suspend, sorting };
}
