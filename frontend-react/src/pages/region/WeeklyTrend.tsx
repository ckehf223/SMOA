import '@legacy-css/region-weekly-trend.css';
import { useEffect, useState } from 'react';
import { ExportButton, FilterPlace, ReportGrid, type Column } from '../../components/report/Report';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { toastError } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { calendarPeriod, normalizeDay, shiftDay, todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { shortDate } from '../../lib/format';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { District } from '../../types/common';
import { buildPlot, FONT, HEIGHT, plotShapes, plotSummary, saveJpeg, SCREEN, WIDTH, type Measure, type MetricKey, type Week } from './trendCard';

type Choice = District & { regionName: string; name: string };
type WeekData = Week & { districts: (District & { stages: Record<string, Measure> })[]; total: Record<string, Measure> };
interface Data { anchor: string; weekStart: number; weeks: WeekData[]; comparison?: WeekData; districts: Choice[]; compareDistricts?: Choice[]; stages: { key: string; label: string }[] }
interface Line { label: string; measures: (Measure | undefined)[]; prior?: Measure }
const METRICS = [['count', '신규 건수'], ['rate', '기간 실적 비율'], ['stock', '주차 말 보유 건수']] as const;
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 }), axis = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const format = (value: number | undefined, metric: MetricKey) => value !== undefined && Number.isFinite(value) ? number.format(value) + (metric === 'rate' ? '%' : '건') : '—';

function ceilingFor(series: Line[], metric: MetricKey) {
  const maximum = Math.max(0, ...series.flatMap(line => [...line.measures, line.prior]).map(value => value?.[metric]).filter((value): value is number => Number.isFinite(value)));
  const step = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(1, maximum / 4))));
  return Math.max(4, 4 * Math.ceil(maximum / (4 * step)) * step);
}
const Cell = ({ measure, metric }: { measure?: Measure; metric: MetricKey }) => measure && Number.isFinite(measure[metric])
  ? <span className="region-trend-cell">{format(measure[metric], metric)}{metric === 'stock' && measure.stockSource === 'snapshot' && <small>스냅샷</small>}</span> : <>—</>;

