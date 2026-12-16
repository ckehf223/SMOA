// Keep a refresh in its current view, including scroll panels rebuilt by render().
// State is short lived and belongs to the mounted program, never browser storage.
const pending = new Set();
const scrollKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' ']);

function release(state) {
  pending.delete(state);
  for (const cleanup of state.release.splice(0).reverse()) cleanup();
}

function panelKey(node) {
  if (node.dataset.scrollKey) return 'scroll:' + node.dataset.scrollKey;
  if (node.dataset.tableKey) return 'table:' + node.dataset.tableKey;
  if (node.id && !/^table-viewport-\d+$/.test(node.id)) return 'id:' + node.id;
  const columns = node.firstElementChild?.localName === 'table'
    ? [...node.querySelectorAll(':scope > table > thead > tr > th')].map(cell => cell.textContent.trim()).join('|') : '';
  return [node.localName, [...node.classList].sort().join('.'), node.getAttribute('role'),
    node.getAttribute('aria-label')?.replace(/\d+/g, '#'), columns].join('/');
}

function holdHeight(node) {
  const style = node.style;
  const value = style.getPropertyValue('min-height');
  const priority = style.getPropertyPriority('min-height');
  const css = getComputedStyle(node);
  let height = node.getBoundingClientRect().height;
  if (css.boxSizing !== 'border-box') {
    for (const key of ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth']) height -= parseFloat(css[key]) || 0;
  }
  // A hidden/empty panel has no layout to protect.
  const held = Math.max(0, height, parseFloat(css.minHeight) || 0) + 'px';
  if (height > 0) style.setProperty('min-height', held);
  const applied = style.getPropertyValue('min-height');
  return () => {
    // Do not undo a deliberate style change made by the program while loading.
    if (height <= 0 || style.getPropertyValue('min-height') !== applied) return;
    if (value) style.setProperty('min-height', value, priority);
    else style.removeProperty('min-height');
  };
}

function begin(parent, { descendants = true } = {}) {
  if (!parent?.isConnected || typeof parent.closest !== 'function' || typeof window === 'undefined') return null;
  const root = parent.closest('.program-body') || parent;
  let state = [...pending].find(item => item.root === root);
  if (state) { state.users++; return state; }
  const ancestors = [];
  for (let node = parent; node; node = node.parentElement) ancestors.push({ node, left: node.scrollLeft, top: node.scrollTop });
  const panels = [];
  if (descendants) {
    const counts = new Map();
    for (const node of root.querySelectorAll('*')) {
      // Record ordinals for zero-position siblings too, so identical tables do not mix.
      if (!(node instanceof HTMLElement)) continue;
      const key = panelKey(node);
      const index = counts.get(key) || 0;
      counts.set(key, index + 1);
      if (node.scrollLeft || node.scrollTop) panels.push({ node, key, index, left: node.scrollLeft, top: node.scrollTop });
    }
  }
  state = { root, ancestors, panels, users: 1, interrupted: false,
    left: window.scrollX, top: window.scrollY, release: [] };
  pending.add(state);
  const cancel = () => { state.interrupted = true; };
  const leave = () => { cancel(); release(state); };
  const keydown = event => { if (scrollKeys.has(event.key)) cancel(); };
  for (const name of ['wheel', 'touchstart', 'pointerdown']) {
    window.addEventListener(name, cancel, { passive: true });
    state.release.push(() => window.removeEventListener(name, cancel));
  }
  for (const name of ['smoa:navigation', 'smoa:unauthorized']) {
    window.addEventListener(name, leave);
    state.release.push(() => window.removeEventListener(name, leave));
  }
  window.addEventListener('keydown', keydown);
  state.release.push(() => window.removeEventListener('keydown', keydown));
  for (const node of new Set([root, document.body])) state.release.push(holdHeight(node));
  return state;
}

function finish(state) {
  if (!state || --state.users) return;
  release(state);
  if (state.interrupted || !state.root.isConnected) return;
  // Match only within the original mounted view. Generated viewport IDs change on render.
  const replacements = new Map();
  if (state.panels.some(({ node }) => !node.isConnected)) {
    const keys = new Set(state.panels.map(panel => panel.key));
    for (const node of state.root.querySelectorAll('*')) {
      if (!(node instanceof HTMLElement)) continue;
      const key = panelKey(node);
      if (!keys.has(key)) continue;
      if (!replacements.has(key)) replacements.set(key, []);
      replacements.get(key).push(node);
    }
  }
  for (const { node, key, index, left, top } of state.panels) {
    const target = state.root.contains(node) ? node : replacements.get(key)?.[index];
    target?.scrollTo({ left, top, behavior: 'instant' });
  }
  for (const { node, left, top } of state.ancestors.reverse()) {
    if (node.isConnected) node.scrollTo({ left, top, behavior: 'instant' });
  }
  // Once height holds are released, browsers clamp to the nearest valid position
  // when the refreshed list is shorter. No spacer is left behind.
  window.scrollTo({ left: state.left, top: state.top, behavior: 'instant' });
}

const rendered = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

/** Await the complete refresh, including DOM observers and responsive table layout. */
export async function preserveScrollPosition(parent, operation, interaction = parent, options = {}) {
  const state = begin(parent, options);
  try { return await operation(); }
  finally {
    if (state) { await rendered(); finish(state); }
  }
}

/** Protect a synchronous render without changing its return value or error behavior. */
export function preserveScrollDuring(parent, operation, options = {}) {
  const state = begin(parent, options);
  try { return operation(); }
  finally { if (state) void rendered().then(() => finish(state)); }
}
