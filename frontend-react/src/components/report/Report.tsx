import '@legacy-css/reports-view.css';
import type { FormEvent, ReactNode } from 'react';
import { createContext, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../api/client';
import type { Filters } from '../../hooks/useFilters';
import type { ReportQuery } from '../../hooks/useData';
import { adjacentWeek, calendarPeriod, type CalendarOptions, type PeriodKind } from '../../lib/dates';
import { useProgram } from '../../hooks/useSession';
import type { Values } from '../../lib/query';
import { Button, Field, LoadError, Notice } from '../ui/basic';
import { DateInput } from '../ui/DateInput';
import { DataTable, type Column, type DataTableProps } from '../ui/DataTable';
import { Icon } from '../ui/Icon';
import { toastError } from '../ui/toast';

export type { Column };
/** 기존 column(key, label, render) 순서를 그대로 쓰는 짧은 열 정의. */
export const column = <R,>(key: string, label: string, render?: (row: R, index: number) => ReactNode, extra: Partial<Column<R>> = {}): Column<R> =>
  ({ key, label, render, ...extra });

/** plain 은 기존 화면이 보고서용 정렬 표시와 가로 안내를 쓰지 않는 표에 지정한다. */
export function ReportGrid<R>({ title, columns, rows, empty, rowKey = (_row, index) => index, plain = false, hint = !plain, ...rest }:
  { plain?: boolean; hint?: boolean; title: string; columns: Column<R>[]; rows: readonly R[]; empty?: ReactNode; rowKey?: DataTableProps<R>['rowKey'] } & Partial<Omit<DataTableProps<R>, 'title' | 'label'>>) {
  const { programId } = useProgram();
  const grid = <DataTable<R> id={`${programId}.${title.replace(/\d+/g, '#')}.${columns.length}`} label={title} columns={columns} rows={rows} rowKey={rowKey} empty={empty} reportSort={!plain} {...rest} />;
  if (!hint || columns.length < 6 || !rows.length) return grid;
  return <div className="report-wide-grid"><p className="muted report-scroll-hint">표를 옆으로 밀어 나머지 열 보기</p>{grid}</div>;
}

export function ReportTable<R>({ description, className = '', ...props }: { description?: ReactNode; className?: string } & Parameters<typeof ReportGrid<R>>[0]) {
  return <section className={`report-block ${className}`.trim()}><div className="table-view-heading-row" data-table-controls-host=""><h3>{props.title}</h3></div>{description && <p className="muted">{description}</p>}<ReportGrid<R> {...props} /></section>;
}

/** 탭이 있는 화면은 조회 조건을 탭 위의 한 자리에 모은다. 자리가 없으면 그 자리에 그대로 그린다. */
const FilterHost = createContext<HTMLElement | null | undefined>(undefined);
export function FilterHostProvider({ children }: { children: (slot: ReactNode) => ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  return <FilterHost value={host}>{children(<div className="status-query-host"><div className="status-filter-panel" ref={setHost} /></div>)}</FilterHost>;
}
export function FilterPlace({ children }: { children: ReactNode }) {
  const host = useContext(FilterHost);
  return host === undefined ? children : host && createPortal(children, host);
}

export function ReportCards({ label, values, className = '' }: { label: string; className?: string; values: (readonly [string, ReactNode, ReactNode?, string?])[] }) {
  return <section className={`report-cards ${className}`.trim()} aria-label={label}>{values.map(([title, value, detail, glyph]) => <article key={title} className="report-card">
    <h3>{title}{glyph && <Icon name={glyph} />}</h3><strong>{value}</strong>{detail && <small>{detail}</small>}</article>)}</section>;
}

const presets: [string, PeriodKind][] = [['금주', 'week'], ['금월', 'month'], ['어제', 'yesterday'], ['오늘', 'today'], ['전체', 'all']];

/** 이전·다음 주와 빠른 기간 버튼. 고르면 바로 조회한다. */
export function PeriodPresets({ from, to, onPick, options = {}, all = false, extra, className = 'report-presets', highlight, daysFirst }: {
  from: string; to: string; onPick: (from: string, to: string) => void; options?: CalendarOptions; all?: boolean; extra?: ReactNode;
  /** 어제·오늘을 금주·금월보다 먼저 두는 화면. */ daysFirst?: boolean;
  className?: string; /** 지금 조건과 같은 기간 버튼을 눌린 상태로 표시한다. */ highlight?: boolean;
}) {
  const { weekStart = 0, today, maxDate } = options;
  const cap = ([start, end]: [string, string]): [string, string] => [start, maxDate && end > maxDate ? maxDate : end];
  const week = (offset: number, label: string) => {
    const range = adjacentWeek(from, to, offset, weekStart, today);
    return <Button look="small" disabled={!!maxDate && range[0] > maxDate} onClick={() => onPick(...cap(range))}>{label}</Button>;
  };
  return <div className={className} role="group" aria-label="빠른 기간 선택">
    {week(-1, '이전 주')}{week(1, '다음 주')}
    {(daysFirst ? [presets[2], presets[3], presets[0], presets[1], presets[4]] : presets).filter(([, kind]) => all || kind !== 'all').map(([label, kind]) =>
      <Button key={kind} look="small" aria-pressed={highlight ? cap(calendarPeriod(kind, weekStart, today)).join() === [from, to].join() : undefined}
        onClick={() => onPick(...cap(calendarPeriod(kind, weekStart, today)))}>{label}</Button>)}
    {extra}</div>;
}

export function PeriodFields({ from, to, onChange, required, max, dash }: { dash?: boolean; from: string; to: string; onChange: (patch: { from?: string; to?: string }) => void; required?: boolean; max?: string }) {
  return <div className="report-date-pair">
    <Field label="시작일"><DateInput label="시작일" value={from} max={to || max} required={required} onChange={value => onChange({ from: value })} /></Field>{dash && <span aria-hidden="true">—</span>}
    <Field label="종료일"><DateInput label="종료일" value={to} min={from} max={max} required={required} onChange={value => onChange({ to: value })} /></Field></div>;
}

export function ReportPeriod({ from, to, onChange, onPick, options, all, required, presets: showPresets = true, daysFirst }: {
  from: string; to: string; onChange: (patch: { from?: string; to?: string }) => void; onPick: (from: string, to: string) => void;
  options?: CalendarOptions; all?: boolean; required?: boolean; presets?: boolean; daysFirst?: boolean;
}) {
  return <fieldset className="report-period"><legend>조회 기간</legend>
    <PeriodFields from={from} to={to} onChange={onChange} required={required} max={options?.maxDate} />
    {showPresets && <PeriodPresets daysFirst={daysFirst} from={from} to={to} onPick={onPick} options={options} all={all} />}</fieldset>;
}

/** 조건이 그대로일 때 조회를 누르면 최신 자료로 다시 읽는다. */
export function FilterForm<T extends Values>({ filters, query, className = 'row dashboard-reading-filters', label, children, validate, hidden }: {
  filters: Filters<T>; query: Pick<ReportQuery<unknown>, 'reload'>; className?: string; label?: string; children: ReactNode; validate?: () => string | undefined; hidden?: boolean;
}) {
  const [invalid, setInvalid] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    const { from, to } = filters.draft;
    const problem = validate?.() ?? (from && to && from > to ? '시작일은 종료일 이전으로 선택해 주세요.' : '');
    setInvalid(problem || '');
    if (!problem && !filters.submit()) query.reload();
  }
  return <FilterPlace><form className={className} aria-label={label} onSubmit={submit} hidden={hidden}>{children}{invalid && <Notice kind="error">{invalid}</Notice>}</form></FilterPlace>;
}

export function ReportStatus({ query, loading = '자료를 조회하는 중입니다.' }: { query: ReportQuery<unknown>; loading?: ReactNode }) {
  if (query.error && !query.fetching) return <LoadError error={query.error} retry={query.reload} previous={query.data !== undefined} />;
  return query.fetching ? <div className="business-status"><Notice>{loading}</Notice></div> : null;
}

export function Segments<K extends string>({ items, value, onChange, label, className = 'report-segments', size = 'small' }: {
  items: readonly (readonly [K, string])[]; value: K; onChange: (value: K) => void; label: string; className?: string; size?: string;
}) {
  return <div className={className} role="group" aria-label={label}>{items.map(([key, text]) =>
    <Button key={key} look={size} aria-pressed={key === value} onClick={() => onChange(key)}>{text}</Button>)}</div>;
}

/** 역할 버튼 모양의 화면 전환(기존 styleStatusTabs 와 같은 표시). */
export function ViewTabs<K extends string>({ items, value, onChange, label, className = '' }: {
  items: readonly (readonly [K, string])[]; value: K; onChange: (value: K) => void; label: string; className?: string;
}) {
  const glyph = (text: string) => /목표|실적/.test(text) ? 'target' : /활동|참여|주관자|인력|성장/.test(text) ? 'activity'
    : /단계|추이|시간/.test(text) ? 'flow' : /기록|체크/.test(text) ? 'file' : 'grid';
  return <div className={`${className} status-tabs status-tabs-count-${items.length}`.trim()} role="group" aria-label={label}>{items.map(([key, text]) =>
    <button key={key} type="button" className="btn" aria-pressed={key === value} onClick={() => onChange(key)}><Icon name={glyph(text)} /><span>{text}</span></button>)}</div>;
}

export function ExportButton({ url, filename, label = '엑셀 내보내기', disabled, look = '', body, plain }: { url: string | null; filename: string; label?: string; disabled?: boolean; look?: string; plain?: boolean; body?: () => unknown }) {
  const { permission } = useProgram();
  const [busy, setBusy] = useState(false);
  if (!permission.export) return null;
  return <Button look={look} icon={plain ? undefined : 'download'} disabled={disabled || busy || !url} onClick={async () => {
    setBusy(true);
    try { await api.download(url!, filename, body?.()); } catch (error) { toastError(error); }
    setBusy(false);
  }}>{label}</Button>;
}
