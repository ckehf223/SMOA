import { useListPage } from '../../hooks/useListPage';
import { useState, type ReactNode } from 'react';

export const TABLE_PAGE_SIZES = [10, 25, 50, 100];
const PREFIX = 'smoa.table.page-size.';

export function usePageSize(key: string, fallback = 25, allowed = TABLE_PAGE_SIZES) {
  const [size, setSize] = useState(() => {
    let saved = 0;
    try { saved = Number(localStorage.getItem(PREFIX + key)); } catch { /* 기본값 사용 */ }
    return allowed.includes(saved) ? saved : allowed.includes(fallback) ? fallback : allowed[0];
  });
  const update = (next: number) => {
    setSize(next);
    try { localStorage.setItem(PREFIX + key, String(next)); } catch { /* 이번 화면에만 적용 */ }
  };
  return [size, update] as const;
}

export function PageSize({ value, onChange, allowed = TABLE_PAGE_SIZES, disabled }: { value: number; onChange: (size: number) => void; allowed?: number[]; disabled?: boolean }) {
  return <label className="table-page-size"><span>표시 행 수</span>
    <select value={value} disabled={disabled} onChange={event => onChange(Number(event.target.value))}>
      {allowed.map(size => <option key={size} value={size}>{size}행</option>)}
    </select></label>;
}

/** 받아 둔 행을 나눠 보여 주고, 표시 행 수는 행이 적어도 항상 보이는 표에 쓴다. */
export function useClientPages<R>(key: string, rows: readonly R[], label: string, fallback?: number, condition = '') {
  const [size, setSize] = usePageSize(key, fallback), [asked, setPage] = useListPage(key, condition);
  const pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(asked, pages);
  return { visible: rows.slice((page - 1) * size, page * size), sizer: <PageSize value={size} onChange={next => { setSize(next); setPage(1); }} />,
    pager: <TablePagination page={page} pages={pages} label={label} onPage={setPage} /> };
}

/** 페이지 번호는 1부터 시작한다. */
export function TablePagination({ page, pages, onPage, label = '표 페이지 이동', busy }:
  { page: number; pages: number; onPage: (page: number) => void; label?: string; busy?: boolean }) {
  if (pages < 2) return null;
  const button = (target: number, text: string, name: string, extra = false) => <button key={name} type="button"
    className={`btn small${extra ? ' table-page-extra' : ''}`} aria-label={name} aria-current={text === String(page) ? 'page' : undefined}
    disabled={target < 1 || target > pages} onClick={() => { if (target !== page && !busy) onPage(target); }}>{text}</button>;
  const number = (target: number, extra = false) => button(target, String(target), `${target}페이지`, extra);
  const gap = (key: string) => <span key={key} className="table-page-extra table-page-gap" aria-hidden="true">…</span>;
  const first = Math.max(1, Math.min(page - 2, pages - 4)), last = Math.min(pages, first + 4);
  const items: ReactNode[] = [button(page - 1, '‹', '이전 페이지')];
  if (first > 1) items.push(number(1, true));
  if (first === 3) items.push(number(2, true));
  if (first > 3) items.push(gap('before'));
  for (let target = first; target <= last; target++) items.push(number(target));
  if (last < pages - 2) items.push(gap('after'));
  if (last === pages - 2) items.push(number(pages - 1, true));
  if (last < pages) items.push(number(pages, true));
  items.push(button(page + 1, '›', '다음 페이지'));
  return <nav className="table-view-pagination" aria-label={label} aria-busy={busy}>{items}</nav>;
}
