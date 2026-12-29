import '@legacy-css/after-report.css';
import { useState } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { PageActions } from '../../components/ui/PageActions';
import { Page } from '../../components/layout/Page';
import { FilterForm, PeriodPresets, ReportStatus, column } from '../../components/report/Report';
import { Button, Field, Select, StatusTabs } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { DateInput } from '../../components/ui/DateInput';
import { PageSize, TablePagination } from '../../components/ui/Pagination';
import { currentWeek } from '../../domain/scope';
import { useBoot, useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { Analysis, viewNames, type AnalysisView } from './Analysis';
import { NameCorrection, ReportDetail, ReportEditor } from './Dialogs';
import { roleNames, rolePrograms } from './roles';

export default function AfterReport() {
  const { programId, permission, me } = useProgram(), base = '/api/programs/' + programId, all = programId === 'afterAll', organizer = programId === 'afterOrganizer', options = useBoot<Row>(base + '/options'), calendar = useCalendar(), url = useTabSearch();
  const choices = (options.districts as Row[]).map(row => [districtKey(row), row.label] as const), labels = new Map<string, string>(choices), labelOf = (row: Row) => labels.get(districtKey(row)) ?? row.districtCode ?? '미지정';
  const [routed] = useState(() => { const scope = districtKey({ regionCode: url.get('regionCode') ?? '', districtCode: url.get('districtCode') ?? '' }), found: Record<string, string> = labels.has(scope) ? { scope } : {}; for (const key of ['from', 'to', 'name']) if (url.has(key)) found[key] = url.get(key)!; return found; });
  const filters = useFilters(programId, 'after.filters', { ...currentWeek(calendar.weekStart), scope: '', name: '' }, routed, { ...currentWeek(calendar.weekStart), scope: '', name: '' }), { draft, applied } = filters;
  const params = queryString({ from: applied.from, to: applied.to, ...splitDistrict(applied.scope), name: all ? '' : applied.name });
  const [saved, setView] = useViewState<string>(programId, 'after.view', 'opinions'), [routedView, setRoutedView] = useState(url.get('tab')), wanted = routedView || saved, view = (all ? wanted in viewNames ? wanted : 'opinions' : 'records') as AnalysisView, records = view === 'records';
  const list = useServerList<Row>(programId + ':사후 보고 목록', base + '/page' + params, { fallback: 50, enabled: records }), analysis = useReport<Row>(records ? null : base + '/analysis' + params), query = records ? list.query : analysis;
  const [detail, setDetail] = useState<Row | null>(null), [renaming, setRenaming] = useState<Row | null>(null), [adding, setAdding] = useState(false);
  const canRename = (report: Row) => { const program = rolePrograms[report.role]; return !!program && (programId === program ? permission.write : !!me.permissions[program]?.write); };
  const pick = (from: string, to: string) => { if (!filters.submit({ from, to })) query.reload(); };
  return <Page bodyClass="after-report">{permission.write && !all && <PageActions><Button look="primary" icon="plus" onClick={() => setAdding(true)}>보고 등록</Button></PageActions>}
    <FilterForm filters={filters} query={query} className="panel row dashboard-reading-filters after-report-filters" label="사후 조회 조건"><fieldset className="report-period after-report-date-range"><legend>조회 기간</legend><div className="report-date-pair">
      <Field label="활동 시작일"><DateInput label="활동 시작일" value={draft.from} max={draft.to} onChange={from => filters.set({ from })} /></Field><Field label="활동 종료일"><DateInput label="활동 종료일" value={draft.to} min={draft.from} onChange={to => filters.set({ to })} /></Field></div></fieldset>
      <Field label="구역"><Select value={draft.scope} options={[['', '권한 내 전체 구역'], ...choices]} onValue={scope => filters.set({ scope })} /></Field>{!all && <Field label="인도자"><input type="search" placeholder="이름 일부 입력" maxLength={80} value={draft.name} onChange={event => filters.set({ name: event.target.value })} /></Field>}
      <div className="after-report-filter-actions"><PeriodPresets className="actions after-report-periods" daysFirst from={draft.from} to={draft.to} options={calendar} onPick={pick} /><div className="actions after-report-query-actions"><Button look="primary" type="submit" icon="search">조회</Button><Button onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></div></div></FilterForm>
    {all && <StatusTabs className="after-report-tabs" tabs={Object.entries(viewNames)} value={view} onChange={next => { setRoutedView(null); setView(next); }} label="전체 사후 보기" icons={{ opinions: 'activity', records: 'file', daily: 'activity', monthly: 'target', checklist: 'check', locations: 'file', slots: 'file' }} />}
    <ReportStatus query={query} loading={records ? '사후 보고를 조회하는 중입니다.' : '사후 보고를 집계하는 중입니다.'} />
    {query.data && <section className="panel after-report-list" aria-busy={query.fetching} inert={query.fetching || query.stale}>{records ? <><header className="after-report-list-header table-view-heading-row"><div className="after-report-list-title"><h3>사후 보고 목록</h3><span className="muted after-report-list-count">{list.total.toLocaleString('ko-KR')}건</span></div><div className="actions"><PageSize value={list.size} onChange={list.setSize} /></div></header>
      <DataTable<Row> id={programId + '.reports'} label="사후 보고 조회 결과" mobileCards paging={false} rows={list.items} rowKey={row => row.id} empty="조회 조건에 맞는 보고가 없습니다." columns={[column('date', '활동일'), column('district', '구역', labelOf), ...(all ? [column<Row>('role', '구분', row => roleNames[row.role])] : []), column('slot', '타임'), column('location', '활동 장소'), column('name', '성명', undefined, { className: 'mobile-record-primary' }), column('findings', organizer ? '전체 찾기' : '찾기'),
        column('actions', '관리', row => <div className="actions"><Button look="small" onClick={() => setDetail(row)}>상세 보기</Button>{canRename(row) && <Button look="small" onClick={() => setRenaming(row)}>이름 수정</Button>}</div>, { sort: false })]} />
      <TablePagination page={list.page} pages={list.pages} label="사후 보고 목록 페이지" busy={query.fetching} onPage={list.setPage} /></> : <><header className="after-report-list-header"><h3>{viewNames[view]}</h3></header><Analysis view={view} data={query.data as Row} /></>}</section>}
    {detail && <ReportDetail report={detail} options={options} district={labelOf(detail)} onClose={() => setDetail(null)} onRename={canRename(detail) ? () => { setRenaming(detail); setDetail(null); } : undefined} />}
    {renaming && <NameCorrection report={renaming} labelOf={labelOf} onClose={() => setRenaming(null)} onSaved={query.reload} />}{adding && <ReportEditor {...{ options, organizer, choices }} scope={draft.scope} base={base} onClose={() => setAdding(false)} onSaved={query.reload} />}</Page>;
}
