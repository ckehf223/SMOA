import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { logout } from '../../api/client';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { Workspace } from './Workspace';
import { useMe } from '../../hooks/useSession';
import { homeProgram, isProgram, menuPath, menuTree, type MenuNode } from '../../lib/menu';
import { clearViewState } from '../../lib/viewState';

import { Notice } from '../ui/basic';
import { Icon, ProgramIcon } from '../ui/Icon';
import { useBodyClass } from './AuthFrame';
import { DisplayControls } from './DisplayControls';
import { ProgramFinder } from './ProgramFinder';
import { SamdongAccount } from './SamdongAccount';

function readList(key: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : [];
  } catch { return []; }
}
const save = (key: string, value: unknown) => { try { localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)); } catch { /* 이번 방문에만 적용 */ } };

export function Shell() {
  useBodyClass('shell-body');
  const logoutGuard = useRef<(() => Promise<boolean>) | null>(null);
  const me = useMe(), client = useQueryClient(), navigate = useNavigate(), location = useLocation();
  const compact = useMediaQuery('(max-width: 760px)');
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('smoa-sidebar-collapsed') === 'true'; } catch { return false; } });
  const [open, setOpen] = useState(false), [peek, setPeek] = useState(false);
  const [popup, setPopup] = useState<'finder' | 'samdong' | null>(null);
  const [recent, setRecent] = useState(() => readList('smoa:recent-programs:' + me.accountId));
  const frame = useRef<HTMLDivElement>(null), sidebar = useRef<HTMLElement>(null), toggleButton = useRef<HTMLButtonElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const peekTimer = useRef(0);

  const home = homeProgram(me.menus);
  const requested = location.pathname.split('/')[1];
  const programId = requested || home;
  const program = me.menus.find(menu => menu.programId === programId);
  const path = program ? menuPath(program.group) : [];

  useEffect(() => { document.title = program ? `${program.name} · SMOA` : 'SMOA'; }, [program]);
  useEffect(() => { setOpen(false); setPeek(false); }, [location.key, compact]);
  useEffect(() => { if (open) closeButton.current?.focus({ preventScroll: true }); }, [open]);
  const remember = useCallback((id: string) => setRecent(previous => {
    const next = [id, ...previous.filter(item => item !== id)].slice(0, 5);
    save('smoa:recent-programs:' + me.accountId, next);
    return next;
  }), [me.accountId]);
  useEffect(() => { if (program) remember(program.programId); }, [program, remember]);

  const expanded = compact ? open : !collapsed || peek;
  const changeCollapsed = (next: boolean) => { setCollapsed(next); setPeek(false); save('smoa-sidebar-collapsed', String(next)); };
  const closePeek = () => {
    clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => { if (!frame.current?.matches(':hover') && !frame.current?.querySelector(':focus-visible')) setPeek(false); }, 180);
  };
  const closeMenu = () => { setOpen(false); requestAnimationFrame(() => toggleButton.current?.focus({ preventScroll: true })); };
  function keys(event: KeyboardEvent) {
    if (event.key === 'Escape' && (open || peek)) { event.preventDefault(); setPeek(false); if (open) closeMenu(); }
    if (event.key !== 'Tab' || !open) return;
    const items = [...sidebar.current!.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), select, summary')].filter(item => item.getClientRects().length);
    const edge = event.shiftKey ? items[0] : items.at(-1);
    if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? items.at(-1) : items[0])?.focus(); }
  }
  async function signOut() {
    if ((await logoutGuard.current?.()) === false) return;
    await logout().catch(() => {});
    clearViewState();
    client.clear();
    window.location.assign('/');
  }
  const toggleLabel = compact && open ? '메뉴 닫기' : '메뉴 열기', collapseLabel = collapsed ? '메뉴 고정하기' : '메뉴 접기';
  const toggle = <button ref={toggleButton} className="btn small nav-toggle" type="button" aria-controls="sidebar" aria-expanded={expanded} aria-label={toggleLabel} title={toggleLabel}
    onClick={() => compact ? setOpen(!open) : changeCollapsed(false)}><Icon name="grid" />{compact && <span>메뉴</span>}</button>;

  return <div className="shell" onKeyDown={keys}>
    <div ref={frame} id="sidebar-frame" className={`sidebar-frame${!compact && collapsed ? ' is-collapsed' : ''}${!compact && collapsed && peek ? ' is-peeking' : ''}`}
      onPointerEnter={event => { clearTimeout(peekTimer.current); if (!compact && collapsed && event.pointerType !== 'touch') setPeek(true); }} onPointerLeave={closePeek}
      onBlur={(event: FocusEvent) => { if (!event.currentTarget.contains(event.relatedTarget)) closePeek(); }}>
      <div className="nav-rail" hidden={compact || !collapsed}>{!compact && toggle}</div>
      <aside ref={sidebar} id="sidebar" className={`sidebar${open ? ' open' : ''}`} hidden={!compact && !expanded} inert={!expanded}
        {...(open ? { role: 'dialog', 'aria-modal': true, 'aria-label': '업무 메뉴' } : {})}>
        <div className="brand">
          <Link className="brand-home" to={home ? '/' + home : '/'} aria-label="SMOA 홈" title="홈으로 이동" onClick={() => setOpen(false)}>
            <img src="/assets/smoa.svg" className="brand-mark" alt="" width="36" height="36" />
            <span><strong className="brand-name">SMOA</strong><span className="brand-sub" lang="en">ACTIVITY WORKSPACE</span></span></Link>
          <button className="btn small nav-collapse" type="button" aria-label={collapseLabel} title={collapseLabel} aria-controls="sidebar" onClick={() => changeCollapsed(!collapsed)}><Icon name={collapsed ? 'chevron' : 'back'} /></button>
          <button ref={closeButton} className="btn small nav-close" type="button" aria-label="메뉴 닫기" onClick={closeMenu}>닫기</button>
        </div>
        <button id="program-find" className="btn small program-find" type="button" aria-haspopup="dialog" disabled={!me.menus.length}
          onClick={() => { setOpen(false); setPopup('finder'); }}><Icon name="search" /><span className="program-find-label">메뉴 검색</span></button>
        <div className="menu-heading"><span className="sidebar-caption">메뉴</span></div>
        <Navigation active={program?.programId} onNavigate={() => { setOpen(false); setPeek(false); }} />
        <div className="sidebar-bottom">
          {compact && <details className="mobile-display"><summary>화면 설정</summary><div className="top-status"><DisplayControls id="mobile" /></div></details>}
          <details className="sidebar-account" open={!compact || undefined}><summary>계정</summary>
            <div className="operator"><div className="operator-text"><strong>{me.displayName}</strong><small>{me.pkg?.name}</small></div>
              <div className="operator-actions">
                <button id="samdong-account" className="btn small" type="button" aria-haspopup="dialog" onClick={() => { setOpen(false); setPopup('samdong'); }}><Icon name="send" />내 텔레그램 연동</button>
                <Link className="btn small operator-password" to="/password"><Icon name="lock" /><span>비밀번호 변경</span></Link>
                <button id="logout" className="btn small" type="button" onClick={() => void signOut()}><Icon name="logout" />로그아웃</button>
              </div></div></details>
        </div>
      </aside>
    </div>
    <div className="nav-backdrop" aria-hidden="true" hidden={!open} onClick={closeMenu} />
    <div className="workarea" inert={open}>
      <header className="topbar">
        {compact && toggle}
        <div className="breadcrumb" aria-label="현재 위치">
          {program && <><span id="crumb-group">{path.join(' / ') || 'WORKSPACE'}</span><span id="crumb-separator" aria-hidden="true">/</span></>}
          <strong id="crumb">{program?.name ?? '접근 제한'}</strong></div>
        {!compact && <div className="top-status"><DisplayControls id="display" /></div>}
      </header>
      {program && me.packageActive && !me.noMenu ? <Workspace key={JSON.stringify([me.accountId,me.pkg,me.admin,me.permissions,me.menus,me.dataScope,me.actionScopes])} program={program} logoutGuard={logoutGuard} /> : <main id="main" className="main" tabIndex={-1}>
        {!me.packageActive ? <Notice kind="warn">권한 패키지가 비활성이거나 없습니다. 관리자에게 문의해 주세요.</Notice>
          : me.noMenu || !me.menus.length ? <Notice kind="warn">사용할 수 있는 프로그램이 없습니다. 관리자에게 권한 패키지 부여를 요청해 주세요.</Notice>
            : <Notice kind="error">이 프로그램을 열 권한이 없거나 사용할 수 없습니다.</Notice>}
      </main>}
    </div>
    {popup === 'finder' && <ProgramFinder menus={me.menus} recent={recent} onClose={() => setPopup(null)} onChoose={id => { setPopup(null); void navigate('/' + id); }} />}
    {popup === 'samdong' && <SamdongAccount onClose={() => setPopup(null)} />}
  </div>;
}

