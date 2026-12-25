import { gridSnapshot, restoreGrid } from './table-viewport.js';

// Store only offsets, local grid settings and presentation-only disclosures.
// In particular never replay a click, submit, row selection, dialog or editor input.
const folds = [
  '.record-filter-more', '.calling-sheet-more-filters', '.calling-sheet-tools',
  '.daily-stage-results', '.daily-report-changes', '.detail-fold', '.dashboard-reading-detail',
  '.regional-page details',
].join(',');
const containers = 'div, section, ul, ol, nav, article, [data-scroll-key], .table-scroll-viewport';

function regions(root) {
  const counts = new Map(), nodes = new Map();
  for (const node of root.querySelectorAll(containers)) {
    if (node.closest('dialog')) continue;
    const key = node.dataset.scrollKey || node.dataset.tableKey || (node.classList.contains('table-scroll-viewport')
      ? 'grid' : node.localName + '.' + [...node.classList].sort().join('.'));
    const index = counts.get(key) || 0;
    counts.set(key, index + 1);
    nodes.set(key + ':' + index, node);
  }
  return nodes;
}

function disclosures(root) {
  return [...root.querySelectorAll('details')].filter(node => node.matches(folds) && !node.closest('dialog'));
}

export function capturePosition(root) {
  const panels = [];
  for (const [key,node] of regions(root)) {
    const grid = node.classList.contains('table-scroll-viewport') ? gridSnapshot(node) : undefined;
    if (node.scrollLeft || node.scrollTop || grid) panels.push({ key, left:node.scrollLeft, top:node.scrollTop, grid });
  }
  return { left:window.scrollX, top:window.scrollY, panels, folds:disclosures(root).map(node => node.open) };
}

const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const offset = n => Number.isFinite(n) ? n : 0;

export function restorePosition(root, saved, signal, { existing = false } = {}) {
  if (!saved || !Array.isArray(saved.panels)) return () => {};
  const inputs = new AbortController();
  const stop = () => inputs.abort();
  signal.addEventListener('abort', stop, { once:true });
  for (const event of ['wheel','pointerdown','touchstart','keydown']) {
    window.addEventListener(event, stop, { signal:inputs.signal, passive:true });
  }
  const active = () => root.isConnected && !signal.aborted && !inputs.signal.aborted;
  return async () => {
    try {
      await frame();
      if (!active()) return;
      disclosures(root).forEach((node,i) => {
        if (typeof saved.folds?.[i] === 'boolean') node.open = saved.folds[i];
      });
      const nodes = regions(root);
      for (const panel of saved.panels) {
        const node = nodes.get(panel?.key);
        if (node && panel.grid && !existing) restoreGrid(node, panel.grid);
      }
      // Allow table measurement and any same-page scroll protection to finish first.
      await frame();
      await frame();
      if (!active()) return;
      for (const panel of saved.panels) {
        nodes.get(panel?.key)?.scrollTo({ left:offset(panel.left), top:offset(panel.top), behavior:'instant' });
      }
      window.scrollTo({ left:offset(saved.left), top:offset(saved.top), behavior:'instant' });
    } finally {
      stop();
      signal.removeEventListener('abort', stop);
    }
  };
}
