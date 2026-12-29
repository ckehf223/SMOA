import type { Me, MenuGroup, MenuItem } from '../types/auth';

export interface MenuFolder { path: string; name: string; children: MenuNode[]; sortOrder: number }
export type MenuNode = MenuFolder | MenuItem;
export const isProgram = (node: MenuNode): node is MenuItem => 'programId' in node;
export const menuPath = (group: string) => (group || '').split('/').map(name => name.trim()).filter(Boolean);

export function menuTree(items: MenuItem[], groups: MenuGroup[] = []): MenuNode[] {
  const root: MenuFolder = { path: '', name: '', children: [], sortOrder: 0 };
  const folders = new Map([['', root]]);
  function putGroup(path: string, sortOrder: number) {
    let parent = root, key = '';
    for (const name of menuPath(path)) {
      key = key ? key + ' / ' + name : name;
      let folder = folders.get(key);
      if (!folder) {
        folder = { path: key, name, children: [], sortOrder };
        folders.set(key, folder);
        parent.children.push(folder);
      }
      parent = folder;
    }
    return parent;
  }
  for (const { path, sortOrder } of groups) putGroup(path, sortOrder).sortOrder = sortOrder;
  items.forEach((item, index) => {
    const sortOrder = item.sortOrder ?? index;
    putGroup(item.group, sortOrder).children.push({ ...item, sortOrder });
  });
  for (const { children } of folders.values()) children.sort((a, b) => a.sortOrder - b.sortOrder);
  return root.children;
}

export const homeProgram = (menus: MenuItem[]) => (menus.find(menu => menu.programId === 'dashboard') ?? menus[0])?.programId;

// 알림봇의 서버 권한과 관리자용 메뉴 배치는 유지한다. 일반 설정이 없는 경우에도
// 기존 봇 관리 권한으로 설정에 진입할 수 있지만 일반 설정 API는 호출하지 않는다.
export function workspaceMenus(me: Pick<Me, 'menus' | 'admin'>): MenuItem[] {
  const general = me.menus.some(menu => menu.programId === 'settings');
  return me.menus.flatMap(menu => {
    if (menu.programId !== 'telegramSettings') return [menu];
    return general || !me.admin ? [] : [{ ...menu, name: '설정' }];
  });
}

export function readList(key: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}
export const save = (key: string, value: unknown) => { try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); } catch { /* 이번 방문에만 적용 */ } };

export const menuKey = (node: MenuNode) => isProgram(node) ? node.programId : 'group:' + node.path;

/** 현재 접근 가능한 항목으로만 트리를 만든다. 검색 중에도 관리자가 정한 순서를 유지한다. */
export function visibleMenuTree(menus: MenuItem[], groups: MenuGroup[], query: string) {
  function prune(nodes: MenuNode[]): MenuNode[] {
    return nodes.flatMap<MenuNode>(node => {
      if (isProgram(node)) return [node];
      const children = prune(node.children);
      return children.length ? [{ ...node, children }] : [];
    });
  }
  return prune(menuTree(searchMenus(menus, query), groups));
}

/** 예전에 저장한 폴더 키는 무시하고, 현재 접근할 수 있는 화면만 저장 순서대로 반환한다. */
export function favoriteMenus(menus: MenuItem[], keys: string[]): MenuItem[] {
  const byId = new Map(menus.map(item => [item.programId, item]));
  return [...new Set(keys)].flatMap(key => byId.get(key) ?? []);
}

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/[\s/·._-]+/gu, '');
const onlyInitials = (value: string) => /^[\u1100-\u1112]+$/u.test(value);
const initialsOf = (text: string) => Array.from(text, character => {
  const index = character.codePointAt(0)! - 0xac00;
  return index >= 0 && index < 11172 ? String.fromCodePoint(0x1100 + Math.floor(index / 588)) : character;
}).join('');

/** 메뉴·분류 이름과 초성으로 찾는다. */
export function searchMenus(menus: MenuItem[], query: string): MenuItem[] {
  const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
  if (!terms.length) return menus;
  const joined = terms.join('');
  return menus.flatMap(item => {
    const name = normalize(item.name), text = normalize(item.group || '') + name, initials = initialsOf(text);
    if (!terms.every(term => (onlyInitials(term) ? initials : text).includes(term)) && !text.includes(joined)) return [];
    const compared = onlyInitials(joined) ? initialsOf(name) : name;
    return [{ item, score: compared === joined ? 0 : compared.startsWith(joined) ? 1 : compared.includes(joined) ? 2 : 3 }];
  }).sort((a, b) => a.score - b.score).map(({ item }) => item);
}
