import { fillGridSpace } from '@legacy/../js/grid-columns.js';
import {
  Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type HTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, type TdHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { compareGridValues, gridValue, isTotalLabel, nodeText, type GridValue } from '../../lib/grid';
import { PageSize, TablePagination, usePageSize } from './Pagination';

type Data = { [key: `data-${string}`]: string | number | boolean | undefined };
export interface Column<R> {
  key: string;
  label: string;
  head?: ReactNode;
  /** 묶음 제목. 배열이면 위에서 아래 순서의 여러 단계. */
  group?: string | string[];
  render?: (row: R, index: number) => ReactNode;
  /** 화면 문자열과 다른 기준으로 정렬할 때만 지정한다. */
  value?: (row: R) => GridValue | undefined;
  className?: string | ((row: R) => string | undefined);
  headClass?: string;
  cellProps?: (row: R) => TdHTMLAttributes<HTMLTableCellElement> & Data;
  /** 'page'는 서버가 정렬하는 표에서 지금 보이는 행만 정렬한다. */
  sort?: false | 'page';
  width?: number;
  rowHeader?: boolean;
  /** 제목 옆에 두는 열 필터 같은 작은 버튼. */
  headAction?: ReactNode;
  headProps?: Data & { 'aria-label'?: string; style?: CSSProperties };
  /** 화면에서만 감춘다. 순서와 너비 설정은 다른 탭과 함께 쓴다. */
  hidden?: boolean;
}
const TABLES = '.table-wrap > table, .table-scroll > table, .calling-sheet-scroll > table';
/**
 * 구역 안에 표가 하나이고 제목이 이미 있으면 건수와 표시 행 수를 그 제목 줄에 붙인다.
 * 제목은 다른 컴포넌트가 그리므로, 직접 만든 요소를 끼워 넣고 그 안에만 그린다.
 */
function useSectionHeading(viewport: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [slot] = useState(() => ({ count: document.createElement('span'), tools: document.createElement('div') }));
  const [joined, setJoined] = useState(false);
  useLayoutEffect(() => {
    const section = enabled ? viewport.current?.closest('section, article, dialog') : null;
    const heading = section && section.querySelectorAll(TABLES).length === 1
      ? section.querySelector(':scope > :is(h2,h3,h4), :scope > :is(header,[data-table-controls-host],.calling-report-head,.table-section-title) :is(h2,h3,h4)') : null;
    if (!heading) { slot.count.remove(); slot.tools.remove(); }
    else {
      const row = heading.closest('header,[data-table-controls-host],.calling-report-head');
      const host = row && row !== section && section!.contains(row) ? row : heading;
      slot.count.className = 'table-title-count-slot';
      slot.tools.className = 'table-view-controls';
      heading.classList.add('table-section-title');
      if (host !== heading) host.classList.add('table-view-heading-row');
      if (slot.count.parentElement !== heading) heading.append(slot.count);
      if (slot.tools.parentElement !== host) host.append(slot.tools);
    }
    setJoined(!!heading);
  });
  useLayoutEffect(() => () => { slot.count.remove(); slot.tools.remove(); }, [slot]);
  return joined ? slot : null;
}

export interface DataTableProps<R> {
  /** 보고서 표의 정렬 표시(↕). */
  reportSort?: boolean;
  /** 합계 행까지 건수에 넣는 화면. */
  countTotal?: boolean;
  /** 표시 행 수를 제목 줄의 단추보다 앞에 두는 화면. */
  actionsLast?: boolean;
  /** 건수를 보이지 않는 표. */
  uncounted?: boolean;
  /** 열 순서·너비·표시 행 수를 기억하는 키. */
  id: string;
  label: string;
  title?: ReactNode;
  heading?: 'h2' | 'h3' | 'h4';
  actions?: ReactNode;
  columns: Column<R>[];
  rows: readonly R[];
  rowKey: (row: R, index: number) => string | number;
  empty?: ReactNode;
  rowProps?: (row: R, index: number) => HTMLAttributes<HTMLTableRowElement> & Data;
  /** 정렬·페이지에서 제외하고 제자리에 두는 합계 행. */
  pinnedRow?: (row: R) => boolean;
  foot?: readonly R[];
  expand?: (row: R) => ReactNode;
  pin?: number;
  /** false 이면 서버 페이지 목록처럼 바깥에서 페이지를 관리한다. */
  paging?: boolean;
  className?: string;
  tableClass?: string;
  mobileCards?: boolean;
  /** 서버가 정렬하는 목록. 제목을 누르면 조회 조건만 바꾼다. */
  server?: { sort: string; dir: string; onSort: (key: string) => void };
  /** 이 열까지 고정한다. 좁은 화면에서는 들어가는 만큼만 고정한다. */
  pinThrough?: string;
  onPinLayout?: (layout: PinLayout) => void;
  /** 있으면 제목마다 고정 위치 선택 버튼을 겹쳐 보여준다. */
  onChoosePin?: (key: string) => void;
  /** 열을 줄이거나 감춰 남는 폭을 사용자가 조절하지 않은 열에 나눈다. */
  fill?: boolean;
  /** 공통 표 모양을 쓰지 않고 화면 전용 모양만 쓴다. */
  bare?: boolean;
  /** 단추로 열을 옮기는 화면에서 쓴다. */
  mover?: Ref<ColumnMover>;
}
/** 열을 순서의 몇 번째 자리로 옮긴다. */
export type ColumnMover = (key: string, position: number) => void;
export interface PinLayout { order: string[]; requested: number; count: number }

const MIN = 44, MIN_DEFAULT = 60, MAX = 1600;
const clampWidth = (width: number) => Math.max(MIN, Math.min(MAX, Math.round(width)));
interface Saved { order?: string[]; adjustments?: Record<string, number> }
const gridKey = (id: string) => 'smoa.react.grid.' + id;
function readSaved(id: string): Saved {
  try { return JSON.parse(localStorage.getItem(gridKey(id)) || '{}') ?? {}; } catch { return {}; }
}
const pathOf = (column: { group?: string | string[] }) => column.group === undefined ? [] : Array.isArray(column.group) ? column.group : [column.group];

interface HeadCell<R> { id: string; label: string; leaves: string[]; parent: string; depth: number; colSpan: number; rowSpan: number; column?: Column<R> }

/** 연속한 같은 묶음을 한 제목으로 합친 머리글 행을 만든다. */
function headRows<R>(columns: Column<R>[]): HeadCell<R>[][] {
  const depth = Math.max(0, ...columns.map(column => pathOf(column).length));
  const rows: HeadCell<R>[][] = Array.from({ length: depth + 1 }, () => []);
  let open: (HeadCell<R> | undefined)[] = [];
  for (const column of columns) {
    const path = pathOf(column);
    let parent = '';
    path.forEach((label, level) => {
      const id = parent + '/' + label;
      if (open[level]?.id === id) { open[level]!.leaves.push(column.key); open[level]!.colSpan++; }
      else {
        const cell: HeadCell<R> = { id, label, leaves: [column.key], parent, depth: level, colSpan: 1, rowSpan: 1 };
        rows[level].push(cell);
        open = [...open.slice(0, level), cell];
      }
      parent = id;
    });
    open = open.slice(0, path.length);
    rows[path.length].push({ id: 'leaf:' + column.key, label: column.label, leaves: [column.key], parent, depth: path.length, colSpan: 1, rowSpan: depth + 1 - path.length, column });
  }
  return rows;
}

/** 묶음이 끊기지 않는 순서만 받아들인다. */
function validOrder<R>(order: string[] | undefined, columns: Column<R>[], pin: number): string[] {
  const keys = columns.map(column => column.key);
  if (!order || order.length !== keys.length || new Set(order).size !== keys.length || order.some(key => !keys.includes(key))) return keys;
  if (order.slice(0, pin).some((key, index) => key !== keys[index])) return keys;
  const byKey = new Map(columns.map(column => [column.key, column]));
  const count = (list: Column<R>[]) => headRows(list).reduce((sum, row) => sum + row.length, 0);
  return count(order.map(key => byKey.get(key)!)) === count(columns) ? order : keys;
}

export function DataTable<R>(props: DataTableProps<R>) {
  const { id, label, title, heading: Heading = 'h3', actions, columns, rows, rowKey, empty = '표시할 자료가 없습니다.', rowProps, pinnedRow, foot,
    expand, pin = 0, paging = true, className = '', tableClass = '', mobileCards, reportSort, countTotal, actionsLast, uncounted, server, pinThrough, onPinLayout, onChoosePin, fill, bare, mover } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const [saved, setSaved] = useState(() => readSaved(id));
  const [sort, setSort] = useState<{ cell: string; direction: number } | null>(null);
  const [size, setSize] = usePageSize(id);
  const [page, setPage] = useState(1);

  const order = useMemo(() => {
    const previous = saved.order;
    // 구 콜링 표의 관리 열을 맨 앞의 행 메뉴로 교체하고 나머지 사용자 순서는 보존한다.
    const next = previous && columns[0]?.key === 'rowMenu' && previous.includes('management')
      ? ['rowMenu', ...previous.filter(key => key !== 'management')] : previous;
    return validOrder(next, columns, pin);
  }, [saved.order, columns, pin]);
  const ordered = useMemo(() => {
    const byKey = new Map(columns.map(column => [column.key, column]));
    return order.map(key => byKey.get(key)!);
  }, [order, columns]);
  const heads = useMemo(() => headRows(ordered), [ordered]);
  const cellValue = (column: Column<R>, row: R): GridValue => {
    const direct = column.value?.(row);
    if (direct !== undefined) return direct;
    return gridValue(nodeText(column.render ? column.render(row, 0) : (row as Record<string, unknown>)[column.key] as ReactNode));
  };
  const isPinned = (row: R) => pinnedRow ? pinnedRow(row)
    : isTotalLabel(nodeText(columns[0].render ? columns[0].render(row, 0) : (row as Record<string, unknown>)[columns[0].key] as ReactNode));

  const sorted = useMemo(() => {
    const sortColumns = sort ? heads.flat().find(cell => cell.id === sort.cell)?.leaves.map(key => columns.find(column => column.key === key)!) : undefined;
    const list = rows.map((row, index) => ({ row, index, pinned: isPinned(row), values: [] as GridValue[] }));
    if (!sort || !sortColumns) return list;
    const result: typeof list = [];
    let group: typeof list = [];
    const flush = () => {
      for (const item of group) item.values = sortColumns.map(column => cellValue(column, item.row));
      group.sort((a, b) => {
        for (let i = 0; i < sortColumns.length; i++) {
          const order = compareGridValues(a.values[i], b.values[i], sort.direction);
          if (order) return order;
        }
        return a.index - b.index;
      });
      result.push(...group);
      group = [];
    };
    for (const item of list) if (item.pinned) { flush(); result.push(item); } else group.push(item);
    flush();
    return result;
    // cellValue·isPinned 은 columns 와 pinnedRow 로만 달라진다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, columns, sort, heads, pinnedRow]);

  const data = sorted.filter(item => !item.pinned);
  const paged = paging && (countTotal ? sorted.length : data.length) > 10;
  const joined = useSectionHeading(viewport, paging && !title);
  const pages = paged ? Math.ceil(data.length / size) : 1;
  const signature = useMemo(() => rows.map((row, index) => rowKey(row, index)).join('\n'), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const previousData = useRef({ signature, sort });
  useEffect(() => {
    if (previousData.current.signature === signature && previousData.current.sort === sort) return;
    previousData.current = { signature, sort };
    setPage(1);
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [signature, sort]);
  const current = Math.min(page, pages);
  const visible = paged ? new Set(data.slice((current - 1) * size, current * size)) : null;
  const shown = visible ? sorted.filter(item => item.pinned || visible.has(item)) : sorted;

  function save(next: Saved) {
    setSaved(next);
    try { localStorage.setItem(gridKey(id), JSON.stringify(next)); } catch { /* 이번 화면에만 적용 */ }
  }
  const layout = useGridLayout({ viewport, table, order, heads, columns, adjustments: saved.adjustments ?? {}, pinThrough, onPinLayout, fill });
  const stuck = pinThrough === undefined ? pin : layout.pinned;

  const onServer = (cell: HeadCell<R>) => server && cell.column?.sort !== 'page';
  function toggleSort({ id: cell, column }: HeadCell<R>) {
    if (server && column?.sort !== 'page') return server.onSort(cell.replace(/^leaf:/, ''));
    setSort(sort?.cell !== cell ? { cell, direction: 1 } : sort.direction === 1 ? { cell, direction: -1 } : null);
  }
  function move(source: HeadCell<R>, target: HeadCell<R>, side: 'before' | 'after') {
    const rest = order.filter(key => !source.leaves.includes(key));
    const positions = target.leaves.map(key => rest.indexOf(key));
    const at = side === 'after' ? Math.max(...positions) + 1 : Math.min(...positions);
    const next = [...rest.slice(0, at), ...source.leaves, ...rest.slice(at)];
    if (validOrder(next, columns, pin) !== next) return false;
    save({ ...saved, order: next });
    return true;
  }
  useImperativeHandle(mover, () => (key, position) => {
    const cells = heads.flat(), at = order.indexOf(key), source = cells.find(cell => cell.id === 'leaf:' + key), target = cells.find(cell => cell.id === 'leaf:' + order[position]);
    if (!source || !target || at === position || !move(source, target, at < position ? 'after' : 'before')) return;
    requestAnimationFrame(() => table.current?.querySelector(`th[data-grid-column-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  });
  const lastShown = ordered.findLast(column => !column.hidden)?.key;
  const siblings = (cell: HeadCell<R>) => heads.flat().filter(other => other.parent === cell.parent && !other.column?.hidden).sort((a, b) => order.indexOf(a.leaves[0]) - order.indexOf(b.leaves[0]));
  const fixed = (cell: HeadCell<R>) => cell.leaves.some(key => order.indexOf(key) < pin);
  function resizeBy(cell: HeadCell<R>, original: number[], delta: number, commit: boolean) {
    const adjustments = { ...(saved.adjustments ?? {}) }, total = original.reduce((a, b) => a + b, 0);
    cell.leaves.forEach((key, index) => {
      const width = clampWidth(original[index] + delta * original[index] / total), change = width - layout.fitted(key);
      if (change || fill) adjustments[key] = change; else delete adjustments[key];
    });
    if (commit) save({ ...saved, adjustments }); else layout.apply(adjustments);
  }
  function headKeys(event: KeyboardEvent, cell: HeadCell<R>) {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const resizer = (event.target as HTMLElement).classList.contains('grid-resizer');
    if (resizer && event.key === 'Home') resetWidth(cell);
    else if (resizer && direction) resizeBy(cell, cell.leaves.map(layout.width), direction * (event.shiftKey ? 24 : 8), true);
    else if (direction && event.altKey && !fixed(cell)) {
      const list = siblings(cell), next = list[list.indexOf(list.find(other => other.id === cell.id)!) + direction];
      if (next) move(cell, next, direction < 0 ? 'before' : 'after');
    } else return;
    event.preventDefault();
  }
  function resetWidth(cell: HeadCell<R>) {
    const adjustments = { ...(saved.adjustments ?? {}) };
    for (const key of cell.leaves) delete adjustments[key];
    save({ ...saved, adjustments });
  }
  const suppressClick = useRef(false);
  function pointerDown(event: PointerEvent<HTMLTableCellElement>, cell: HeadCell<R>) {
    const target = event.target as HTMLElement, resizing = target.classList.contains('grid-resizer');
    if (!event.isPrimary || event.button !== 0 || (!resizing && (fixed(cell) || event.pointerType === 'touch'))) return;
    if (!resizing && target.closest('input, select, a, button:not(.grid-sort-button, .report-column-sort, [data-column-filter-key])')) return;
    const head = event.currentTarget, startX = event.clientX, pointer = event.pointerId, box = viewport.current!, startScroll = box.scrollLeft;
    const original = cell.leaves.map(layout.width);
    let dragging = false, drop: { node: HTMLElement; cell: HeadCell<R>; side: 'before' | 'after' } | null = null, delta = 0;
    const unmark = () => drop?.node.classList.remove('grid-drop-before', 'grid-drop-after');
    const controller = new AbortController();
    const moved = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (!dragging) {
        if (Math.abs(e.clientX - startX) < (resizing ? 2 : 5)) return;
        dragging = true;
        table.current!.classList.add(resizing ? 'grid-resizing' : 'grid-moving');
        head.classList.add('grid-active-column');
      }
      if (resizing) {
        delta = e.clientX - startX + (fixed(cell) ? 0 : box.scrollLeft - startScroll);
        resizeBy(cell, original, delta, false);
      } else {
        const bounds = box.getBoundingClientRect();
        if (e.clientX < bounds.left + 26) box.scrollLeft -= 12; else if (e.clientX > bounds.right - 26) box.scrollLeft += 12;
        const node = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('th[data-grid-cell]');
        const over = node && table.current!.contains(node) ? siblings(cell).find(other => other.id === node.dataset.gridCell) : undefined;
        unmark();
        drop = null;
        if (node && over && over.id !== cell.id && !fixed(over)) {
          const rect = node.getBoundingClientRect(), side = e.clientX < rect.left + rect.width / 2 ? 'before' as const : 'after' as const;
          drop = { node, cell: over, side };
          node.classList.add('grid-drop-' + side);
        }
      }
      if (e.cancelable) e.preventDefault();
    };
    const finish = (cancelled: boolean) => {
      controller.abort();
      unmark();
      table.current?.classList.remove('grid-moving', 'grid-resizing');
      head.classList.remove('grid-active-column');
      if (!dragging) return;
      suppressClick.current = true;
      setTimeout(() => { suppressClick.current = false; }, 0);
      if (cancelled) layout.apply(saved.adjustments ?? {});
      else if (resizing) resizeBy(cell, original, delta, true);
      else if (drop) move(cell, drop.cell, drop.side);
    };
    const options = { signal: controller.signal };
    window.addEventListener('pointermove', moved, { ...options, passive: false });
    window.addEventListener('pointerup', e => { if (e.pointerId === pointer) finish(false); }, options);
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointer) finish(true); }, options);
    window.addEventListener('blur', () => finish(true), options);
  }

  const sticky = (key: string): { 'data-grid-sticky'?: ''; style?: CSSProperties } => {
    const index = order.indexOf(key);
    return index < stuck && index >= 0 ? { 'data-grid-sticky': '', style: { ['--grid-sticky-left' as string]: `var(--grid-pin-${index}, 0px)` } } : {};
  };
  const renderRow = (row: R, index: number, key: string | number) => {
    const extra = expand?.(row);
    return <Fragment key={key}>
      <tr {...rowProps?.(row, index)}>{ordered.map((column, position) => {
        const Cell = column.rowHeader ? 'th' : 'td', props = column.cellProps?.(row), pinned = sticky(column.key);
        const classes = [typeof column.className === 'function' ? column.className(row) : column.className, props?.className].filter(Boolean).join(' ');
        return <Cell key={column.key} hidden={column.hidden} data-label={column.label} scope={column.rowHeader ? 'row' : undefined} data-grid-first={position === 0 ? '' : undefined}
          {...pinned} {...props} style={{ ...pinned.style, ...props?.style }} className={classes || undefined}>
          {column.render ? column.render(row, index) : (row as Record<string, unknown>)[column.key] as ReactNode}</Cell>;
      })}</tr>
      {extra && <tr className="table-expanded-row"><td colSpan={ordered.length}>{extra}</td></tr>}
    </Fragment>;
  };

  const count = !uncounted && <span className="table-view-count table-title-count" aria-live="polite">{(countTotal ? sorted.length : data.length).toLocaleString('ko-KR')}건</span>;
  const controls = paged && <div className="table-view-controls" role="group" aria-label={`${label} 표시 설정`}>
    <div className="table-view-actions"><PageSize value={size} onChange={next => { setSize(next); setPage(1); }} /></div></div>;
  return <>
    {title ? <div className="table-view-heading-row"><Heading className="table-section-title">{title}{count}</Heading>{actionsLast ? <>{controls}{actions}</> : <>{actions}{controls}</>}</div>
      : joined ? <>{createPortal(count, joined.count)}{createPortal(paged && <div className="table-view-actions"><PageSize value={size} onChange={next => { setSize(next); setPage(1); }} /></div>, joined.tools)}
        {actions && <div className="table-view-controls"><div className="table-view-actions">{actions}</div></div>}</>
      : paging && <div className="table-view-controls" role="group" aria-label={`${label} 표시 설정`}>
        <div className="table-section-title"><strong>{label}</strong>{count}</div>
        <div className="table-view-actions">{actions}{paged && <PageSize value={size} onChange={next => { setSize(next); setPage(1); }} />}</div></div>}
    <div ref={viewport} className={`table-wrap table-scroll-viewport ${mobileCards ? 'mobile-record-list ' : ''}${className}`.trim()} role="region" aria-label={label} tabIndex={0}>
      <table ref={table} className={`${bare ? '' : 'data '}smoa-grid ${tableClass}`.trim()} data-grid-fill={fill ? '' : undefined}>
        <colgroup>{ordered.map(({ key, hidden }) => <col key={key} data-col={key} hidden={hidden} />)}</colgroup>
        <thead>{heads.map((cells, level) => <tr key={level}>{cells.map(cell => {
          const sortable = cell.column ? cell.column.sort !== false : true, active = onServer(cell) ? ('leaf:' + server!.sort === cell.id ? server!.dir === 'desc' ? -1 : 1 : 0) : sort?.cell === cell.id ? sort.direction : 0;
          const content = cell.column?.head ?? cell.label, title = sortable ? <button type="button" className={reportSort ? 'report-column-sort' : 'grid-sort-button'} aria-label={`${cell.label} 정렬`} onClick={() => toggleSort(cell)}>{content}</button> : content;
          return <th key={cell.id} hidden={cell.column?.hidden} data-grid-cell={cell.id} data-grid-column-key={cell.column?.key} data-label={cell.label} scope={cell.colSpan > 1 || !cell.column ? 'colgroup' : 'col'}
            colSpan={cell.colSpan > 1 ? cell.colSpan : undefined} rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
            className={cell.column?.headClass} data-grid-first={cell.leaves[0] === order[0] ? '' : undefined}
            aria-sort={active === 1 ? 'ascending' : active === -1 ? 'descending' : undefined}
            {...(cell.column ? sticky(cell.column.key) : {})} {...cell.column?.headProps} data-calling-pin-boundary={cell.column && pinThrough === cell.column.key ? '' : undefined}
            onKeyDown={event => headKeys(event, cell)} onPointerDown={event => pointerDown(event, cell)}
            onClickCapture={event => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); } }}
            onClick={event => { if (sortable && !(event.target as HTMLElement).closest('button, input, select, a, .grid-resizer')) toggleSort(cell); }}>
            <div className="grid-heading-clip"><span className="grid-heading" data-measure={cell.id}
              title={cell.label + (sortable ? ' · 클릭하여 정렬' : '') + (fixed(cell) ? '' : ' · 끌어서 열 이동 (Alt + ←/→)')}>
              {cell.column?.headAction || cell.column?.headProps?.['data-width' as never] ? <div className="calling-sheet-column-head">{sortable ? title : <span>{title}</span>}{cell.column?.headAction}</div> : title}
            </span></div>
            <span className={`grid-resizer${cell.leaves.includes(lastShown!) ? ' grid-resizer-edge' : ''}`} role="separator" tabIndex={0}
              aria-orientation="vertical" aria-label={`${cell.label} 너비 조절`} title="끌어서 너비 조절 · 두 번 클릭하면 기본 너비" onDoubleClick={() => resetWidth(cell)} />
            {onChoosePin && cell.column && <button type="button" className="calling-sheet-pin-choice" aria-label={cell.label + '까지 고정'} aria-pressed={pinThrough === cell.column.key} onClick={event => { event.stopPropagation(); onChoosePin(cell.column!.key); }}>{cell.label}</button>}
          </th>;
        })}</tr>)}</thead>
        <tbody>
          {!rows.length && empty !== null && <tr><td colSpan={ordered.length} className="muted"><div className="grid-empty-message">{empty}</div></td></tr>}
          {shown.map(item => renderRow(item.row, item.index, rowKey(item.row, item.index)))}
        </tbody>
        {foot && foot.length > 0 && <tfoot>{foot.map((row, index) => renderRow(row, index, 'foot-' + index))}</tfoot>}
      </table>
    </div>
    {paged && <TablePagination page={current} pages={pages} label={`${label} 페이지 이동`} onPage={next => { setPage(next); if (viewport.current) viewport.current.scrollTop = 0; }} />}
  </>;
}

/** 제목 길이와 남는 폭으로 기본 너비를 정하고, 사용자가 끈 만큼만 더한다. */
function useGridLayout<R>({ viewport, table, order, heads, columns, adjustments, pinThrough, onPinLayout, fill = false }: {
  viewport: React.RefObject<HTMLDivElement | null>; table: React.RefObject<HTMLTableElement | null>;
  order: string[]; heads: HeadCell<R>[][]; columns: Column<R>[]; adjustments: Record<string, number>; pinThrough?: string; onPinLayout?: (layout: PinLayout) => void; fill?: boolean;
}) {
  const [pinned, setPinned] = useState(0);
  const state = useRef({ fitted: new Map<string, number>(), rendered: new Map<string, number>(), adjustments, order, heads, columns, pinThrough, onPinLayout, fill, sent: '' });
  Object.assign(state.current, { adjustments, order, heads, columns, pinThrough, onPinLayout, fill });

  const apply = useRef((next: Record<string, number>, measure = false) => {
    const box = viewport.current, node = table.current, now = state.current;
    if (!box || !node || !box.clientWidth) return;
    if (measure || !now.fitted.size) {
      const defaults = new Map(now.order.map(key => [key, MIN_DEFAULT]));
      const spans: { leaves: string[]; width: number }[] = [];
      const measured = new Map([...node.querySelectorAll<HTMLElement>('[data-measure]')].map(item => [item.dataset.measure!, item]));
      for (const cell of now.heads.flat()) {
        const item = measured.get(cell.id), head = item?.closest('th');
        if (!item || !head) continue;
        const style = getComputedStyle(head);
        const declared = cell.column?.width ?? (parseFloat(style.getPropertyValue('--grid-default-width')) || 0);
        const width = clampWidth(Math.max(MIN_DEFAULT, declared, item.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2
          + (item.querySelector('.report-column-sort') ? 28 : item.querySelector('.grid-sort-button') ? parseFloat(style.getPropertyValue('--grid-sort-gutter')) || 0 : 0)));
        if (cell.leaves.length === 1) defaults.set(cell.leaves[0], Math.max(defaults.get(cell.leaves[0])!, width));
        else spans.push({ leaves: cell.leaves, width });
      }
      for (const { leaves, width } of spans.sort((a, b) => a.leaves.length - b.leaves.length)) {
        const used = leaves.reduce((sum, key) => sum + defaults.get(key)!, 0);
        if (width > used) for (const key of leaves) defaults.set(key, defaults.get(key)! + Math.ceil((width - used) / leaves.length));
      }
      const preferred = [...defaults.values()].reduce((a, b) => a + b, 0);
      let spare = Math.max(0, Math.floor(box.clientWidth) - preferred - 1), weight = preferred;
      for (const [key, width] of defaults) {
        const extra = Math.round(spare * width / weight);
        weight -= width;
        spare -= extra;
        defaults.set(key, width + extra);
      }
      now.fitted = defaults;
    }
    const hidden = new Set(now.columns.filter(column => column.hidden).map(column => column.key));
    const widths = now.order.map(key => now.fill && hidden.has(key) ? 0 : key in next ? clampWidth((now.fitted.get(key) ?? MIN_DEFAULT) + next[key]) : now.fitted.get(key) ?? MIN_DEFAULT);
    if (now.fill) fillGridSpace(widths, Math.floor(box.clientWidth) - (getComputedStyle(node).borderCollapse === 'collapse' ? 1 : 0) - widths.reduce((a, b) => a + b, 0), new Set(now.order.flatMap((key, index) => key in next ? [index] : [])));
    let total = 0, pinned = 0;
    now.order.forEach((key, index) => {
      const width = widths[index];
      now.rendered.set(key, width);
      node.style.setProperty(`--grid-pin-${index}`, pinned + 'px');
      pinned += width;
      total += width;
    });
    for (const col of node.querySelectorAll<HTMLElement>(':scope > colgroup > col')) col.style.width = (now.rendered.get(col.dataset.col!) ?? MIN_DEFAULT) + 'px';
    node.style.width = total + 'px';
    if (now.pinThrough === undefined) return;
    const requested = now.order.indexOf(now.pinThrough) + 1;
    let count = 0, used = 0;
    for (const key of now.order.slice(0, requested)) { used += now.rendered.get(key)!; if (used > box.clientWidth - 100) break; count++; }
    const layout = { order: now.order, requested, count }, text = JSON.stringify(layout);
    if (now.sent !== text) { now.sent = text; setPinned(count); now.onPinLayout?.(layout); }
  });

  const headKey = heads.map(row => row.map(cell => cell.id + cell.label).join()).join('/');
  const hiddenKey = columns.filter(column => column.hidden).map(column => column.key).join();
  useLayoutEffect(() => { apply.current(adjustments, true); }, [headKey, adjustments, pinThrough, hiddenKey, fill]);
  useEffect(() => {
    let frame = 0, width = viewport.current!.offsetWidth;
    const observer = new ResizeObserver(() => {
      const next = viewport.current?.offsetWidth ?? 0;
      if (next === width) return;
      width = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => apply.current(state.current.adjustments, true));
    });
    observer.observe(viewport.current!);
    void document.fonts?.ready.then(() => apply.current(state.current.adjustments, true));
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [viewport]);
  return {
    pinned,
    fitted: (key: string) => state.current.fitted.get(key) ?? MIN_DEFAULT,
    width: (key: string) => state.current.rendered.get(key) ?? MIN_DEFAULT,
    apply: (next: Record<string, number>) => apply.current(next),
  };
}