export interface TrendStart { anchor?: string; region?: string; district?: string }
export function WeeklyTrend({ start = {}, onScope }: { start?: TrendStart; onScope?: (scope: { district: string }) => void }) {
  const { programId } = useProgram(), program = programId === 'stagePerformance' ? 'stagePerformance' : 'regionData', today = todayInSeoul();
  const [period, setPeriod] = useViewState(programId, 'trend.period', { anchor: normalizeDay(start.anchor || '') || today, window: 'complete', metric: 'count' as MetricKey });
  const [scope, setScope] = useViewState(programId, 'trend.scope', { region: start.region || '', district: start.district || '', compare: '', stage: 'findings' });
  const anchor = period.anchor > today ? today : period.anchor, { metric } = period;
  const [compareRegion, compareDistrict] = Object.values(splitDistrict(scope.compare));
  const query = useReport<Data>(`/api/programs/${program}/data/weekly-trend${queryString({ anchor, includeCurrent: period.window === 'current', regionCode: scope.region, compareRegion, compareDistrict })}`);
  const { data } = query;
  useEffect(() => onScope?.({ district: scope.district }), [scope.district, onScope]);
  const shift = (direction: number) => { const next = shiftDay(anchor, direction * 7); setPeriod({ ...period, anchor: next > today ? today : next }); };
  const items = data?.districts.filter(row => !scope.region || row.regionCode === scope.region) ?? [];
  const compareItems = data?.compareDistricts ?? data?.districts ?? [];
  const district = items.some(row => districtKey(row) === scope.district) ? scope.district : '';
  const compare = compareItems.some(row => districtKey(row) === scope.compare) && scope.compare !== district ? scope.compare : '';
  const stage = data?.stages.find(row => row.key === scope.stage) ?? data?.stages[0];
  const label = (row: Choice) => scope.region === row.regionCode ? row.name : `${row.regionName} / ${row.name}`;
  const regions = [...new Map(data?.districts.map(row => [row.regionCode, row.regionName]))];
  const nextBlocked = !!data && calendarPeriod('week', data.weekStart, anchor)[0] >= calendarPeriod('week', data.weekStart, today)[0];
  const exportQuery = data && queryString({ anchor: data.anchor, includeCurrent: period.window === 'current', stage: stage?.key, regionCode: scope.region,
    primaryRegion: splitDistrict(district).regionCode, primaryDistrict: splitDistrict(district).districtCode, compareRegion: splitDistrict(compare).regionCode, compareDistrict: splitDistrict(compare).districtCode });

  return <section className="region-weekly-trend report-view" aria-label="구역별 8주 추이">
    <FilterPlace><div className="region-weekly-trend report-view"><form className="panel region-trend-filters" aria-label="8주 추이 조회 조건" onSubmit={event => { event.preventDefault(); query.reload(); }}>
      <Field label="조회 기준일"><DateInput label="조회 기준일" value={anchor} max={today} required onChange={value => value && setPeriod({ ...period, anchor: value })} /></Field>
      <Field label="조회 범위"><Select value={period.window} options={[['complete', '완료된 8주'], ['current', '진행 중인 주 포함']]} onValue={window => setPeriod({ ...period, window })} /></Field>
      <Field label="지역"><Select value={scope.region} options={[['', '전체 지역'], ...regions]} onValue={region => setScope({ ...scope, region })} /></Field>
      <Field label="구역"><Select value={district} options={[['', '전체 구역'], ...items.map(row => [districtKey(row), label(row)] as const)]} onValue={value => setScope({ ...scope, district: value })} /></Field>
      <Field label="비교 구역"><Select value={compare} options={[['', '비교 안 함'], ...compareItems.map(row => [districtKey(row), label(row)] as const).filter(([key]) => key !== district)]} onValue={value => setScope({ ...scope, compare: value })} /></Field>
      <Field label="단계"><Select value={stage?.key ?? 'findings'} options={data?.stages.map(row => [row.key, row.label] as const) ?? [['findings', '찾B']]} onValue={value => setScope({ ...scope, stage: value })} /></Field>
      <Field label="지표"><Select value={metric} options={METRICS} onValue={value => setPeriod({ ...period, metric: value as MetricKey })} /></Field>
      <div className="region-trend-actions"><Button look="small" onClick={() => shift(-1)}>이전 주</Button><Button look="small" disabled={nextBlocked} onClick={() => shift(1)}>다음 주</Button>
        <Button look="small" onClick={() => setPeriod({ ...period, anchor: today })}>금주</Button>
        <Button look="ghost" onClick={() => { setPeriod({ anchor: today, window: 'complete', metric: 'count' }); setScope({ region: '', district: '', compare: '', stage: 'findings' }); }}>조건 초기화</Button>
        <Button look="primary" type="submit" disabled={query.fetching}>조회</Button>
        <ExportButton url={data ? `/api/programs/${program}/export/weekly-trend.xlsx${exportQuery}` : null} filename="구역별 8주 추이.xlsx" label="조회 엑셀" disabled={query.fetching} /></div></form></div></FilterPlace>
    <div>{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!data} /> : query.fetching && <Notice>8주 추이를 불러오는 중입니다.</Notice>}</div>
    <div className="region-trend-results" aria-busy={query.fetching}>{data && stage && (items.length ? <Results {...{ data, items, district, compare, stage, metric, label, compareItems }} /> : <Notice>조회 권한이 있는 활성 구역이 없습니다.</Notice>)}</div>
  </section>;
}

