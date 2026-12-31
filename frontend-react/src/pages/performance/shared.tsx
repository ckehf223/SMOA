import '@legacy-css/performance-analysis.css';
import { useState, type ReactNode } from 'react';
import { PeriodFields, PeriodPresets, FilterForm } from '../../components/report/Report';
import { Button } from '../../components/ui/basic';
import { AgeFilter, currentWeek, emptyScope, scopeProblem, ScopeSelects, type Scope } from '../../domain/scope';
import { useFilters, type Filters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { useTabSearch } from '../../hooks/useWorkspace';
import { scopeFromUrl } from '../../domain/scope';
import { useBoot, type ReportQuery } from '../../hooks/useData';
import { reportNumber } from '../../lib/format';
import type { District } from '../../types/common';
import type { FilterOptions } from '../../types/performance';

export const base = (programId: string) => '/api/programs/' + programId;
export const countText = (value: number | null | undefined) => value !== null && value !== undefined && Number.isFinite(value) ? `${reportNumber(value)}건` : '—';
export const ratio = (count?: number | null, total?: number | null) => typeof count === 'number' && typeof total === 'number' && total > 0 ? 100 * count / total : null;
export const percent = (value: number | null) => value === null ? '—' : `${value.toFixed(1)}%`;

export function usePerformance() {
  const { programId } = useProgram();
  const initialDistricts = useBoot<District[]>(base(programId) + '/options'), initial = useBoot<FilterOptions>(base(programId) + '/data/filter-options');
  const params = useTabSearch();
  const [routed] = useState(() => scopeFromUrl(params, initialDistricts, initial));
  const defaults = { ...emptyScope, ...currentWeek(initial.weekStart) };
  const filters = useFilters<Scope>(programId, 'performance.filters', defaults, routed);
  const end = filters.applied.to;
  const options = useBoot<FilterOptions>(base(programId) + '/data/filter-options' + (end ? '?asOf=' + encodeURIComponent(end) : ''));
  const districts = end && options.districts?.every(d => d.name) ? options.districts : initialDistricts;
  return { districts, options, filters, view: params.get('view') };
}
export type Performance = ReturnType<typeof usePerformance>;

/** 선택을 바꾸면 바로 조회하고, 나이는 입력을 마쳤을 때 조회한다. */
export function PerformanceForm({ districts, options, filters, query, member, label, lookup, children }: Performance & { query: ReportQuery<unknown>; member?: boolean; label: string; /** 조회 단추를 기간 옆에 두는 화면. */ lookup?: boolean; children?: ReactNode }) {
  const { draft } = filters as Filters<Scope>;
  const change = (patch: Partial<Scope>) => { if (scopeProblem({ ...draft, ...patch })) filters.set(patch); else filters.submit(patch); };
  const pick = (from: string, to: string) => { if (!filters.submit({ from, to })) query.reload(); };
  const submit = <Button look="primary" type="submit" disabled={query.fetching}>조회</Button>;
  return <FilterForm filters={filters} query={query} className={'panel performance-filters performance-overview-filters' + (lookup ? ' finding-detail-filters' : '')} label={label} validate={() => scopeProblem(filters.draft)}>
    <fieldset className="report-period"><legend>조회 기간</legend><PeriodFields from={draft.from} to={draft.to} onChange={change} /></fieldset>{lookup && <div className="finding-detail-lookup">{submit}</div>}
    <div className="performance-scope-filters"><ScopeSelects scope={draft} onChange={change} options={options} districts={districts} member={member ? '인도자' : undefined} /></div>
    <AgeFilter scope={draft} onChange={filters.set} commit={change} />
    <div className="report-filter-actions"><PeriodPresets from={draft.from} to={draft.to} onPick={pick} options={{ weekStart: options.weekStart }} all />
      <Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>조건 초기화</Button>{!lookup && submit}{children}</div>
  </FilterForm>;
}

export interface Bar { label: string; district?: string; value: number; text: string; rate?: number | null }
export function Bars({ items, max }: { items: Bar[]; max?: number }) {
  const top = max ?? Math.max(1, ...items.map(item => Number.isFinite(item.value) ? item.value : 0));
  return <ul className="performance-bars">{items.map((item, index) => <li key={item.label + index}><div className="performance-bar-name"><strong>{item.label}</strong>{item.district && <small>{item.district}</small>}</div>
    <progress className="performance-bar-track" max={top} value={Number.isFinite(item.value) ? item.value : 0} aria-hidden="true" /><strong className="performance-bar-value">{item.text}</strong>
    {item.rate !== undefined && <span className="performance-bar-rate" title="직전 단계 신규 건수 대비 비율">{percent(item.rate)}</span>}</li>)}</ul>;
}
export const Insight = ({ className, title, text, action, children }: { className?: string; title: string; text?: string; action?: ReactNode; children: ReactNode }) => <section className={['performance-insight panel', className].filter(Boolean).join(' ')}>
  <header className="performance-insight-head"><div><h2>{title}</h2>{text && <p>{text}</p>}</div>{action}</header>{children}</section>;
