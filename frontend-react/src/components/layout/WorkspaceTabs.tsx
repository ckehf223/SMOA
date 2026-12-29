import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useMenuNavigate } from '../../lib/menuRouter';
import { workspaceMenus } from '../../lib/menu';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useMe } from '../../hooks/useSession';
import { Icon, ProgramIcon } from '../ui/Icon';

type Props = {
  open: { id: string; key: string }[];
  current: string;
  home?: string;
  onClose: (id: string) => void;
};

export function WorkspaceTabs({ open, current, home, onClose }: Props) {
  const navigate = useMenuNavigate(), menus = workspaceMenus(useMe());
  const compact = useMediaQuery('(max-width: 760px)');
  const strip = useRef<HTMLDivElement>(null), tools = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const items = open.map(slot => ({ ...slot, name: menus.find(m => m.programId === slot.id)?.name ?? slot.id }));
  const hidden = !open.length || open.length === 1 && open[0].id === home;

  useLayoutEffect(() => {
    const root = strip.current!;
    if (hidden) return;
    const edges = () => {
      root.toggleAttribute('data-left', root.scrollLeft > 1);
      root.toggleAttribute('data-right', root.scrollLeft + root.clientWidth < root.scrollWidth - 1);
    };
    function reveal() {
      const active = root.querySelector('.workspace-tab:has([aria-current])');
      if (!active) return;
      const box = root.getBoundingClientRect(), tab = active.getBoundingClientRect();
      const pad = Math.min(16, Math.max(0, (box.width - tab.width) / 2));
      if (tab.left < box.left + pad) root.scrollLeft += tab.left - box.left - pad;
      else if (tab.right > box.right - pad) root.scrollLeft += tab.right - box.right + pad;
      edges();
    }
    const observer = new ResizeObserver(reveal);
    observer.observe(root);
    // 마우스 휠은 가로로 더 이동할 수 있을 때만 사용하고, 끝에서는 본문 스크롤을 허용한다.
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return;
      const position = root.scrollLeft;
      root.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      if (position !== root.scrollLeft) event.preventDefault();
    }
    reveal();
    root.addEventListener('scroll', edges);
    root.addEventListener('wheel', wheel, { passive: false });
    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', edges);
      root.removeEventListener('wheel', wheel);
    };
  }, [open, current, hidden]);

  useLayoutEffect(() => { setExpanded(false); }, [current, hidden]);
  useEffect(() => {
    if (!expanded) return;
    tools.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus();
    const outside = (event: Event) => {
      if (!tools.current?.contains(event.target as Node)) setExpanded(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [expanded]);

  function dismiss() {
    setExpanded(false);
    toggle.current?.focus({ preventScroll: true });
  }
  function select(id: string) {
    if (expanded) dismiss();
    if (id !== current) void navigate('/' + id);
    else strip.current?.querySelector('[aria-current]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function keys(event: KeyboardEvent<HTMLDivElement>, vertical = false) {
    if (vertical && event.key === 'Escape') { event.preventDefault(); dismiss(); return; }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-switch]')];
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : event.key === (vertical ? 'ArrowDown' : 'ArrowRight') ? (index + 1) % buttons.length
      : event.key === (vertical ? 'ArrowUp' : 'ArrowLeft') ? (index + buttons.length - 1) % buttons.length : -1;
    if (next >= 0) { event.preventDefault(); buttons[next].focus(); }
  }
  const closeAll = <button type="button" className="workspace-close-all" onClick={() => {
    setExpanded(false);
    onClose('*');
  }}>전체 닫기</button>;

  return <nav id="workspace-tabs" aria-label="열린 업무 화면" hidden={hidden}>
    <div className="workspace-strip" ref={strip} onKeyDown={event => keys(event)}>
      {items.map(({ id, key, name }) => <div className="workspace-tab" data-tab-id={id} key={key}>
        <button type="button" className="workspace-open" data-switch aria-current={id === current ? 'page' : undefined}
          title={name} onClick={() => select(id)}><ProgramIcon id={id} /><span>{name}</span></button>
        <button type="button" className="workspace-close" aria-label={name+' 탭 닫기'} title={name+' 탭 닫기'}
          onClick={() => onClose(id)}><Icon name="close" /></button>
      </div>)}
    </div>
    <div className="workspace-tools" ref={tools} onKeyDown={event => keys(event, true)}>
      <button type="button" className="workspace-list-toggle" ref={toggle} aria-label={'열린 탭 목록 ' + items.length + '개'}
        title="열린 탭 목록" aria-expanded={expanded} aria-controls="workspace-list" onClick={() => setExpanded(!expanded)}>
        <Icon name="layers" />{!compact && '열린 탭'}<strong>{items.length}</strong><Icon name={expanded ? 'down' : 'up'} />
      </button>
      <div className="workspace-list" id="workspace-list" hidden={!expanded}>
        <div className="workspace-list-head"><strong>열린 탭 {items.length}개</strong>{compact && closeAll}</div>
        <div className="workspace-choices">
          {expanded && items.map(({ id, key, name }) => <button type="button" key={key} data-switch
            aria-current={id === current ? 'page' : undefined} onClick={() => select(id)}>
            <ProgramIcon id={id} /><span>{name}</span>{id === current && <Icon name="check" />}
          </button>)}
        </div>
      </div>
    </div>
    {!compact && closeAll}
  </nav>;
}
