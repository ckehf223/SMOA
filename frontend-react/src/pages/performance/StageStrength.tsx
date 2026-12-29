import '@legacy-css/stage-strength.css';
import { useState } from 'react';
import { ExportButton, FilterForm, PeriodFields, PeriodPresets, ReportCards, ReportStatus, ReportTable, column, type Column } from '../../components/report/Report';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { Dialog } from '../../components/ui/Dialog';
import { PageSize, TablePagination, usePageSize } from '../../components/ui/Pagination';
import { useCalendar, useCurrentItem, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { asDate, asIso, calendarPeriod, todayInSeoul } from '../../lib/dates';
import { reportNumber } from '../../lib/format';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';

const decimal = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }), ok = (value: unknown): value is number => Number.isFinite(value);
const count = (value: number) => ok(value) ? `${reportNumber(value)}건` : '—', decimalCount = (value: number) => ok(value) ? `${decimal.format(value)}건` : '—';
const percentage = (value: number) => ok(value) ? `${decimal.format(value)}%` : '—', deviation = (value: number) => ok(value) ? `${value > 0 ? '+' : ''}${percentage(value)}` : '—';
const people = (value: number) => `${reportNumber(value)}명`, base = '/api/programs/stagePerformance';
const groupKey = (row: Row, grouping: string) => grouping === 'class' ? 'class:' + (row.className || '') : `district:${row.regionCode || ''}|${row.districtCode || ''}`;
function previousMonths(today: string, months: number): [string, string] {
  const date = asDate(today);
  date.setUTCDate(0);
  const to = asIso(date);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - (months - 1));
  return [asIso(date), to];
}

export default function StageStrength() {
  const calendar = useCalendar(), today = todayInSeoul(), [from, to] = calendarPeriod('month', calendar.weekStart, today);
  const filters = useFilters('stagePerformance', 'strength.filters', { from, to, grouping: 'district' }), { draft, applied } = filters;
  const [display, setDisplay] = useViewState('stagePerformance', 'strength.display', { stage: 'findings', group: '', rank: '2' });
  const query = useReport<Row>(base + '/data/strength' + queryString(applied)), { data } = query;
  const [basis, setBasis] = useState<{ row: Row; cell: Row } | null>(null);
  const label = data?.grouping === 'class' ? '반' : '구역', group = data?.rows.some((row: Row) => groupKey(row, data.grouping) === display.group) ? display.group : '';
  const pick = (start: string, end: string) => { if (!filters.submit({ from: start, to: end })) query.reload(); };
  return <div className="stage-strength report-view"><FilterForm filters={filters} query={query} className="panel stage-strength-controls" label="단계 강약 조회 조건" validate={() => !draft.from || !draft.to ? '시작일과 종료일을 선택해 주세요.' : draft.from > draft.to ? '시작일은 종료일 이전으로 선택해 주세요.' : ''}>
    <fieldset className="report-period"><legend>조회 기간</legend><PeriodFields from={draft.from} to={draft.to} onChange={filters.set} required /><PeriodPresets from={draft.from} to={draft.to} onPick={pick} options={{ weekStart: calendar.weekStart }} />
      <div className="stage-strength-quick-periods" role="group" aria-label="완료된 월로 조회"><span>완료된 월</span>{[1, 3, 6].map(months => { const [start, end] = previousMonths(today, months);
        return <Button key={months} look="small" aria-pressed={data?.period.from === start && data?.period.to === end} onClick={() => pick(start, end)}>{months}개월</Button>; })}</div></fieldset>
    <Field label="비교 단위"><Select value={draft.grouping} options={[['district', '구역별'], ['class', '반별']]} onValue={grouping => { setDisplay({ ...display, group: '' }); filters.submit({ grouping }); }} /></Field>
    <div className="stage-strength-scope">{data && <Field label={`표시 ${label}`}><Select value={group} options={[['', `전체 ${label}`], ...data.rows.map((row: Row) => [groupKey(row, data.grouping), row.label] as const)]} onValue={value => setDisplay({ ...display, group: value })} /></Field>}</div>
    <div className="report-filter-actions"><Button look="ghost" onClick={() => { setDisplay({ stage: 'findings', group: '', rank: '2' }); if (!filters.reset()) query.reload(); }}>조건 초기화</Button><Button look="primary" type="submit" disabled={query.fetching}>조회</Button>
      <ExportButton label="조회 엑셀" url={data ? base + '/export/strength.xlsx' + queryString({ ...applied, displayGroup: group }) : null} filename="stage-strength.xlsx" disabled={query.fetching || query.stale} /></div></FilterForm>
    <ReportStatus query={query} loading="단계 강약을 불러오는 중입니다." />
    {data && <><p className="muted" role="status">{data.period.from} ~ {data.period.to} · {reportNumber(data.rows.length)}개 {label}</p><Results {...{ data, label, group, display, setDisplay }} open={(row, cell) => setBasis({ row, cell })} /></>}
    {basis && data && <Basis data={data} {...basis} onClose={() => setBasis(null)} />}</div>;
}

