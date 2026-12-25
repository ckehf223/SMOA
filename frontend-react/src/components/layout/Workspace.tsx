import { Activity, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useBlocker, useLocation, useNavigate, useNavigationType } from 'react-router';
import { api, errorMessage, hasPendingSubmission } from '../../api/client';
import { toast } from '../ui/toast';
import { queryClient } from '../../api/queries';
import { useMe } from '../../hooks/useSession';
import { TabContext, type TabSession } from '../../hooks/useWorkspace';
import { clearViewState, readViewState, writeViewState } from '../../lib/viewState';
import { homeProgram } from '../../lib/menu';
import { ProgramPage } from '../../pages/ProgramPage';
import type { Me, MenuItem } from '../../types/auth';
import { Icon } from '../ui/Icon';
import { Button, Notice } from '../ui/basic';

type Slot = { id: string; key: string };
type Tab = Slot & { client: QueryClient; host: HTMLDivElement; session: TabSession };
const fresh = (id: string): Slot => ({ id, key: crypto.getRandomValues(new Uint32Array(3)).join('-') });
const access = (m: Me) => JSON.stringify([m.accountId, m.packageActive, m.pkg, m.admin, m.menus, m.permissions, m.dataScope, m.actionScopes]);
const storage = 'workspace';
const createTab = (slot: Slot, search: string): Tab => {
  const host = document.createElement('div');
  host.style.display = 'contents';
  const defaults = queryClient.getDefaultOptions().queries;
  const client = new QueryClient({ defaultOptions: { queries: { ...defaults, refetchOnMount: false, gcTime: Infinity } } });
  return { ...slot, client, host, session: { discard: false, search: new URLSearchParams(search) } };
};

// Keep the component state but remove the entire inactive subtree from document selectors,
// keyboard focus and form submission. Only offsets and menu identifiers survive a reload.
function Attach({ tab, main }: { tab: Tab; main: RefObject<HTMLElement | null> }) {
  useLayoutEffect(() => {
    const { host, id } = tab;
    main.current!.append(host);
    main.current!.focus({ preventScroll: true });
    const position = readViewState(id, 'scroll', { y: 0, x: 0, panels: [] as number[][] });
    const scrollables = () => Array.from(host.querySelectorAll<HTMLElement>('div, section, ul, nav, article, ol'));
    const save = () => {
      if (tab.session.discard || !host.querySelector('.program-page') || !readViewState<Slot[]>(storage, 'tabs', []).some(s => s.key === tab.key)) return;
      const panels = scrollables().flatMap((el, i) => el.scrollTop || el.scrollLeft ? [[i, el.scrollLeft, el.scrollTop]] : []);
      writeViewState(id, 'scroll', { y: scrollY, x: scrollX, panels });
    };
    const events = new AbortController();
    const observer = new ResizeObserver(() => restore());
    const stop = () => { observer.disconnect(); events.abort(); };
    function restore() {
      if (!host.isConnected || events.signal.aborted) return;
      window.scrollTo({ top: position.y, left: position.x, behavior: 'instant' });
      if (!host.querySelector('.program-page')) return;
      const nodes = scrollables();
      let complete = Math.abs(scrollY - position.y) < 2;
      for (const [i, left, top] of position.panels) {
        const el = nodes[i];
        el?.scrollTo({ left, top, behavior: 'instant' });
        if (!el || Math.abs(el.scrollLeft - left) > 1 || Math.abs(el.scrollTop - top) > 1) complete = false;
      }
      if (complete) stop();
    }
    for (const event of ['wheel', 'pointerdown', 'touchstart', 'keydown']) window.addEventListener(event, stop, { signal: events.signal, passive:true });
    observer.observe(main.current!);
    const frame = requestAnimationFrame(restore);
    const timeout = window.setTimeout(stop, 4000);
    window.addEventListener('pagehide', save);
    return () => {
      save(); stop(); cancelAnimationFrame(frame); clearTimeout(timeout);
      window.removeEventListener('pagehide', save);
      host.remove();
    };
  }, [main, tab]);
  return null;
}

function Panel({ tab, program, active, main }: { tab: Tab; program: MenuItem; active: boolean; main: RefObject<HTMLElement | null> }) {
  return <>
    {active && <Attach tab={tab} main={main} />}
    {createPortal(<Activity mode={active ? 'visible' : 'hidden'}>
      <QueryClientProvider client={tab.client}><TabContext value={tab.session}>
        <ProgramPage program={program} />
      </TabContext></QueryClientProvider>
    </Activity>, tab.host)}
  </>;
}

