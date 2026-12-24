import { h } from './ui.js';
import { icon } from './icons.js';

// Only program IDs and tab lifetimes belong in the strip. The shell owns one mounted page.
export function createWorkspaceTabs(store, menus) {
  let tabs = store.tabs();
  let allowed;
  function restrict(items) {
    allowed = new Set(items.map(item => item.programId));
    const seen = new Set();
    tabs = tabs.filter(tab => {
      if (!allowed.has(tab?.id) || typeof tab.key !== 'string' || seen.has(tab.id)) return false;
      seen.add(tab.id);
      return true;
    });
    store.restrict(allowed);
    store.saveTabs(tabs);
  }
  restrict(menus);
  const find = id => tabs.find(tab => tab.id === id);
  return {
    restrict, find,
    ids: () => tabs.map(tab => tab.id),
    open(id) {
      if (!allowed.has(id)) return;
      let tab = find(id);
      if (!tab) {
        tab = { id, key: crypto.getRandomValues(new Uint32Array(3)).join('-') };
        tabs.push(tab);
        store.saveTabs(tabs);
      }
      return tab.key;
    },
    close(id) {
      const index = tabs.findIndex(tab => tab.id === id);
      if (index < 0) return;
      tabs.splice(index, 1);
      store.forget(id);
      store.saveTabs(tabs);
      return (tabs[index - 1] || tabs[0])?.id;
    },
    clear() { tabs = []; store.clear(); },
  };
}

export function renderWorkspaceTabs(bar, ids, menus, active, home, navigate, close) {
  const names = new Map(menus.map(item => [item.programId, item.name]));
  bar.hidden = !ids.length || (ids.length === 1 && ids[0] === home);
  const previous = bar.querySelector('.workspace-strip')?.scrollLeft || 0;
  bar.replaceChildren();
  if (bar.hidden) return;
  const strip = h('div', { class:'workspace-strip' });
  for (const id of ids) {
    const name = names.get(id);
    strip.append(h('div', { class:'workspace-tab', 'data-tab-id':id },
      h('button', { type:'button', class:'workspace-open', text:name, title:name,
        'aria-current':id === active ? 'page' : null, onclick:() => navigate(id) }),
      h('button', { type:'button', class:'workspace-close', 'aria-label':name + ' 탭 닫기',
        title:name + ' 탭 닫기', onclick:() => close(id) }, icon('close'))));
  }
  bar.append(strip, h('button', { type:'button', class:'workspace-close-all', text:'전체 닫기',
    title:'모든 탭을 닫고 첫 화면으로 이동', onclick:() => close() }));
  strip.scrollLeft = previous;
  const selected = strip.querySelector('[aria-current]')?.parentElement;
  if (!selected) return;
  // scrollIntoView would also move the outer document on some mobile browsers.
  const area = strip.getBoundingClientRect(), tab = selected.getBoundingClientRect();
  if (tab.left < area.left) strip.scrollLeft += tab.left - area.left;
  else if (tab.right > area.right) strip.scrollLeft += tab.right - area.right;
}
