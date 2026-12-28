import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Icon } from '../../../components/ui/Icon';
import { toastError } from '../../../components/ui/toast';
import type { SheetView } from './query';
import type { ViewOrder } from './useViewOrder';
import { moveView } from './viewOrder';
import './viewTabs.css';

interface Props {
  views: SheetView[]; view: SheetView; order: ViewOrder; writable: boolean; panel: string; onPick: (key: string) => void;
}

export function ViewTabs({ views, view, order, writable, panel, onPick }: Props) {
  const list = useRef<HTMLDivElement>(null), source = useRef(''), scroll = useRef(0);
  const [gap, setGap] = useState(-1);
  const active = views.indexOf(view);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [view.key, active]);
  useEffect(() => () => cancelAnimationFrame(scroll.current), []);

  const move = (key: string, to: number) => {
    const keys = views.map(item => item.key), next = moveView(keys, key, to);
    if (writable && !order.busy && next !== keys) void order.save(next).catch(toastError);
  };
  const clear = () => {
    cancelAnimationFrame(scroll.current);
    setGap(-1);
  };
  const insertion = (x: number) => {
    const tabs = list.current!.children;
    for (let i = 0; i < tabs.length; i++) {
      const rect = tabs[i].getBoundingClientRect();
      if (x < rect.left + rect.width / 2) return i;
    }
    return tabs.length;
  };
  const dragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!source.current || order.busy) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    // 탭이 많으면 양쪽 가장자리에서 화면 밖의 탭까지 끌어갈 수 있게 한다.
    const { clientX: x, currentTarget: host } = event, rect = host.getBoundingClientRect();
    const speed = x < rect.left + 28 ? -7 : x > rect.right - 28 ? 7 : 0;
    cancelAnimationFrame(scroll.current);
    const tick = () => {
      const before = host.scrollLeft;
      host.scrollLeft += speed;
      setGap(insertion(x));
      if (host.scrollLeft !== before) scroll.current = requestAnimationFrame(tick);
    };
    tick();
  };
  return <div className="calling-sheet-view-group"><div ref={list} className="calling-sheet-view-tabs" role="tablist" aria-label="빠른 조회"
    onKeyDown={event => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (step && event.altKey && event.shiftKey) { event.preventDefault(); move(view.key, active + step); return; }
      const next = step ? (active + step + views.length) % views.length : event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : -1;
      if (next < 0) return;
      event.preventDefault(); onPick(views[next].key);
      list.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
    }}
    onDragOver={dragOver}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) clear(); }}
    onDrop={event => {
      if (!source.current) return;
      event.preventDefault();
      const from = views.findIndex(item => item.key === source.current), at = insertion(event.clientX);
      move(source.current, at > from ? at - 1 : at);
      source.current = ''; clear();
    }}
    onDragEnd={() => { source.current = ''; clear(); }}>
    {views.map((item, index) => <button key={item.key} type="button" role="tab" className="btn small"
      aria-controls={panel} aria-selected={item === view} aria-pressed={item === view} tabIndex={item === view ? 0 : -1}
      title={writable ? item.label + ' · 끌어서 모든 사용자의 보기 순서 변경' : item.label}
      aria-keyshortcuts={writable ? 'Alt+Shift+ArrowLeft Alt+Shift+ArrowRight' : undefined}
      draggable={writable && !order.busy} data-insert={gap === index ? 'before' : gap === views.length && index === gap - 1 ? 'after' : undefined}
      onDragStart={event => {
        source.current = item.key;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-smoa-view', item.key);
      }}
      onClick={() => onPick(item.key)}><Icon name="databaseTable" />{item.label}</button>)}
  </div></div>;
}
