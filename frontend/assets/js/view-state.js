// Only explicitly registered search controls belong here. Editors and result rows are never collected.
const VERSION = 1;
const PREFIX = 'smoa:view-state:v1:';
const safeKey = value => typeof value === 'string' && /^[\w.:-]{1,160}$/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value);
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const allowedTypes = new Set(['text', 'search', 'number', 'date', 'month', 'week', 'time', 'datetime-local', 'checkbox', 'radio']);

function usable(control) {
  const tag = control?.tagName?.toLowerCase();
  return tag === 'select' || tag === 'textarea' || tag === 'input' && allowedTypes.has(control.type);
}
function read(control) {
  if (['checkbox', 'radio'].includes(control.type)) return control.checked;
  if (control.tagName.toLowerCase() === 'select' && control.multiple) return [...control.selectedOptions].map(o => o.value);
  return control.value;
}
function write(control, value) {
  if (['checkbox', 'radio'].includes(control.type)) {
    if (typeof value === 'boolean') control.checked = value;
    return;
  }
  const select = control.tagName.toLowerCase() === 'select';
  const options = select ? [...control.options].filter(o => !o.disabled).map(o => o.value) : [];
  if (select && control.multiple) {
    if (Array.isArray(value) && value.every(v => typeof v === 'string' && options.includes(v)))
      for (const option of control.options) option.selected = value.includes(option.value);
    return;
  }
  if (typeof value !== 'string' || value.length > 4000 || select && !options.includes(value)) return;
  const previous = control.value;
  control.value = value;
  if (control.value !== value) control.value = previous;
}

export function createViewStateStore(accountId, storage) {
  const storageKey = PREFIX + encodeURIComponent(String(accountId));
  let data = { version: VERSION, views: {} };
  try {
    const saved = JSON.parse(storage?.getItem(storageKey) || 'null');
    if (saved?.version === VERSION && object(saved.views)) data = saved;
  } catch {}
  const scopes = new Set();
  const persist = () => { try { storage?.setItem(storageKey, JSON.stringify(data)); } catch {} };
  return {
    tabs() { return Array.isArray(data.tabs) ? clone(data.tabs) : []; },
    saveTabs(tabs) { data.tabs = clone(tabs); persist(); },
    forget(programId) {
      for (const scope of scopes) if (scope.programId === programId) scope.dispose();
      delete data.views[programId];
      persist();
    },
    restrict(allowed) {
      for (const id of Object.keys(data.views)) if (!allowed.has(id)) this.forget(id);
    },
    scope(programId, { restore = true } = {}) {
      if (!safeKey(programId)) throw new Error('Invalid view state program');
      if (!restore) {
        delete data.views[programId];
        persist();
      }
      const values = restore && object(data.views[programId]) ? clone(data.views[programId]) : {};
      const bindings = new Map();
      let closed = false, suspended = false;
      const state = {
        programId,
        page() {
          const page = values['workspace.page'];
          return Number.isSafeInteger(page) && page >= 1 && page <= 1000000 ? page : 1;
        },
        get(key, fallback) { return clone(Object.hasOwn(values, key) ? values[key] : fallback); },
        set(key, value) {
          if (closed || suspended || !safeKey(key)) return;
          const copied = clone(value);
          if (copied === undefined) return;
          values[key] = copied;
          if (!object(data.views[programId])) data.views[programId] = {};
          data.views[programId][key] = copied;
          persist();
        },
        bind(key, controls, { afterRestore } = {}) {
          if (closed || suspended) return { capture() {}, restore() {} };
          bindings.get(key)?.capture();
          bindings.get(key)?.dispose();
          let detached = false;
          const entries = Object.entries(controls).filter(([, control]) => usable(control));
          const capture = () => { if (!closed && !detached) state.set(key, Object.fromEntries(entries.map(([name, control]) => [name, read(control)]))); };
          const restoreControls = () => {
            if (closed || detached) return;
            const saved = state.get(key);
            if (!object(saved)) return;
            for (const [name, control] of entries) if (Object.hasOwn(saved, name)) write(control, saved[name]);
            afterRestore?.(saved);
          };
          restoreControls();
          for (const [, control] of entries) {
            control.addEventListener('input', capture);
            control.addEventListener('change', capture);
          }
          const binding = { capture, restore: restoreControls, dispose() {
            detached = true;
            for (const [, control] of entries) {
              control.removeEventListener('input', capture);
              control.removeEventListener('change', capture);
            }
          } };
          bindings.set(key, binding);
          return binding;
        },
        capture() { if (!closed && !suspended) for (const binding of bindings.values()) binding.capture(); },
        suspend() { state.capture(); suspended = true; },
        resume() { suspended = false; },
        dispose() {
          if (closed) return;
          state.capture();
          closed = true;
          for (const binding of bindings.values()) binding.dispose();
          bindings.clear();
          scopes.delete(state);
        },
      };
      scopes.add(state);
      return state;
    },
    clear() {
      for (const scope of [...scopes]) scope.dispose();
      data = { version: VERSION, views: {} };
      try { storage?.removeItem(storageKey); } catch {}
    },
  };
}