function Results({ data, items, district, compare, stage, metric, label, compareItems }: { data: Data; items: Choice[]; district: string; compare: string; stage: { key: string; label: string }; metric: MetricKey; label: (row: Choice) => string; compareItems: Choice[] }) {
  const { weeks, comparison } = data, latest = weeks.at(-1)!;
  const line = (key: string): Line => {
    const option = compareItems.find(row => districtKey(row) === key) ?? data.districts.find(row => districtKey(row) === key);
    const measure = (week?: WeekData) => key ? week?.districts.find(row => districtKey(row) === key)?.stages[stage.key] : week?.total[stage.key];
    return { label: option ? label(option) : '전체 구역', measures: weeks.map(measure), prior: measure(comparison) };
  };
  const series = [line(district), ...(compare ? [line(compare)] : [])];
  const mini = district ? series : items.map(row => line(districtKey(row)));
  if (!district && compare && !items.some(row => districtKey(row) === compare)) mini.push(series[1]);
  const scale = ceilingFor(series, metric), small = ceilingFor(mini, metric), at = data.stages.indexOf(stage);
  const title = `${stage.label} · ${METRICS.find(([key]) => key === metric)![1]}`, range = `${weeks[0].from} ~ ${latest.to}`;
  const plottable = series.some(item => [...item.measures, item.prior].some(value => Number.isFinite(value?.[metric])));
  const explanation = { count: '구역과 단계 날짜가 확인된 신규 기록을 집계합니다.',
    rate: at > 0 ? `같은 기간의 ${stage.label} 신규 건수를 ${data.stages[at - 1].label} 신규 건수로 나눕니다. 분모가 0이면 —로 표시합니다.` : '찾B의 비율은 신규 건수가 있으면 100%, 0건이면 —로 표시합니다.',
    stock: '단계 일자로 확인한 보유입니다. 날짜 없는 대상자와 기준일에 이미 탈락한 대상자는 제외합니다. 기준일 스냅샷이 확인된 수치에는 스냅샷을 표시합니다.' }[metric];
  type TableRow = { label: string; values: (Measure | undefined)[] };
  const rows: TableRow[] = weeks.map((week, index) => ({ label: `${week.from} ~ ${week.to}${week.partial ? ' · 진행 중' : ''}`, values: series.map(item => item.measures[index]) }));
  if (comparison) rows.push({ label: `전주 같은 요일 · ${comparison.from} ~ ${comparison.to}`, values: series.map(item => item.prior) });
  const cards = mini.map(item => ({ line: item, plot: buildPlot(weeks, item.measures, metric, small) }));
  return <>
    <section className="panel region-trend-multiples" aria-label="구역별 주간 그래프"><header className="region-trend-gallery-head"><div><h3>구역별 8주 추이</h3><p>{title} · {range}</p></div>
      <div className="region-trend-gallery-keys">{cards.some(card => card.plot.trend) && <span>완료 주 추세</span>}{latest.partial && <span className="region-trend-key-partial">진행 중인 주</span>}</div></header>
      <div className="region-trend-small-grid">{cards.map(({ line: item, plot }, index) => <Card key={item.label + index} {...{ item, plot, metric, title, range }} />)}</div></section>
    <section className="panel region-trend-summary" aria-label="구역별 주간 비교"><h3>{title} 비교</h3><p className="muted">{range} · 매주 {'일월화수목금토'[data.weekStart]}요일 시작</p><p className="muted">{explanation}</p>
      {plottable ? <><div className="region-trend-legend">{series.map((item, index) => <span key={index} className={index ? 'secondary' : 'primary'}>{item.label}</span>)}{comparison && <span className="prior">전주 같은 요일</span>}</div>
        <Chart {...{ weeks, series, metric }} ceiling={scale} /><Chart {...{ weeks, series, metric }} ceiling={scale} compact /></> : <Notice>선택한 지표로 그릴 수 있는 주차별 값이 없습니다.</Notice>}
      <ReportGrid<TableRow> title="주차별 수치" rows={rows} rowKey={row => row.label} columns={[{ key: 'label', label: '주차' }, ...series.map((item, index): Column<TableRow> => ({ key: 's' + index, label: item.label,
        value: row => row.values[index]?.[metric] ?? null, render: row => <Cell measure={row.values[index]} metric={metric} /> }))]} /></section></>;
}