type Display = { stage: string; group: string; rank: string };
function Results({ data, label, group, display, setDisplay, open }: { data: Row; label: string; group: string; display: Display; setDisplay: (display: Display) => void; open: (row: Row, cell: Row) => void }) {
  const metrics = data.total.stages as Row[], at = Math.max(0, metrics.findIndex(item => item.key === display.stage)), stage = metrics[at], benchmark = data.benchmarks[at], limit = Number(display.rank);
  const shown = (data.rows as Row[]).filter(row => !group || groupKey(row, data.grouping) === group), isTotal = (row: Row) => row === data.total;
  const ranked = (data.rows as Row[]).filter(row => row.benchmarkEligible).map(row => ({ row, stage: row.stages[at] as Row })).sort((a, b) => b.stage.count - a.stage.count);
  const tier = (items: typeof ranked) => items.length ? <ul className="stage-strength-tier">{items.map(({ row, stage: cell }) => <li key={row.label}><strong>{row.label}</strong><span>{count(cell.count)} · {deviation(cell.deviation)}</span></li>)}</ul> : <p className="muted">해당 없음</p>;
  const extreme = (row: Row, weak: boolean) => { const cells = (row.stages as Row[]).filter(cell => ok(cell.deviation)).sort((a, b) => b.deviation - a.deviation), cell = weak ? (cells.length > 1 ? cells.at(-1) : null) : cells[0]; return cell ? `${cell.label} · ${count(cell.count)} · ${deviation(cell.deviation)}` : '—'; };
  const key = (row: Row) => isTotal(row) ? 'total' : groupKey(row, data.grouping);
  return <div className="stage-strength-result">
    <ReportTable<Row> countTotal title="기간별 단계향상률 취합" rows={[...shown, data.total]} rowKey={key} pinnedRow={isTotal} empty="조회 조건에 해당하는 자료가 없습니다." description="구역별·반별 신규 건수와 직전 단계 대비 비율을 비교합니다. 건수를 선택하면 산정 내역이 열립니다."
      columns={[column('label', label), column('workers', '고유 활동자', row => people(row.workers)), ...metrics.map((metric, index): Column<Row> => column(metric.key, metric.label, row => { const cell = row.stages[index] as Row;
        return <span className="stage-strength-cell" data-strength={cell.deviation > 0 ? 'above' : cell.deviation < 0 ? 'below' : undefined}>{cell.count ? <button type="button" className="stage-strength-count" aria-label={`${row.label} ${cell.label} ${count(cell.count)} 산정 내역`} onClick={() => open(row, cell)}>{count(cell.count)}</button> : <strong>{count(cell.count)}</strong>}
          <small title="직전 단계 대비 기간 실적 비율">{percentage(cell.rate)}</small>{!isTotal(row) && <small className="stage-strength-deviation" title="조직 평균 건수 대비 차이">{deviation(cell.deviation)}</small>}</span>; }, { value: row => row.stages[index].count }))]} />
    <p className="muted stage-strength-basis-note">같은 기간의 단계 실적 비율은 100%를 넘을 수 있습니다. 분모가 0건인 항목은 —로 표시합니다.</p>
    <div className="stage-strength-display-controls"><Field label="비교할 단계"><Select value={stage.key} options={metrics.map(item => [item.key, item.label])} onValue={value => setDisplay({ ...display, stage: value })} /></Field>
      <Field label="강점·보완 표시 수"><Select value={display.rank} options={['2', '3', '5'].map(value => [value, `상위·하위 각 ${value}개`])} onValue={rank => setDisplay({ ...display, rank })} /></Field></div>
    <ReportCards label="단계별 조회 요약" values={[[stage.label + ' 신규 실적', count(stage.count), null, 'flow'], ['권한 범위 고유 활동자', people(data.total.workers), null, 'people'], ['활동자 100명당', decimalCount(stage.per100), null, 'activity']]} />
    <section className="panel stage-strength-panel"><h2>{benchmark.label} 강약 비교</h2><p className="muted">{reportNumber(benchmark.groups)}개 {label}의 신규 건수를 기준으로 비교합니다.</p><div className="stage-strength-benchmarks">
      <article><h3>{label} 평균</h3><strong>{decimalCount(benchmark.average)}</strong><p className="muted">활동자 100명당 {decimalCount(benchmark.per100)}</p></article>
      <article data-strength="above"><h3>평균보다 높은 {label}</h3>{tier(ranked.filter(item => item.stage.deviation > 0).slice(0, limit))}</article>
      <article data-strength="below"><h3>평균보다 낮은 {label}</h3>{tier(ranked.filter(item => item.stage.deviation < 0).reverse().slice(0, limit))}</article></div></section>
    <ReportTable<Row> title={`${label}별 강점과 보완 단계`} rows={shown} rowKey={key} empty="비교할 조직 자료가 없습니다." columns={[column('label', label), column('strong', '평균 대비 가장 높은 단계', row => extreme(row, false)), column('weak', '평균 대비 가장 낮은 단계', row => extreme(row, true))]} />
    <ReportTable<Row> title={`${stage.label} 활동자 100명당 실적`} rows={shown} rowKey={key} empty="비교할 조직 자료가 없습니다." description="같은 사람의 활동시간 기록이 여러 건이어도 한 명으로 집계합니다."
      columns={[column('label', label), column('count', '신규 건수', row => count(row.stages[at].count)), column('workers', '고유 활동자', row => people(row.workers)), column('per100', '활동자 100명당 건수', row => decimalCount(row.stages[at].per100))]} /></div>;
}

