import { menuPath } from './menu-layout.js';
import { h } from './ui.js';
import { programIcon } from './icons.js';

const recentLimit = 5;
const normalize = (value) => value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[\s/·._-]+/gu, '');
const onlyInitials = (value) => /^[\u1100-\u1112]+$/u.test(value);

function koreanInitials(text) {
  return Array.from(text, (character) => {
    const index = character.codePointAt(0) - 0xac00;
    return index >= 0 && index < 11172 ? String.fromCodePoint(0x1100 + Math.floor(index / 588)) : character;
  }).join('');
}

function matchingItems(menus, query) {
  const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
  const joined = terms.join('');
  if (!terms.length) return menus;
  const hasInitialTerms = terms.some(onlyInitials);
  return menus.map((item) => {
    const name = normalize(item.name);
    const path = normalize(item.group || '');
    const text = path + name;
    const initials = hasInitialTerms ? koreanInitials(text) : '';
    if (!terms.every((term) => (onlyInitials(term) ? initials : text).includes(term))
      && !text.includes(joined)) return null;
    const compared = onlyInitials(joined) ? koreanInitials(name) : name;
    const score = compared === joined ? 0 : compared.startsWith(joined) ? 1 : compared.includes(joined) ? 2 : 3;
    return { item, score };
  }).filter(Boolean).sort((a, b) => a.score - b.score).map(({ item }) => item);
}

export function installProgramFinder({ navigate, closeNavigation }) {
  const trigger = document.getElementById('program-find');
  const dialog = document.getElementById('program-finder');
  const close = document.getElementById('program-finder-close');
  const input = document.getElementById('program-finder-input');
  const status = document.getElementById('program-finder-status');
  const results = document.getElementById('program-finder-results');
  let menus = [];
  let recent = [];
  let storageKey;
  let options = [];
  let active = -1;
  let navigating = false;

  function markActive(index, scroll = false) {
    if (active >= 0) options[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const option = options[active];
    if (!option) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    if (scroll) option.scrollIntoView({ block: 'nearest' });
  }

  function choose(id) {
    if (!menus.some((item) => item.programId === id)) return;
    navigating = true;
    dialog.close();
    navigate(id);
  }

  function render() {
    options = [];
    active = -1;
    const filtered = matchingItems(menus, input.value);
    const byId = new Map(filtered.map((item) => [item.programId, item]));
    const recentItems = input.value.trim() ? [] : recent.map((id) => byId.get(id)).filter(Boolean);
    const recentIds = new Set(recentItems.map((item) => item.programId));
    const other = filtered.filter((item) => !recentIds.has(item.programId));
    function group(label, items) {
      if (!items.length) return null;
      return h('div', { class: 'program-finder-group', role: 'group', 'aria-label': label },
        h('div', { class: 'program-finder-group-label', 'aria-hidden': 'true', text: label }),
        items.map((item) => {
          const option = h('button', {
            type: 'button', id: 'program-finder-option-' + options.length, role: 'option', tabindex: -1,
            'aria-selected': 'false', class: 'program-finder-choice', onclick: () => choose(item.programId),
          }, programIcon(item.programId), h('strong', { text: item.name }),
          item.group ? h('span', { text: menuPath(item.group).join(' / ') }) : null);
          options.push(option);
          return option;
        }));
    }
    const sections = [group('최근 열어본 메뉴', recentItems), group(input.value.trim() ? '검색 결과' : '업무 메뉴', other)];
    results.replaceChildren(...sections.filter(Boolean));
    status.textContent = filtered.length ? `${filtered.length}개 메뉴` : '일치하는 메뉴가 없습니다.';
    results.scrollTop = 0;
    markActive(options.length ? 0 : -1);
  }

  function open() {
    if (!menus.length || dialog.open) return;
    closeNavigation();
    navigating = false;
    input.value = '';
    render();
    dialog.showModal();
    input.setAttribute('aria-expanded', 'true');
    input.focus();
  }

  trigger.addEventListener('click', open);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    input.setAttribute('aria-expanded', 'false');
    if (!navigating) {
      const control = trigger.closest('[inert]') ? document.getElementById('nav-toggle') : trigger;
      control.focus({ preventScroll: true });
    }
  });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229 || !options.length) return;
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      options[active].click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      markActive((active + offset + options.length) % options.length, true);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    if (trigger.disabled || (document.querySelector('dialog[open]') && !dialog.open)) return;
    event.preventDefault();
    open();
  });

  return {
    setMenus(items, accountId) {
      menus = items;
      const nextKey = accountId ? 'smoa:recent-programs:' + accountId : null;
      if (nextKey !== storageKey) {
        storageKey = nextKey;
        recent = [];
        try {
          const saved = storageKey ? JSON.parse(localStorage.getItem(storageKey)) : null;
          if (Array.isArray(saved)) recent = saved.filter((id) => typeof id === 'string').slice(0, recentLimit);
        } catch {}
      }
      const allowed = new Set(menus.map((item) => item.programId));
      recent = recent.filter((id) => allowed.has(id));
      trigger.disabled = menus.length === 0;
      if (dialog.open) {
        if (menus.length) render();
        else dialog.close();
      }
    },
    remember(id) {
      if (!menus.some((item) => item.programId === id)) return;
      recent = [id, ...recent.filter((item) => item !== id)].slice(0, recentLimit);
      try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(recent)); } catch {}
    },
  };
}
