import { useId, type ReactNode } from 'react';
import type { useCalendar } from '../../hooks/useData';
import type { ServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { calendarPeriod, adjacentWeek, type PeriodKind } from '../../lib/dates';
import { districtKey } from '../../lib/districts';
import type { District, Row } from '../../types/common';
import { Button, LoadError } from '../../components/ui/basic';
import { DataTable, type Column } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { PageSize, TablePagination } from '../../components/ui/Pagination';

export const districtOptions = (districts: District[]) => districts.map(row => [districtKey(row), [row.regionName, row.districtName || row.name].filter(Boolean).join(' / ')] as const);
export function districtLabeler(options: readonly (readonly [string, string])[]) { const names = new Map(options); return (row: Row) => names.get(districtKey(row)) || (districtKey(row) ? '구역 정보 없음' : '구역 미지정'); }
export const statusLabels: Record<string, string> = { active: '진행', dropped: '탈락' };

export function RecordDialog({ title, head, children, onClose, locked }: { title: ReactNode; head?: (title: ReactNode) => ReactNode; children: ReactNode; onClose: () => void; locked?: boolean }) {
  const id = useId(), heading = <h3 id={id} tabIndex={-1} data-autofocus className={head ? undefined : 'record-form-title'}>{title}</h3>;
  return <Dialog className="record-dialog" labelledBy={id} onClose={onClose} locked={locked}><section className="record-form">{head ? head(heading) : heading}{children}</section><Button look="record-dialog-close ghost" aria-label="닫기" disabled={locked} onClick={onClose}>×</Button></Dialog>;
}
export const DetailGrid = ({ entries }: { entries: (readonly [string, unknown])[] }) => <dl className="record-detail-grid">{entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === '' || value == null ? '—' : String(value)}</dd></div>)}</dl>;

/** 이전·다음 주와 빠른 기간. 현재 조건과 같은 기간이면 눌린 상태로 보인다. */
export function PeriodBar({ from, to, calendar, onPick, onReset }: { from: string; to: string; calendar: ReturnType<typeof useCalendar>; onPick: (from: string, to: string) => void; onReset: () => void }) {
  const kinds: [string, PeriodKind][] = [['어제', 'yesterday'], ['오늘', 'today'], ['금주', 'week'], ['금월', 'month'], ['전체', 'all']], week = (offset: number) => onPick(...adjacentWeek(from, to, offset, calendar.weekStart, calendar.today));
  return <div className="record-period-bar" role="group" aria-label="빠른 기간 선택"><Button look="small" onClick={() => week(-1)}>이전 주</Button><Button look="small" onClick={() => week(1)}>다음 주</Button>{kinds.map(([label, kind]) => { const range = calendarPeriod(kind, calendar.weekStart, calendar.today); return <Button key={kind} look="small" aria-pressed={range[0] === from && range[1] === to} onClick={() => onPick(...range)}>{label}</Button>; })}
    <Button look="small ghost" onClick={onReset}>조건 초기화</Button></div>;
}

export function RecordList({ list, title, bare, help, unit, columns, empty, onOpen }: { list: ServerList<Row>; title: string; /** 기존 화면처럼 제목 없이 건수만 보인다. */ bare?: boolean; help?: string; unit: string; columns: Column<Row>[]; empty?: string; onOpen?: (row: Row) => void }) {
  const { programId } = useProgram(), { query } = list;
  const total = <span className="record-list-count" role="status">{list.total.toLocaleString('ko-KR') + unit}</span>;
  return <><div className="record-list-status">{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!query.data} /> : query.fetching && <p className="muted" role="status">목록을 불러오는 중…</p>}</div>
    {query.data && <section className="panel record-list" tabIndex={-1}><header className="record-list-head table-view-heading-row">{bare ? total : <div><h3>{title} {total}</h3>{help && <p className="muted">{help}</p>}</div>}<PageSize value={list.size} onChange={list.setSize} /></header>
      <div aria-busy={query.fetching} inert={programId === 'people' && (query.fetching || query.stale)}><DataTable<Row> id={`${programId}.${title}`} label={title} className="record-table" mobileCards paging={false} rows={list.items} rowKey={(row, index) => row.id ?? index} columns={columns} empty={empty}
        rowProps={onOpen && (row => ({ className: 'record-table-row', onDoubleClick: event => { if (!(event.target as HTMLElement).closest('button, a, input, select')) onOpen(row); } }))} /><TablePagination page={list.page} pages={list.pages} label={title + ' 페이지'} busy={query.fetching} onPage={list.setPage} /></div></section>}</>;
}
