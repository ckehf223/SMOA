import { ExportButton, FilterForm, ReportStatus } from '../../components/report/Report';
import { Button, Field, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { PageActions } from '../../components/ui/PageActions';
import { AgeFilter, ageParams, ageProblem, districtChoices } from '../../domain/scope';
import { useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { splitDistrict } from '../../lib/districts';
import { periodLabel, reportNumber as number } from '../../lib/format';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { useClientPages } from '../../components/ui/Pagination';
import { base, type Performance } from './shared';

export function FullTime({ districts }: Performance) {
  const { programId } = useProgram(), today = todayInSeoul();
  const filters = useFilters(programId, 'full-time.filters', { anchor: today, district: '', search: '', ageFrom: '', ageTo: '', ageUnknown: '' }), { draft, applied } = filters;
  const params = queryString({ anchor: applied.anchor, ...ageParams(applied), ...splitDistrict(applied.district), search: applied.search.trim() });
  const query = useReport<Row>(base(programId) + '/data/full-time' + params), { data } = query;
  return <><FilterForm filters={filters} query={query} className="panel performance-filters performance-history-filters" label="전일자 전도현황 조회 조건" validate={() => ageProblem(draft) || (draft.anchor ? '' : '기준일을 선택해 주세요.')}>
    <div className="performance-scope-filters"><Field label="기준일"><DateInput label="기준일" value={draft.anchor} max={today} required onChange={anchor => filters.set({ anchor })} /></Field>
      <Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => filters.set({ district })} /></Field>
      <Field label="이름"><input type="search" placeholder="이름 검색" maxLength={100} value={draft.search} onChange={event => filters.set({ search: event.target.value })} /></Field><AgeFilter scope={draft} onChange={filters.set} /></div>
    <div className="report-filter-actions"><Button look="ghost" onClick={() => { if (!filters.reset()) query.reload(); }}>조건 초기화</Button><Button look="primary" type="submit" disabled={query.fetching}>조회</Button></div></FilterForm>
    <PageActions><ExportButton label="현황 엑셀" url={data ? base(programId) + '/export/full-time.xlsx' + params : null} filename={`SMOA-전일자-전도현황-${data?.anchor}.xlsx`} disabled={query.fetching || query.stale} /></PageActions>
    <ReportStatus query={query} />{data && <><p className="performance-status" role="status">전일자 {number(data.totals.members)}명의 실적입니다.</p><div className="performance-results"><FullTimeTable data={data} /></div></>}</>;
}

function FullTimeTable({ data }: { data: Row }) {
  const { totals } = data, groups = data.groups as Row[], stages = data.stages as Row[], previous = stages.flatMap((stage, index) => ['findings', 'findA'].includes(stage.key) ? [[stage.label, index] as const] : []);
  const cells = (row: Row) => <>{previous.map(([, index]) => <td key={'p' + index} className="report-number">{number(row.previous[index])}</td>)}
    {stages.flatMap((_, index) => ['current', 'holdings'].map(key => <td key={key + index} className="report-number">{number(row[key][index])}</td>))}</>;
  // 구역별로 나뉜 표 전체를 한 번에 쪽 나누고, 보이는 사람이 없는 구역은 소계도 감춘다.
  const people = groups.flatMap(group => group.rows as Row[]), pages = useClientPages<Row>('memberData.fullTime', people, '전일자 구역별 실적표 페이지 이동'), paged = people.length > 10, visible = new Set(paged ? pages.visible : people);
  const shown = groups.map(group => ({ ...group, rows: (group.rows as Row[]).filter(row => visible.has(row)) }) as Row).filter(group => group.rows.length);
  return <section className="panel member-history-panel" aria-label="전일자 전도현황"><header className="performance-insight-head table-view-heading-row"><div><h2 className="table-section-title">전일자 전도현황<span className="table-view-count table-title-count" aria-live="polite">{number(people.length)}건</span></h2><p>조회 {periodLabel(data.current)} · 비교 {periodLabel(data.previous)}</p></div><strong className="performance-legend">{number(totals.members)}명</strong>{paged && <div className="table-view-controls" role="group" aria-label="전일자 구역별 실적표 표시 설정"><div className="table-view-actions">{pages.sizer}</div></div>}</header>
    <div className="table-scroll" tabIndex={0} role="region" aria-label="전일자 구역별 실적표"><table className="member-history-table"><thead><tr>{['구역', '이름', '반'].map(label => <th key={label} scope="col" rowSpan={2}>{label}</th>)}
      <th scope="colgroup" colSpan={previous.length}>7일 전 같은 요일</th>{stages.map(stage => <th key={stage.key} scope="colgroup" colSpan={2}>{stage.label}</th>)}</tr>
    <tr>{previous.map(([label]) => <th key={label} scope="col">{label}</th>)}{stages.flatMap(stage => ['신규', '보유'].map(kind => <th key={stage.key + kind} scope="col" aria-label={`${stage.label} ${kind}`}>{kind}</th>))}</tr></thead>
    {groups.length ? shown.map(group => <tbody key={group.label}>{group.rows.map((row: Row, index: number) => <tr key={index}><td>{group.label}</td><th scope="row">{row.name}</th><td>{row.className || '—'}</td>{cells(row)}</tr>)}
      <tr className="member-history-subtotal"><th scope="rowgroup" colSpan={3}>{group.label} 소계 · {number(group.totals.members)}명</th>{cells(group.totals)}</tr></tbody>)
      : <tbody><tr><td colSpan={3 + previous.length + stages.length * 2}>조회 조건에 맞는 전일자 구성원이 없습니다.</td></tr></tbody>}
    {groups.length > 0 && <tfoot><tr className="member-history-subtotal"><th scope="row" colSpan={3}>조회 합계</th>{cells(totals)}</tr></tfoot>}</table></div>{paged && pages.pager}
    <p className="performance-help">현재 활성 전일자 명부의 구역 기준입니다. 신규는 단계 최초 도달일, 보유는 기준일까지 확인되는 단계입니다.</p></section>;
}