function Navigation({ active, onNavigate }: { active?: string; onNavigate: () => void }) {
  const me = useMe(), key = 'smoa:open-menus:' + me.accountId;
  const [opened, setOpened] = useState(() => new Set(readList(key)));
  const group = me.menus.find(menu => menu.programId === active)?.group ?? '';
  useEffect(() => {
    if (!group) return;
    setOpened(previous => {
      const next = new Set(previous);
      let parent = '';
      for (const name of menuPath(group)) next.add(parent = parent ? `${parent} / ${name}` : name);
      return next;
    });
  }, [group]);
  const toggle = (path: string, open: boolean) => setOpened(previous => {
    if (previous.has(path) === open) return previous;
    const next = new Set(previous);
    if (open) next.add(path); else next.delete(path);
    save(key, [...next]);
    return next;
  });
  const render = (nodes: MenuNode[], depth: number) => nodes.map(node => {
    if (isProgram(node)) return <li key={node.programId}><Link data-program-id={node.programId} className={`nav-link${depth ? '' : ' nav-link-root'}`} to={'/' + node.programId}
      aria-current={node.programId === active ? 'page' : undefined} onClick={onNavigate}><ProgramIcon id={node.programId} /><span>{node.name}</span></Link></li>;
    if (!hasProgram(node)) return null;
    return <li key={node.path}><details data-menu-path={node.path} className={`nav-group${depth ? ' nav-subgroup' : ''}`} open={opened.has(node.path)} onToggle={event => { event.stopPropagation(); toggle(node.path, event.currentTarget.open); }}>
      <summary><span className="nav-chevron" aria-hidden="true"><Icon name="chevron" /></span>{node.name}</summary>
      <ul className="nav-children">{render(node.children, depth + 1)}</ul></details></li>;
  });
  return <nav id="nav" className="sidenav" aria-label="업무 메뉴"><ul className="nav-tree">{render(menuTree(me.menus, me.menuGroups), 0)}</ul></nav>;
}
const hasProgram = (node: MenuNode): boolean => isProgram(node) || node.children.some(hasProgram);
