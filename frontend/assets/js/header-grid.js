import { createGridColumns } from './grid-columns.js';

const MIN_WIDTH = 44;
const MIN_DEFAULT_WIDTH = 60;
const MAX_WIDTH = 1600;
const clamp = (width) => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(width)));

export function attachHeaderGrid(table, key) {
  const model = createGridColumns(table);
  const storageKey = table.dataset.reportColumnsKey || 'smoa.grid.columns.' + key;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const widths = new Map(), defaults = [], headings = new Map();
  let renderedWidths = [];
  for (const [index, value] of Object.entries(saved?.widths || {})) {
    if (Number.isInteger(value) && model.cols[Number(index)]) widths.set(Number(index), clamp(value));
  }
  if (Array.isArray(saved?.order)) model.apply(saved.order);
  table.classList.add('smoa-grid');
  let active, suppressClick = false, observing = true;
  const viewport = table.parentElement;
  const collapsedBorder = getComputedStyle(table).borderCollapse === 'collapse' ? 1 : 0;
  const observer = new ResizeObserver(entries => {
    if (entries.some(entry => entry.target !== viewport)) measure();
    else layout();
  });

  function save(resized) {
    // If every column is set, store the space redistributed during the drag too.
    if (resized && widths.size === model.cols.length) {
      renderedWidths.forEach((width, i) => widths.set(i, width));
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify({ order: model.order, widths: Object.fromEntries(widths) }));
    } catch {}
  }

  function layout(resized = active?.resized ?? []) {
    renderedWidths = model.cols.map((_, i) => widths.get(i) ?? defaults[i] ?? MIN_DEFAULT_WIDTH);
    const preferred = renderedWidths.reduce((sum, width) => sum + width, 0);
    const style = getComputedStyle(viewport);
    const available = Math.floor(viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    // Collapsed tables add their outer border to the sum of the col widths.
    let spare = Math.max(0, available - preferred - collapsedBorder);
    if (spare) {
      const automatic = model.order.filter(i => !widths.has(i));
      const other = model.order.filter(i => !resized.includes(i));
      const flexible = automatic.length ? automatic : other.length ? other : model.order;
      let weight = flexible.reduce((sum, i) => sum + renderedWidths[i], 0);
      for (const i of flexible) {
        const extra = Math.round(spare * renderedWidths[i] / weight);
        weight -= renderedWidths[i];
        renderedWidths[i] += extra;
        spare -= extra;
      }
    }
    model.cols.forEach((col, i) => {
      const css = renderedWidths[i] + 'px';
      if (col.style.width !== css) col.style.width = css;
    });
    const tableWidth = preferred > available ? preferred + 'px' : '100%';
    if (table.style.width !== tableWidth) table.style.width = tableWidth;
    for (const [cell, { handle }] of headings) {
      const ids = model.headers.get(cell);
      if (ids) handle.setAttribute('aria-valuenow', String(ids.reduce((sum, i) => sum + renderedWidths[i], 0)));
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
      const sortSpace = heading.querySelector('.report-column-sort') ? 28 : 0;
      const width = Math.max(MIN_DEFAULT_WIDTH, clamp(heading.getBoundingClientRect().width + padding + sortSpace + 2));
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
      const label = cell.textContent.trim() || cell.getAttribute('aria-label') || '열';
      const heading = document.createElement('span');
      heading.className = 'grid-heading';
      heading.append(...cell.childNodes);
      if (!heading.hasChildNodes()) heading.textContent = label;
      const handle = document.createElement('span');
      handle.className = 'grid-resizer';
      handle.tabIndex = 0;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute('aria-label', label + ' 너비 조절');
      handle.setAttribute('aria-valuemin', String(MIN_WIDTH * ids.length));
      handle.setAttribute('aria-valuemax', String(MAX_WIDTH * ids.length));
      handle.title = '끌어서 너비 조절 · 두 번 클릭하면 기본 너비';
      heading.title = label + ' · 끌어서 열 이동 (Alt + ←/→)';
      if (!heading.querySelector('button, input, select, a[href], [tabindex]')) heading.tabIndex = 0;
      cell.append(heading, handle);
      headings.set(cell, { heading, handle });
      observer.observe(heading);
      added = true;
    }
    if (added || !observing) measure();
    if (!observing) {
      observer.observe(viewport);
      for (const { heading } of headings.values()) observer.observe(heading);
      observing = true;
    }
  }

  // Preserve the proportions of multi-column headers when resizing a whole group.
  function resize(ids, original, delta) {
    const total = original.reduce((a, b) => a + b, 0);
    ids.forEach((id, j) => widths.set(id, clamp(original[j] + delta * original[j] / total)));
    layout(ids);
  }
  const sizes = ids => ids.map(i => renderedWidths[i]);

  table.addEventListener('keydown', event => {
    const cell = event.target.closest('th');
    if (!model.headers.has(cell) || active) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      if (event.target.matches('.grid-resizer')) {
        const ids = model.headers.get(cell);
        resize(ids, sizes(ids), direction * (event.shiftKey ? 24 : 8));
        save(true);
      } else if (event.altKey) {
        const focused = document.activeElement;
        if (model.step(cell, direction)) {
          focused.focus({ preventScroll: true });
          save();
        }
      } else return;
      event.preventDefault();
    } else if (event.key === 'Home' && event.target.matches('.grid-resizer')) {
      model.headers.get(cell).forEach(id => widths.delete(id));
      layout(); save(); event.preventDefault();
    }
  });

  table.addEventListener('dblclick', event => {
    if (!event.target.matches('.grid-resizer')) return;
    model.headers.get(event.target.closest('th')).forEach(id => widths.delete(id));
    layout(); save(); event.preventDefault();
  });
  table.addEventListener('click', event => {
    if (suppressClick || event.target.matches('.grid-resizer')) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);

  table.addEventListener('pointerdown', event => {
    const cell = event.target.closest('th');
    if (active || !event.isPrimary || event.button !== 0 || !model.headers.has(cell)) return;
    const resizing = event.target.closest('.grid-resizer');
    if (!resizing && event.target.closest('input, select, a, button:not(.report-column-sort)')) return;
    const ids = model.headers.get(cell);
    const startX = event.clientX, startScroll = viewport.scrollLeft;
    const original = sizes(ids);
    const prior = ids.map(id => widths.get(id));
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let dragging = false, target, side, frame = 0, x = startX, y = event.clientY;
    active = { cancel: () => finish(true), resized: resizing ? ids : [] };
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
      if (resizing) resize(ids, original, x - startX + viewport.scrollLeft - startScroll);
      else { pick(); if (!frame) frame = requestAnimationFrame(autoScroll); }
      if (e.cancelable) e.preventDefault();
    }
    function finish(cancelled) {
      controller.abort();
      cancelAnimationFrame(frame);
      if (dragging) {
        if (cancelled && resizing) {
          ids.forEach((id, i) => prior[i] === undefined ? widths.delete(id) : widths.set(id, prior[i]));
          layout([]);
        } else if (!cancelled) {
          if (!resizing && target) model.move(cell, target, side);
          save(Boolean(resizing));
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
    observing = false;
  }
  observer.observe(viewport);
  refresh();
  return { refresh, suspend };
}
