import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../../api/client';
import { useMe } from '../../hooks/useSession';
import { favoriteMenus, isProgram, menuKey, menuPath, readList, save, visibleMenuTree, type MenuNode } from '../../lib/menu';
import type { Me } from '../../types/auth';
import { Icon } from '../ui/Icon';
import { toastError } from '../ui/toast';

type FavoriteChange = { key: string; selected: boolean };

function useFavorites() {
  const me = useMe(), client = useQueryClient();
  const mutationKey = ['menu-favorites', me.accountId];
  // 연속으로 누른 별은 즉시 표시하고, 같은 계정의 변경만 순서대로 전송한다.
  const change = useMutation({
    mutationKey, scope: { id: 'menu-favorites:' + me.accountId },
    mutationFn: ({ key, selected }: FavoriteChange) => api.setMenuFavorite(key, selected),
    onSuccess: menuFavorites => {
      client.setQueryData<Me>(['me'], current => current?.accountId === me.accountId ? { ...current, menuFavorites } : current);
    },
    onError: toastError,
  });
  const pending = useMutationState({
    filters: { mutationKey, status: 'pending' },
    select: mutation => mutation.state.variables as FavoriteChange,
  });
  const keys = new Set(me.menuFavorites);
  for (const { key, selected } of pending) {
    if (selected) keys.add(key); else keys.delete(key);
  }
  return { keys, toggle: (key: string) => change.mutate({ key, selected: !keys.has(key) }) };
}

type Props = { active?: string; expanded: boolean; recent: string[]; onNavigate: () => void };

export function Navigation({ active, expanded, recent, onNavigate }: Props) {
  const me = useMe(), favorites = useFavorites();
  const storageKey = 'smoa:open-menus:' + me.accountId;
  const [opened, setOpened] = useState(() => new Set(readList(storageKey)));
  const [query, setQuery] = useState(''), [cursor, setCursor] = useState('');
  const [folded, setFolded] = useState(new Set<string>());
  const input = useRef<HTMLInputElement>(null), nav = useRef<HTMLElement>(null);
  const searching = !!query.trim();
  const tree = visibleMenuTree(me.menus, me.menuGroups, query);
  const saved = searching ? [] : favoriteMenus(tree, [...favorites.keys]);
  const history = searching ? [] : favoriteMenus(tree, recent).filter(isProgram);
  const group = me.menus.find(menu => menu.programId === active)?.group ?? '';

  useEffect(() => {
    if (!group) return;
    setOpened(previous => {
      const next = new Set(previous);
      let parent = '';
      for (const name of menuPath(group)) next.add(parent = parent ? parent + ' / ' + name : name);
      return next;
    });
  }, [group]);

  function search(value: string) {
    setQuery(value);
    setCursor('');
    setFolded(new Set());
    nav.current?.scrollTo(0, 0);
  }
  useEffect(() => { if (!expanded) search(''); }, [expanded]);

  function toggleFolder(path: string) {
    const next = new Set(searching ? folded : opened);
    if (next.has(path)) next.delete(path); else next.add(path);
    if (searching) { setFolded(next); setCursor(''); }
    else { setOpened(next); save(storageKey, [...next]); }
  }

  function keys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) {
      event.stopPropagation();
      return;
    }
    if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      search('');
      return;
    }
    if (!searching || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    const links = [...nav.current!.querySelectorAll<HTMLAnchorElement>('a[data-program-id]')].filter(link => link.getClientRects().length);
    if (!links.length) return;
    const index = links.findIndex(link => link.dataset.programId === cursor);
    if (event.key === 'Enter') { links[Math.max(0, index)].click(); return; }
    const next = event.key === 'ArrowDown' ? index + 1 : (index < 0 ? 0 : index) - 1;
    const link = links[(next + links.length) % links.length];
    setCursor(link.dataset.programId!);
    link.scrollIntoView({ block: 'nearest' });
  }

  function star(node: MenuNode) {
    const key = menuKey(node), selected = favorites.keys.has(key);
    const label = node.name + ' 즐겨찾기';
    return <button className="nav-star" type="button" aria-label={label} aria-pressed={selected}
      title={label + (selected ? ' 해제' : ' 추가')} onClick={() => favorites.toggle(key)}><Icon name="star" /></button>;
  }

  function render(nodes: MenuNode[], section = ''): React.ReactNode {
    return nodes.map(node => {
      const key = menuKey(node);
      if (isProgram(node)) return <li key={key} className="nav-row">
        <Link data-program-id={section ? undefined : node.programId} to={'/' + node.programId}
          className={'nav-link' + (cursor === node.programId ? ' nav-highlight' : '')}
          aria-current={node.programId === active ? 'page' : undefined}
          onClick={event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            if (query) search('');
            onNavigate();
          }}><span>{node.name}</span></Link>
        {star(node)}
      </li>;
      const path = section + node.path;
      const open = searching ? !folded.has(path) : opened.has(path);
      return <li key={key} data-menu-path={node.path}>
        <div className="nav-row">
          <button type="button" className="nav-folder" aria-expanded={open} onClick={() => toggleFolder(path)}>
            <span>{node.name}</span><Icon name="chevron" />
          </button>
          {star(node)}
        </div>
        <ul className="nav-children" hidden={!open}>{render(node.children, section)}</ul>
      </li>;
    });
  }

  function section(id: string, name: string, icon: string, items: MenuNode[]) {
    const open = opened.has(id);
    return <li className={'nav-' + id}>
      <button className="nav-folder nav-section" type="button" aria-expanded={open} onClick={() => toggleFolder(id)}>
        <Icon name={icon} /><span>{name}</span>{!!items.length && <small>{items.length}</small>}<Icon name="chevron" />
      </button>
      {open && (items.length ? <ul className="nav-children">{render(items, id + ':')}</ul>
        : <p className="nav-empty">메뉴 오른쪽 별을 눌러 추가하세요.</p>)}
    </li>;
  }

  return <>
    <div className="menu-search">
      <Icon name="search" />
      <input ref={input} id="program-find" type="search" aria-label="메뉴 검색" placeholder="메뉴 검색"
        autoComplete="off" enterKeyHint="go" spellCheck={false} aria-controls="nav" disabled={!me.menus.length}
        value={query} onChange={event => search(event.target.value)} onKeyDown={keys} />
      {query && <button type="button" aria-label="검색어 지우기" onClick={() => { search(''); input.current?.focus(); }}><Icon name="close" /></button>}
    </div>
    <nav ref={nav} id="nav" className="sidenav" aria-label="업무 메뉴">
      <div role="status" className={searching && !tree.length ? 'nav-empty' : 'nav-status'}>
        {searching && (!tree.length ? '검색 결과가 없습니다.' : me.menus.find(item => item.programId === cursor)?.name)}
      </div>
      <ul className="nav-tree">
        {!searching && section('favorites', '즐겨찾기', 'star', saved)}
        {render(tree)}
        {!!history.length && section('recent', '최근 열어본 메뉴', 'clock', history)}
      </ul>
    </nav>
  </>;
}
