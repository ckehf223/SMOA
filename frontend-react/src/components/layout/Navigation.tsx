import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { useMe } from '../../hooks/useSession';
import { favoriteMenus, isProgram, menuKey, menuPath, readList, save, searchMenus, visibleMenuTree, type MenuNode } from '../../lib/menu';
import { Icon } from '../ui/Icon';

type Props = { active?: string; expanded: boolean; recent: string[]; favorites: Set<string>; onNavigate: () => void };
const tabs = [
  { id: 'menu', label: '메뉴', icon: 'menu' },
  { id: 'favorites', label: '즐겨찾기', icon: 'star' },
] as const;

export function Navigation({ active, expanded, recent, favorites, onNavigate }: Props) {
  const me = useMe();
  const [tab, setTab] = useState<'menu' | 'favorites'>('menu');
  const savedOnly = tab === 'favorites';
  const searchLabel = savedOnly ? '즐겨찾기 검색' : '메뉴 검색';
  const storageKey = 'smoa:open-menus:' + me.accountId;
  const [opened, setOpened] = useState(() => new Set(readList(storageKey)));
  const [query, setQuery] = useState(''), [cursor, setCursor] = useState('');
  const [folded, setFolded] = useState(new Set<string>());
  const input = useRef<HTMLInputElement>(null), nav = useRef<HTMLDivElement>(null);
  const searching = !!query.trim();
  const tree = savedOnly ? searchMenus(favoriteMenus(me.menus, [...favorites]), query)
    : visibleMenuTree(me.menus, me.menuGroups, query);
  const history = savedOnly || searching ? [] : favoriteMenus(me.menus, recent);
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

  // 접힌 메뉴를 다시 열거나 탭으로 이동했을 때 현재 화면이 목록 밖에 있으면 메뉴만 스크롤한다.
  useEffect(() => {
    if (!expanded || !active || searching) return;
    const frame = requestAnimationFrame(() => {
      const container = nav.current;
      const item = container?.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!container || !item?.getClientRects().length) return;
      const row = item.getBoundingClientRect(), area = container.getBoundingClientRect();
      if (row.top < area.top || row.bottom > area.bottom) {
        container.scrollTop += row.top - area.top - (area.height - row.height) / 2;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, expanded, searching, tab, group]);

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

  function switchTab(next: typeof tab) {
    if (next === tab) return;
    setTab(next);
    search('');
  }

  function tabKeys(event: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'menu' : event.key === 'End' ? 'favorites' : savedOnly ? 'menu' : 'favorites';
    switchTab(next);
    document.getElementById('nav-tab-' + next)?.focus();
  }

  function render(nodes: MenuNode[], isRecent = false): React.ReactNode {
    return nodes.map(node => {
      if (isProgram(node)) return <li key={node.programId} className="nav-row">
        <Link data-program-id={isRecent ? undefined : node.programId} to={'/' + node.programId}
          className={'nav-link' + (cursor === node.programId ? ' nav-highlight' : '')}
          aria-current={node.programId === active ? 'page' : undefined}
          onClick={event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            if (query) search('');
            onNavigate();
          }}><span>{node.name}</span></Link>
      </li>;
      const open = searching ? !folded.has(node.path) : opened.has(node.path);
      return <li key={menuKey(node)} data-menu-path={node.path}>
        <button type="button" className="nav-folder" aria-expanded={open} onClick={() => toggleFolder(node.path)}>
          <span>{node.name}</span><Icon name={open ? 'minus' : 'plus'} />
        </button>
        <ul className="nav-children" hidden={!open}>{render(node.children)}</ul>
      </li>;
    });
  }

  const recentOpen = opened.has('recent');
  return <>
    <div className="nav-switch" role="tablist" aria-label="메뉴 구분">
      {tabs.map(({ id, label, icon }) => <button type="button" key={id} role="tab" id={'nav-tab-' + id}
        aria-selected={tab === id} aria-controls="nav" tabIndex={tab === id ? 0 : -1}
        onClick={() => switchTab(id)} onKeyDown={tabKeys}><Icon name={icon} />{label}</button>)}
    </div>
    <div className="menu-search">
      <Icon name="search" />
      <input ref={input} id="program-find" type="search" aria-label={searchLabel} placeholder={searchLabel}
        autoComplete="off" enterKeyHint="go" spellCheck={false} aria-controls="nav" disabled={!me.menus.length}
        value={query} onChange={event => search(event.target.value)} onKeyDown={keys} />
      {query && <button type="button" aria-label="검색어 지우기" onClick={() => { search(''); input.current?.focus(); }}><Icon name="close" /></button>}
    </div>
    <div ref={nav} id="nav" role="tabpanel" className="sidenav" aria-labelledby={'nav-tab-' + tab}>
      <div role="status" className={!tree.length ? 'nav-empty' : 'nav-status'}>
        {tree.length ? me.menus.find(item => item.programId === cursor)?.name
          : searching ? '검색 결과가 없습니다.' : savedOnly ? '화면 오른쪽 위 별을 눌러 즐겨찾기에 추가하세요.' : '사용할 수 있는 메뉴가 없습니다.'}
      </div>
      <ul className={'nav-tree' + (savedOnly ? ' nav-favorites' : '')}>
        {render(tree)}
        {!!history.length && <li className="nav-recent">
          <button className="nav-folder" type="button" aria-expanded={recentOpen} onClick={() => toggleFolder('recent')}>
            <Icon name="clock" /><span>최근 열어본 메뉴</span><Icon name={recentOpen ? 'minus' : 'plus'} />
          </button>
          {recentOpen && <ul className="nav-children">{render(history, true)}</ul>}
        </li>}
      </ul>
    </div>
  </>;
}
