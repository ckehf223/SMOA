import '@legacy-css/finding-efficiency.css';
import { ExportButton, ReportCards, ReportStatus, ReportTable, ViewTabs, column, type Column } from '../../components/report/Report';
import { DataTable } from '../../components/ui/DataTable';
import { Notice } from '../../components/ui/basic';
import { PageActions } from '../../components/ui/PageActions';
import { scopeQuery } from '../../domain/scope';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { periodLabel, reportNumber as number } from '../../lib/format';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { Bars, base, Insight, PerformanceForm, type Performance } from './shared';

const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const rate = (value: number, total: number) => total > 0 ? percent.format(value / total) : '—';
const count = (value: number) => number(value) + '건';
const hourText = (hour: number | null) => hour === null || hour === undefined ? '시간 미입력' : `${String(hour).padStart(2, '0')}시`;
const hourRange = (hour: number | null) => { if (hour === null || hour === undefined) return '시간 미입력'; const text = String(hour).padStart(2, '0'); return `${text}:00–${text}:59`; };
const views = [
  { key: 'placeHours', title: '찾기 장소·시간별', tab: '장소·시간대', label: '장소·시간대', render: (row: Row) => <span className="finding-efficiency-place-hour"><strong>{row.place}</strong><small>{hourRange(row.hour)}</small></span> },
  { key: 'places', title: '찾기 장소별', tab: '장소별', label: '장소', render: (row: Row) => row.label },
  { key: 'hours', title: '찾기 시간별', tab: '시간대별', label: '시간대', render: (row: Row) => hourRange(row.hour) },
];

export function FindingDetail(shared: Performance) {
  const { programId } = useProgram(), { applied } = shared.filters, params = scopeQuery(applied, { member: 'group' });
  const query = useReport<Row>(base(programId) + '/data/finding-detail' + params), { data } = query;
  return <><PerformanceForm lookup {...shared} query={query} member={programId === 'memberData'} label="찾기효율분석 조회 조건" />
    <PageActions><ExportButton label="찾기효율 엑셀" url={data ? base(programId) + '/export/finding-detail.xlsx' + params : null} filename="SMOA-찾기효율분석.xlsx" disabled={query.fetching || query.stale} /></PageActions>
    <ReportStatus query={query} />{data && <><p className="performance-status" role="status">찾기 {number(data.findings)}건을 조회했습니다.</p>
      <div className="performance-results"><div className="performance-result-scope"><strong>{periodLabel(data.period)}</strong></div><Efficiency analysis={data.efficiency} /><Breakdown data={data} /><Charts data={data} /></div></>}</>;
}

function Efficiency({ analysis }: { analysis: Row }) {
  const { programId } = useProgram(), [saved, setView] = useViewState(programId, 'finding-efficiency.view', 'placeHours'), view = views.find(item => item.key === saved) ?? views[0], { findings, findA, habB } = analysis.total;
  const reach = (key: string, label: string): Column<Row> => column(key, label, row => <span className="finding-efficiency-attainment"><strong>{count(row[key])}</strong><span className="finding-efficiency-sort-separator" aria-hidden="true"> · </span><small>{rate(row[key], row.findings)}</small></span>, { value: row => row[key] });
  return <section className="panel finding-efficiency" aria-label="찾기효율분석"><header><h2>찾기효율분석</h2><p className="muted">조회 기간에 찾은 대상자를 처음 찾은 장소와 시간으로 묶어, 종료일까지의 도달 건수와 찾B 대비 비율을 집계합니다.</p></header>
    <ReportCards className="finding-efficiency-cards" label="찾기 단계별 도달 요약" values={[['찾B 건수', count(findings), null, 'target'], ['찾A 도달', count(findA), '찾B 대비 ' + rate(findA, findings), 'flow'], ['합B 도달', count(habB), '찾B 대비 ' + rate(habB, findings), 'flow']]} />
    <ViewTabs className="finding-efficiency-tabs" label="찾기효율 집계 기준" items={views.map(item => [item.key, item.tab] as const)} value={view.key} onChange={setView} />
    <DataTable<Row> uncounted paging={false} reportSort className="finding-efficiency-scroll" id={'efficiency.' + view.key} label={view.title} title={view.title} rows={analysis[view.key]} rowKey={(row, index) => `${row.place ?? row.label ?? ''}|${row.hour ?? ''}|${index}`} empty="조회 조건에 해당하는 찾기 기록이 없습니다."
      columns={[column(view.key, view.label, view.render, view.key === 'hours' ? { value: row => row.hour } : {}), column('findings', '찾B', row => count(row.findings)), reach('findA', '찾A 도달'), reach('habB', '합B 도달')]} /></section>;
}