export function Workspace({ program, logoutGuard }: { program: MenuItem; logoutGuard: RefObject<(() => Promise<boolean>) | null> }) {
  const me = useMe(), auth = useQueryClient(), home = homeProgram(me.menus), id = program.programId;
  const route = useLocation(), navigate = useNavigate(), type = useNavigationType();
  const main = useRef<HTMLElement>(null), strip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Slot[]>(() => {
    const ids = new Set(me.menus.map(item => item.programId));
    const saved = readViewState<Slot[]>(storage, 'tabs', []);
    return Array.isArray(saved) ? saved.filter(t => typeof t?.key === 'string' && ids.delete(t.id)) : [];
  });
  const [tabs, setTabs] = useState<Tab[]>([]), [active, setActive] = useState('');
  const [failure, setFailure] = useState(''), [retry, setRetry] = useState(0);
  const last = useRef(''), visits = useRef(readViewState<Record<string,string>>(storage, 'visits', {}));
  const current = tabs.find(t => t.key === active);
  const save = (slots: Slot[]) => {
    setOpen(slots);
    writeViewState(storage, 'tabs', slots.map(({ id, key }) => ({id, key})));
  };
  const allow = async () => {
    if (hasPendingSubmission()) {
      toast('요청을 처리하고 있습니다. 완료 후 이동해 주세요.', 'info');
      return false;
    }
    if ((await current?.session.leave?.()) === false) return false;
    if (current && (document.querySelector('dialog[open]') || Array.from(current.host.querySelectorAll<HTMLInputElement>('input[type=password],input[type=file]')).some(el => el.value))) current.session.discard = true;
    return true;
  };
  useLayoutEffect(() => { logoutGuard.current = allow; return () => { logoutGuard.current = null; }; });
  const blocker = useBlocker(({currentLocation:a, nextLocation:b}) =>
    !!current && (a.pathname !== b.pathname || a.search !== b.search || !!b.state?.closeTab) &&
    (hasPendingSubmission() || !!current.session.leave || !!document.querySelector('dialog[open], input[type=file], input[type=password]')));
  const checking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || checking.current) return;
    checking.current = true;
    void allow().then(ok => ok ? blocker.proceed() : blocker.reset()).finally(() => { checking.current = false; });
  }, [blocker]);

  useLayoutEffect(() => {
    if (last.current === route.key && !retry) return;
    const controller = new AbortController();
    const enter = async () => {
      setFailure('');
      const close = type === 'REPLACE' && !visits.current[route.key] && route.state?.closeTab;
      let slots = open.filter(s => close !== '*' && s.id !== close);
      const previous = slots.find(s => s.id === id);
      if (type === 'POP' && visits.current[route.key] && visits.current[route.key] !== previous?.key) {
        void navigate('/' + home, { replace: true }); return;
      }
      const explicit = type !== 'POP' && !!route.search;
      const existing = !explicit && previous && tabs.find(t => t.key === previous.key && !t.session.discard);
      if (existing && existing !== current) {
        setActive('');
        const verified = await api.get<Me>('/api/auth/me', { signal:controller.signal });
        if (controller.signal.aborted) return;
        if (verified.passwordChangeRequired || access(verified) !== access(me)) {
          for (const tab of tabs) { tab.session.discard = true; tab.client.clear(); }
          clearViewState(); auth.setQueryData(['me'], verified);
          void navigate('/' + homeProgram(verified.menus), { replace:true });
          return;
        }
      }
      const slot = previous ?? fresh(id);
      if (!previous) slots = [...slots, slot];
      for (const removed of open) if (!slots.some(t => t.key === removed.key)) clearViewState(removed.id);
      if (explicit) clearViewState(id);
      const target = existing || createTab(slot,route.search);
      const kept = tabs.filter(t => t.id !== id && !t.session.discard && slots.some(s => s.key === t.key));
      for (const tab of tabs) if (tab !== target && !kept.includes(tab)) { tab.session.discard = true; tab.client.clear(); }
      last.current = route.key;
      visits.current = Object.fromEntries([...Object.entries(visits.current).slice(-199),[route.key, slot.key]]);
      writeViewState(storage, 'visits', visits.current);
      save(slots); setTabs([...kept, target]); setActive(target.key);
    };
    void enter().catch(err => { if (!controller.signal.aborted) setFailure(errorMessage(err)); });
    return () => controller.abort();
  }, [route.key, retry]);

  useLayoutEffect(() => {
    const root = strip.current, tab = root?.querySelector('[aria-current]')?.parentElement;
    if (!root || !tab) return;
    const box = root.getBoundingClientRect(), item = tab.getBoundingClientRect();
    if (item.left < box.left) root.scrollLeft += item.left - box.left;
    if (item.right > box.right) root.scrollLeft += item.right - box.right;
  }, [active, open]);
  const close = (key: string) => {
    const i = open.findIndex(s => s.id === key);
    if (key !== '*' && key !== id) {
      tabs.find(t => t.id === key)?.client.clear();
      setTabs(tabs.filter(t => t.id !== key)); clearViewState(key);
      save(open.filter(t => t.id !== key)); return;
    }
    const next = key === '*' ? home : open[i - 1]?.id ?? open[i + 1]?.id ?? home;
    void navigate('/' + next, { replace: true, state: { closeTab: key } });
  };
  return <>
    <main id="main" className="main" tabIndex={-1} ref={main} aria-busy={active ? undefined : true}>
      {failure && <><Notice kind="error">{failure}</Notice><Button onClick={() => setRetry(n => n+1)}>다시 시도</Button></>}
    </main>
    {tabs.map(tab => {
      const item = me.menus.find(m => m.programId === tab.id);
      return item && <Panel key={tab.key} program={item} tab={tab} active={tab.key === active} main={main} />;
    })}
    <nav id="workspace-tabs" aria-label="열린 업무 화면" hidden={!open.length || open.length === 1 && open[0].id === home}>
      <div className="workspace-strip" ref={strip}>{open.map(slot => {
        const name = me.menus.find(m => m.programId === slot.id)?.name;
        return <div className="workspace-tab" data-tab-id={slot.id} key={slot.key}>
          <button type="button" className="workspace-open" aria-current={slot.id === id ? 'page' : undefined} title={name} onClick={() => { if (id !== slot.id) void navigate('/'+slot.id); }}>{name}</button>
          <button type="button" className="workspace-close" aria-label={name+' 탭 닫기'} title={name+' 탭 닫기'} onClick={() => close(slot.id)}><Icon name="close" /></button>
        </div>;
      })}</div>
      <button type="button" className="workspace-close-all" onClick={() => close('*')}>전체 닫기</button>
    </nav>
  </>;
}