function Basis({ data, row, cell, onClose }: { data: Row; row: Row; cell: Row; onClose: () => void }) {
  const [size, setSize] = usePageSize('stagePerformance.strengthBasis', 50), [page, setPage] = useState(1), whole = row === data.total;
  const query = useCurrentItem<Row>(base + '/data/strength-basis' + queryString({ from: data.period.from, to: data.period.to, stage: cell.key, regionCode: row.regionCode || data.period.regionCode, districtCode: row.regionCode ? row.districtCode : data.period.districtCode,
    withoutDistrict: !whole && data.grouping === 'district' && !row.districtCode, page, size }) + (typeof row.className === 'string' ? '&className=' + encodeURIComponent(row.className) : ''));
  const { data: basis } = query, pages = Math.max(1, Math.ceil((basis?.total ?? 0) / (basis?.size ?? size)));
  return <Dialog onClose={onClose} className="panel stage-strength-dialog" labelledBy="stage-strength-basis-title"><header><h2 id="stage-strength-basis-title">{row.label} · {cell.label} 산정 내역</h2>
    <div className="actions"><PageSize value={size} onChange={value => { setSize(value); setPage(1); }} /><Button onClick={onClose}>닫기</Button></div></header>
    <div className="stage-strength-basis-content" aria-live="polite">{query.error ? <LoadError error={query.error} retry={query.reload} /> : !basis ? <Notice>산정 내역을 불러오는 중입니다.</Notice> : <>
      <p className="muted">{data.period.from} ~ {data.period.to} · {count(basis.total)} · 대상자 단계 날짜</p>
      <DataTable<Row> uncounted id="stagePerformance.basis" label="단계에 포함된 대상자" title="단계에 포함된 대상자" paging={false} rows={basis.rows} rowKey={(_, index) => index} empty="산정 내역이 없습니다." columns={[column('date', '단계 날짜'), column('name', '대상자'), column('district', '구역'), column('className', '반')]} />
      <TablePagination page={Math.min(page, pages)} pages={pages} label="산정 내역 페이지" onPage={setPage} /></>}</div></Dialog>;
}