function Breakdown({ data }: { data: Row }) {
  return <details className="panel member-history-panel finding-efficiency-related"><summary>요일별 찾기와 창출 점수</summary><p className="muted">장소 미입력 {number(data.missingPlaces)}건 · 시간 미입력 {number(data.missingTimes)}건</p>
    <ReportTable<Row> className="member-finding-score" title="장소·시간대·요일별 창출 점수" rows={data.scores || []} empty="조회 조건에 해당하는 찾기 기록이 없습니다." columns={[column('place', '찾은 장소'), column('hour', '시간대', row => hourText(row.hour), { value: row => row.hour }), column('weekday', '요일'),
      column('findings', '찾B'), column('findA', '찾A'), column('habB', '합B'), column('score', '점수', row => number(row.score) + '점')]} description="기간 동안 찾은 대상자의 첫 찾기 장소·시간대·요일에 찾B 1점, 조회 종료일까지 도달한 찾A 2점과 합B 3점을 더합니다." />
    <section className="panel member-history-panel" aria-label="요일별 찾기"><header className="performance-insight-head"><div><h2>요일별 찾기</h2><p>요일을 펼치면 장소별 1시간 단위 기록을 볼 수 있습니다.</p></div></header>
      {(data.weekdays as Row[]).map(day => <details key={day.label} className="member-history-weekday"><summary><strong>{day.label}</strong><span className="muted">{day.places.length ? day.places.map((place: Row) => `${place.label} ${number(place.findings)}건`).join(' · ') : '—'}</span><strong>{number(day.findings)}건</strong></summary>
        {day.places.length ? <ReportTable<Row> title={`${day.label} 장소·시간대`} rows={day.places.flatMap((place: Row) => place.hours.map((slot: Row) => ({ place: place.label, hour: slot.hour, findings: slot.findings })))}
          columns={[column('place', '찾기 장소'), column('hour', '시간대', row => hourText(row.hour), { value: row => row.hour }), column('findings', '찾기 건수', row => number(row.findings))]} /> : <p className="muted">이 요일의 찾기 기록이 없습니다.</p>}</details>)}</section></details>;
}

const FindingBars = ({ rows }: { rows: Row[] }) => rows.length ? <Bars items={rows.map(row => ({ label: row.label, value: row.findings, text: count(row.findings) }))} /> : <Notice>찾기 기록이 없습니다.</Notice>;
function Charts({ data }: { data: Row }) {
  const trends = data.classTrends as Row[];
  const peaks = trends.map((row): Row => { const values = row.hours.map((slot: Row) => slot.findings as number), top = Math.max(0, ...values), timed = values.reduce((sum: number, value: number) => sum + value, 0);
    return { label: row.label, peak: row.hours.filter((slot: Row) => slot.findings === top).map((slot: Row) => hourText(slot.hour)).join(' · ') || '—', value: top ? count(top) : '—', share: timed ? (top * 100 / timed).toFixed(1) + '%' : '—' }; });
  return <div><Insight className="finding-efficiency-ages" title="대상자 나이별 찾기"><FindingBars rows={data.ages} /></Insight>{trends.length > 0 && <>
    <ReportTable<Row> title="반별 찾기 집중 시간대" rows={peaks} columns={[column('label', '반'), column('peak', '최다 시간대'), column('value', '시간대당 찾기'), column('share', '시각 입력 건수 중 비중')]} />
    <Insight title="반별 일자별 찾기">{trends.map(row => <details key={row.label} className="member-history-weekday"><summary><strong>{row.label}</strong><span>{count(row.dates.reduce((sum: number, day: Row) => sum + day.findings, 0))}</span></summary>
      <h3>{row.label} 일자별 실적</h3><FindingBars rows={row.dates} /></details>)}</Insight></>}</div>;
}