function Card({ item, plot, metric, title, range }: { item: Line; plot: ReturnType<typeof buildPlot>; metric: MetricKey; title: string; range: string }) {
  const { permission } = useProgram(), [busy, setBusy] = useState(false), snapshot = plot.points.some(point => point.snapshot);
  return <figure className="region-trend-card"><figcaption><h4>{item.label}</h4><span className="region-trend-latest"><Cell measure={item.measures.at(-1)} metric={metric} /></span></figcaption>
    <svg className="region-trend-bar-chart" width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" fontFamily={FONT} aria-label={`${item.label} ${title} · ${plotSummary(plot)}`}>
      {plotShapes(plot, SCREEN).map(({ kind: Tag, attrs, text, title: tip, value }, index) => <Tag key={index} {...attrs} data-value={value}>{tip ? <title>{tip}</title> : text}</Tag>)}</svg>
    {(permission.export || snapshot) && <div className="region-trend-card-footer"><small>{snapshot && '* 기준일 스냅샷'}</small>{permission.export && <Button look="small" className="region-trend-jpg" disabled={busy} aria-label={`${item.label} JPG 저장`}
      onClick={async () => { setBusy(true); try { await saveJpeg(plot, item.label, title, range); } catch (error) { toastError(error); } setBusy(false); }}>JPG 저장</Button>}</div>}</figure>;
}

function Chart({ weeks, series, metric, ceiling, compact = false }: { weeks: Week[]; series: Line[]; metric: MetricKey; ceiling: number; compact?: boolean }) {
  const width = compact ? 336 : 660, height = compact ? 176 : 215, left = 42, right = width - 22, top = 13, bottom = height - 29, last = weeks.length - 1;
  const x = (index: number) => left + (right - left) * index / last, y = (value: number) => bottom - (bottom - top) * value / ceiling;
  return <svg className={`region-trend-chart ${compact ? 'compact' : 'wide'}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${series.map(item => item.label).join(', ')} 8주 추이. 정확한 수치는 아래 표에서 확인할 수 있습니다.`}>
    {[0, 1, 2, 3, 4].map(index => { const tick = ceiling * index / 4; return <g key={index}><line className="region-trend-gridline" x1={left} y1={y(tick)} x2={right} y2={y(tick)} /><text x={left - 5} y={y(tick) + 4} textAnchor="end">{axis.format(tick)}{metric === 'rate' ? '%' : ''}</text></g>; })}
    {weeks.map((week, index) => (!compact || index % 2 === 0 || index === last) && <text key={week.from} x={x(index)} y={bottom + 19} textAnchor="middle">{shortDate(week.from)}</text>)}
    {weeks[last].partial && <line className="region-trend-partial" x1={x(last)} x2={x(last)} y1={top} y2={bottom} />}
    {series.map(({ label, measures, prior }, order) => {
      const tone = order ? 'secondary' : 'primary', segments: [number, number][][] = [[]];
      measures.forEach((value, index) => { const n = value?.[metric]; if (n !== undefined && Number.isFinite(n)) segments.at(-1)!.push([index, n]); else if (segments.at(-1)!.length) segments.push([]); });
      return <g key={order}>{segments.filter(segment => segment.length > 1).map((segment, key) => <polyline key={key} className={`region-trend-line ${tone}`} points={segment.map(([index, n]) => `${x(index)},${y(n)}`).join(' ')} />)}
        {segments.flat().map(([index, n]) => <circle key={index} className={`region-trend-dot ${tone}`} cx={x(index)} cy={y(n)} r={3.5}><title>{`${label} · ${weeks[index].from} ~ ${weeks[index].to} · ${format(n, metric)}`}</title></circle>)}
        {prior && Number.isFinite(prior[metric]) && <circle className={`region-trend-dot prior ${tone}`} cx={x(last)} cy={y(prior[metric]!)} r={6}><title>{`${label} · 전주 같은 요일 · ${format(prior[metric], metric)}`}</title></circle>}</g>;
    })}</svg>;
}
