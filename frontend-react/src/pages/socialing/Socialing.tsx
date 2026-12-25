import { useCallback } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, ReportCards, ReportPeriod, ReportStatus, ReportTable, column } from '../../components/report/Report';
import { Badge, Button, Field, Select } from '../../components/ui/basic';
import { useClientPages } from '../../components/ui/Pagination';
import { DataTable } from '../../components/ui/DataTable';
import { currentWeek, districtChoices } from '../../domain/scope';
import { useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { districtKey, splitDistrict } from '../../lib/districts';
import { reportNumber } from '../../lib/format';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';

const rate = (row: Row) => row.total ? `${(100 * row.converted / row.total).toFixed(1)}%` : '—', district = (row: Row) => [row.regionName, row.districtName].filter(Boolean).join(' / ') || '—', programName = (row: Row) => row.programName || '모임 미지정';

/** 소셜링 명단과 소셜링 통계. 같은 조회 조건을 쓴다. */
export default function Socialing() {
  const { programId } = useProgram(), stats = programId === 'socialingStats', calendar = useCalendar(), base = '/api/programs/' + programId, url = useTabSearch();
  const defaults = { ...currentWeek(calendar.weekStart), programId: '', district: '', q: '', socialStatus: '' };
  const routed = useCallback(() => { const values: Partial<typeof defaults> = {}; for (const key of ['from', 'to', 'programId', 'q', 'socialStatus'] as const) if (url.has(key)) values[key] = url.get(key)!;
    if (url.get('regionCode') && url.get('districtCode')) values.district = districtKey({ regionCode: url.get('regionCode')!, districtCode: url.get('districtCode')! }); return values; }, [url]);
  const filters = useFilters(programId, 'filters', defaults, routed()), { draft, applied } = filters;
  const params = queryString({ from: applied.from, to: applied.to, programId: applied.programId, ...splitDistrict(applied.district), ...(stats ? {} : { q: applied.q, socialStatus: applied.socialStatus }) });
  const query = useReport<Row>(base + '/data/list' + params), { data } = query;
  return <Page bodyClass="report-view socialing-page" actions={<ExportButton url={data ? base + '/export' + params : null} filename={stats ? 'socialing-stats.xlsx' : 'socialing.xlsx'} disabled={query.fetching || query.stale} />}>
    <section className="panel business-filters"><FilterForm filters={filters} query={query}><ReportPeriod from={draft.from} to={draft.to} onChange={filters.set} daysFirst onPick={(from, to) => { if (!filters.submit({ from, to })) query.reload(); }} options={{ weekStart: calendar.weekStart }} all />
      <Field label="모임"><Select value={draft.programId} options={[['', '전체 모임'], ...(data?.programs ?? []).map((row: Row) => [row.id, row.name] as const)]} onValue={value => filters.set({ programId: value })} /></Field>
      <Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...districtChoices(data?.districts ?? [])]} onValue={value => filters.set({ district: value })} /></Field>
      {!stats && <><Field label="이름 검색"><input type="search" placeholder="대상자, 인도자" maxLength={120} value={draft.q} onChange={event => filters.set({ q: event.target.value })} /></Field>
        <Field label="진행 상태"><Select value={draft.socialStatus} options={[['', '전체'], ['pending', '외부유입'], ['converted', '대상자 전환']]} onValue={socialStatus => filters.set({ socialStatus })} /></Field></>}
      <Button look="primary" type="submit" disabled={query.fetching}>조회</Button><Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>초기화</Button></FilterForm></section>
    <ReportStatus query={query} />{data && <section className="panel business-results" aria-busy={query.fetching}>{stats ? <Analysis data={data} /> : <Intakes data={data} params={params} />}</section>}</Page>;
}
const Summary = ({ data }: { data: Row }) => <ReportCards label="소셜링 기간 지표" values={[['외부유입', reportNumber(data.total) + '명'], ['미전환', reportNumber(data.pending) + '명'], ['대상자 전환', reportNumber(data.converted) + '명'], ['유입 대비 전환율', rate(data)]]} />;

function totalsBy(items: Row[], key: (row: Row) => string, label: (row: Row) => string): Row[] {
  const groups = new Map<string, Row>();
  for (const item of items) { const row = groups.get(key(item)) || { label: label(item), total: 0, pending: 0, converted: 0 }; for (const name of ['total', 'pending', 'converted']) row[name] += item[name]; groups.set(key(item), row); }
  return [...groups.values()];
}
function Analysis({ data }: { data: Row }) {
  const counts = [column<Row>('total', '신규 유입', row => reportNumber(row.total)), column<Row>('converted', '대상자 전환', row => reportNumber(row.converted)), column<Row>('pending', '미전환', row => reportNumber(row.pending)), column<Row>('conversionRate', '전환율', rate)];
  return <><Summary data={data} /><ReportTable<Row> title="모임별 유입과 전환" columns={[column('label', '모임'), ...counts]} rows={totalsBy(data.items, row => row.programId, programName).sort((a, b) => a.label.localeCompare(b.label, 'ko'))} empty="모임별로 집계할 기록이 없습니다." description="조회 기간의 신규 유입과 대상자 전환을 모임별로 비교합니다." />
    <ReportTable<Row> title="월별 유입과 전환" columns={[column('label', '월'), ...counts]} rows={totalsBy(data.items, row => row.month, row => row.month || '접수일 미입력')} empty="조회 기간에 집계할 접수가 없습니다." /></>;
}
function Intakes({ data, params }: { data: Row; params: string }) {
  const list = useClientPages<Row>('socialingManage.intakes', data.items, '소셜링 명단 페이지', undefined, params);
  return <><section className="report-block"><header className="list-summary table-view-heading-row"><div><div className="table-section-title"><h3>소셜링 명단</h3><span className="muted table-title-count" role="status">{reportNumber(data.total)}명</span></div>
      <p className="muted">모임별 외부유입과 대상자 전환 여부를 확인하세요.</p></div><div className="actions">{list.sizer}</div></header><DataTable<Row> id="socialingManage.intakes" label="소셜링 명단" mobileCards paging={false} rows={list.visible} rowKey={(row, index) => row.id ?? index} empty="조회 조건에 맞는 소셜링 접수가 없습니다."
    columns={[column('name', '이름', undefined, { className: 'mobile-record-primary' }), column('programName', '모임', programName), column('date', '유입일', row => row.date || '—'), column('district', '구역', row => <span className="report-row-label">{district(row)}</span>), column('introducerName', '인도자', row => <span className="report-row-label">{row.introducerName || '—'}</span>),
      column('status', '진행 상태', row => row.status === 'converted' ? <Badge kind="ok">대상자 전환</Badge> : <Badge kind="warn">외부유입</Badge>)]} />{list.pager}</section>
    <Summary data={data} /><details className="report-block"><summary>모임 목록</summary><DataTable<Row> id="socialing.programs" label="모임 목록" rows={data.programs} rowKey={row => row.id} empty="등록된 모임이 없습니다." columns={[column('name', '모임'), column('useInd', '사용 여부', row => row.useInd === 'Y' ? <Badge kind="ok">사용</Badge> : <Badge>미사용</Badge>)]} /></details></>;
}
