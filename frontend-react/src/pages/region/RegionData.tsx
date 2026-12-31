import '@legacy-css/analysis-detail.css';
import '@legacy-css/region-overview.css';
import { useState } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { Page } from '../../components/layout/Page';
import { CohortTable } from '../../components/report/Cohort';
import { ExportButton, FilterForm, FilterHostProvider, PeriodFields, PeriodPresets, ReportGrid, ReportStatus, ReportTable, Segments, ViewTabs, column, type Column } from '../../components/report/Report';
import { Button } from '../../components/ui/basic';
import { Icon } from '../../components/ui/Icon';
import { AgeFilter, currentWeek, emptyScope, labelOf, scopeFromUrl, scopeProblem, scopeQuery, ScopeSelects, type Scope } from '../../domain/scope';
import { useBoot, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { asDate, asIso } from '../../lib/dates';
import { districtKey, districtName } from '../../lib/districts';
import { direction, hoursText, perHour, percentOf, periodLabel, reportNumber as number, signedCount } from '../../lib/format';
import { useViewState } from '../../lib/viewState';
import type { District, Row } from '../../types/common';
import type { FilterOptions } from '../../types/performance';
import Growth from '../growth/Growth';
import { WeeklyTrend } from './WeeklyTrend';

const overviewTabs = [['findings', '찾기 증감'], ['participation', '참여 현황'], ['transitions', '단계향상률'], ['time', '시간대·기록']] as const;
const collator = new Intl.Collator('ko', { numeric: true });

export default function RegionData() {
  const initial = useBoot<FilterOptions & { districts: District[] }>('/api/programs/regionData/data/filter-options');
  const params = useTabSearch();
  const [routed] = useState(() => scopeFromUrl(params, initial.districts, initial));
  const [saved, setView] = useViewState('regionData', 'region.view', 'overview');
  const [asked, setAsked] = useState(params.get('view'));
  const view = asked ?? saved;
  const [display, setDisplay] = useViewState('regionData', 'region.overview-display', { view: 'findings', weekly: false });
  const [trendDistrict, setTrendDistrict] = useState<string | null>(null);
  const week = { ...emptyScope, ...currentWeek(initial.weekStart) };
  const filters = useFilters<Scope>('regionData', 'filters', week, routed), { draft, applied } = filters;
  const options = useBoot<FilterOptions & { districts: District[] }>('/api/programs/regionData/data/filter-options' + (applied.to ? '?asOf=' + encodeURIComponent(applied.to) : ''));
  const { districts } = options;
  const query = useReport<Row>(view === 'trend' || view === 'growth' ? null : '/api/programs/regionData/data/overview' + overviewQuery(applied));
  const show = (key: string) => { setAsked(null); if (key === 'trend' || key === 'growth') setView(key); else { setView('overview'); if (key !== 'overview') setDisplay({ ...display, view: key }); } };
  const growthDistrict = view === 'growth' && trendDistrict !== null ? trendDistrict : applied.district;
  const pick = (from: string, to: string) => { if (!filters.submit({ from, to })) query.reload(); };
  const actions = view !== 'trend' && view !== 'growth' && <ExportButton label="데이터 엑셀" url={query.data ? '/api/programs/regionData/export/region-data.xlsx' + overviewQuery(applied) : null} filename="region-data.xlsx" disabled={query.fetching} />;

  if (view === 'trend' || view === 'growth') return <Page bodyClass="report-view detail-analysis region-analysis"><FilterHostProvider>{slot => <>{slot}
    <ViewTabs className="region-analysis-views" label="구역별 데이터 보기" value={view} onChange={show} items={[['overview', '구역별 실적'], ['trend', '구역별 8주 추이'], ['growth', '성장 분석']]} />
    {view === 'trend' ? <WeeklyTrend start={{ anchor: params.get('anchor') || params.get('to') || '', region: districts.some(row => row.regionCode === params.get('regionCode')) ? params.get('regionCode')! : '', district: routed.district || applied.district }}
      onScope={scope => setTrendDistrict(scope.district)} /> : <Growth options={options} districts={districts} selection={{ district: growthDistrict }} />}</>}</FilterHostProvider></Page>;

  return <Page actions={actions} bodyClass="report-view detail-analysis region-analysis">
    <section className="panel business-filters"><FilterForm filters={filters} query={query} label="구역별 데이터 조회 조건" validate={() => scopeProblem(draft)}>
      <fieldset className="report-period"><legend>조회 기간</legend><PeriodFields from={draft.from} to={draft.to} onChange={filters.set} /></fieldset>
      <ScopeSelects scope={draft} onChange={filters.set} options={options} districts={districts} /><AgeFilter scope={draft} onChange={filters.set} />
      <PeriodPresets from={draft.from} to={draft.to} onPick={pick} options={{ weekStart: options.weekStart }} all extra={<>
        <Button look="ghost" onClick={() => { if (!filters.submit(week)) query.reload(); }}>초기화</Button><Button look="primary" type="submit" disabled={query.fetching}>조회</Button></>} />
    </FilterForm></section>
    <ViewTabs className="region-summary-tabs" label="구역별 분석 보기" value={display.view} onChange={show} items={[...overviewTabs, ['trend', '구역별 8주 추이'], ['growth', '성장 분석']]} />
    <ReportStatus query={query} />
    {query.data && <Overview data={query.data} scope={query.stale ? undefined : applied} options={options} view={display.view} weekly={display.weekly} setWeekly={weekly => setDisplay({ ...display, weekly })} choose={district => filters.submit({ district })} />}
  </Page>;
}
const overviewQuery = (scope: Scope) => scopeQuery({ ...scope, classification: scope.classification || 'all' }, { classification: 'classification2' });

function Overview({ data, scope, options, view, weekly, setWeekly, choose }: { data: Row; scope?: Scope; options: FilterOptions; view: string; weekly: boolean; setWeekly: (weekly: boolean) => void; choose: (district: string) => void }) {
  const total = data.total as Row, rows = [...data.items, total] as Row[], available = new Map((data.districts as District[]).map(row => [districtKey(row), districtName(row)])), selected = scope?.district ?? '';
  const short = new Map((data.districts as District[]).filter(row => !selected || districtKey(row) === selected).map(row => [districtKey(row), row.districtName || row.districtCode]));
  const shortLabel = (row: Row) => { const name = short.get(districtKey(row)); return !name || [...short.values()].filter(item => item === name).length > 1 ? row.name : name; };
  const districtColumn = (label = (row: Row): string => row.name): Column<Row> => ({ key: 'name', label: '구역', value: label, render: row => {
    if (row === total) return <strong className="report-total">{row.name}</strong>;
    const key = districtKey(row);
    return !key || key === selected || !available.has(key) ? label(row) : <button type="button" className="report-group-link" aria-label={`${row.name} 조회`} onClick={() => choose(key)}>{label(row)}</button>;
  } });
  const share = (key: string): Column<Row>['render'] => row => Number.isFinite(row[key]) ? `${percentOf(row[key], row.members)} (${row[key]}명)` : '—';
  const summary = ['찾기·단계 분류2 ' + (!data.classification2 || data.classification2 === 'all' ? '전체' : data.classification2 === '__unclassified__' ? '미입력' : data.classification2)];
  if (scope?.className) summary.push('반 ' + labelOf(options.classes, scope.className));
  if (scope?.employment) summary.push('직업구분 ' + labelOf(options.employments, scope.employment));
  if (scope?.ageUnknown) summary.push('대상자 나이 미상'); else if (scope?.ageFrom || scope?.ageTo) summary.push(`대상자 나이 ${scope.ageFrom || '제한 없음'}~${scope.ageTo || '제한 없음'}세`);
  const note = (workers: number) => `명부 ${number(total.members)}명 중 ${number(workers)}명`, pinned = (row: Row) => row === total;
  const cards = [['노방 참여율', percentOf(total.street, total.members), note(total.street), 'people'], ['소셜링 참여율', percentOf(total.socialing, total.members), note(total.socialing), 'people'],
    ['노방·소셜링 합산 참여율', percentOf(total.combined, total.members), `고유 참여자 ${number(total.combined)}명`, 'activity'],
    ['노방 1인·1시간당 찾기', total.minutes > 0 ? perHour(total.matched, total.minutes) + '건' : '—', `순활동 ${hoursText(total.minutes)} · 연결 ${number(total.matched)}건`, 'clock']];
  return <div className="business-results stack">
    <div className="region-summary-scope"><strong>{periodLabel(data)} · {available.get(selected) || '전체 구역'}</strong><span>{summary.join(' · ')}</span></div>
    <section className="region-kpis" aria-label="조회 범위 핵심 지표">{cards.map(([title, value, detail, glyph]) => <article key={title} className="region-kpi"><div className="region-kpi-heading"><h3>{title}</h3><Icon name={glyph} /></div><strong>{value}</strong><small>{detail}</small></article>)}</section>
    {view === 'participation' ? <>
      <ReportTable<Row> title="구역별 노방·소셜링 참여 구성" rows={rows} pinnedRow={pinned} rowKey={(row, index) => districtKey(row) || `${row.name}|${index}`} columns={[districtColumn(), column('members', '명부'), column('streetOnly', '노방만'), column('both', '두 활동 모두'), column('socialingOnly', '소셜링만'), column('neither', '두 활동 기록 없음')]}
        description="명부 인원을 노방만, 소셜링만, 두 활동 모두, 기록 없음으로 나눠 집계합니다." />
      <ReportTable<Row> title="구역별 핵심 지표" rows={rows} pinnedRow={pinned} rowKey={(row, index) => districtKey(row) || `${row.name}|${index}`} columns={[districtColumn(), column<Row>('street', '노방 참여', share('street')), column('socialing', '소셜링 참여', share('socialing')), column('combined', '합산 참여', share('combined')),
        column('minutes', '노방 순활동', row => hoursText(row.minutes)), column('efficiency', '시간당 찾기', row => perHour(row.matched, row.minutes)), column('findings', '찾기 실적')]} description="참여율의 분모는 조회 범위 내 명부 인원입니다." /></>
      : view === 'transitions' ? <><CohortTable data={data.stages} label="구역" />
        <ReportTable<Row> title="기간 내 단계별 실적" rows={[...data.stages.rows, { district: '조회 합계', values: data.stages.total }]} pinnedRow={row => row.district === '조회 합계'} rowKey={row => row.selection ?? row.district}
          columns={[column('district', '구역'), ...data.stages.metrics.map(({ key, label }: { key: string; label: string }) => column<Row>(key, label, row => number(row.values[key])))]} /></>
        : view === 'time' ? <><Efficiency data={data} series="hours" title="시간대별 노방 효율" /><Efficiency data={data} series="weekdays" title="요일별 노방 효율" /><Intervals days={data.days} weekly={weekly} setWeekly={setWeekly} weekStart={options.weekStart ?? 0} /></>
          : <Findings data={data} column={districtColumn(shortLabel)} label={shortLabel} />}
  </div>;
}

function Findings({ data, column: district, label }: { data: Row; column: Column<Row>; label: (row: Row) => string }) {
  const comparing = !!(data.previousFrom && data.previousTo), title = comparing ? '구역별 찾기 증감' : '구역별 찾기 비중';
  const rows = (data.items as Row[]).filter(row => row.findings > 0 || comparing && row.previous > 0).sort((a, b) => Math.abs(b.change ?? 0) - Math.abs(a.change ?? 0) || b.findings - a.findings || collator.compare(label(a), label(b)));
  const peak = Math.max(1, ...rows.map(row => Math.abs(row.change ?? 0)));
  const columns = [district, column<Row>('findings', '조회 기간', row => `${number(row.findings)}건`), ...(comparing ? [column<Row>('previous', '직전 기간', row => `${number(row.previous)}건`),
    column<Row>('change', '증감', row => <span className="region-change-cell" data-direction={direction(row.change)}><span className="region-change-track" aria-hidden="true">{!!row.change && <progress max={peak} value={Math.abs(row.change)} />}</span><strong>{signedCount(row.change)}</strong></span>, { value: row => row.change })] : []),
  column<Row>('share', '현재 비중', row => percentOf(row.findings, data.total.findings))];
  return <section className="region-summary-panel" aria-label={title}><header className="region-summary-heading"><h3>{title}</h3>
    <p>{comparing ? '직전 같은 일수와 비교해 찾기 건수가 많이 달라진 구역부터 표시합니다.' : '조회 범위의 전체 찾기에서 각 구역이 차지하는 비중입니다.'}</p></header>
    <div className="region-summary-layout"><div className="region-summary-total"><span>조회 기간 찾기</span><strong className="region-summary-number">{number(data.total.findings)}<small>건</small></strong>
      {comparing ? <><strong className="region-summary-net" data-direction={direction(data.total.change)}>직전보다 {signedCount(data.total.change)}</strong><span className="region-summary-baseline">직전 {number(data.total.previous)}건<br />{data.previousFrom} ~ {data.previousTo}</span></>
        : <span className="region-summary-baseline">시작일과 종료일을 선택하면 직전 기간과 비교합니다.</span>}</div>
    {rows.length ? <div className="region-summary-results"><ReportGrid title={title} columns={columns} rows={rows} rowKey={(row, index) => districtKey(row) || `${row.name}|${index}`} /></div>
      : <p className="region-summary-empty">{comparing ? '두 기간 모두 조회 조건에 해당하는 찾기 기록이 없습니다.' : '조회 조건에 해당하는 찾기 기록이 없습니다.'}</p>}</div></section>;
}

function Efficiency({ data, series, title }: { data: Row; series: 'hours' | 'weekdays'; title: string }) {
  const slots = data[series] as Row[], indices = slots.flatMap((row, i) => series === 'weekdays' || row.minutes || row.streetFindings ? [i] : []);
  const groups = [...data.districtHours, { name: data.total.name, [series]: slots }] as Row[];
  const peak = Math.max(0, ...groups.flatMap(group => (group[series] as Row[]).filter(slot => slot.minutes).map(slot => 60 * slot.matched / slot.minutes)));
  return <ReportTable<Row> title={title} rows={indices.length ? groups : []} rowKey={(row, i) => row.name + i} pinnedRow={row => row === groups.at(-1)} empty="시간이 기록된 노방 활동이나 찾기 실적이 없습니다."
    description="활동시간에 연결된 찾기를 노방 순활동 인시간으로 나눕니다. 진할수록 효율이 높습니다." columns={[column('name', '구역'), ...indices.map(index => column<Row>('t' + index, slots[index].time, group => {
      const slot = group[series][index];
      return <span className="report-heat-value" data-level={slot.minutes && peak ? Math.ceil(60 * slot.matched / slot.minutes / peak * 4) : 0}><strong>{perHour(slot.matched, slot.minutes)}</strong>
        {slot.minutes ? <small>{hoursText(slot.minutes)}</small> : slot.streetFindings ? <small>찾기 {number(slot.streetFindings)}건</small> : null}</span>;
    }, { value: group => { const slot = group[series][index]; return slot.minutes ? slot.matched / slot.minutes : null; } }))]} />;
}

function Intervals({ days, weekly, setWeekly, weekStart }: { days: Row[]; weekly: boolean; setWeekly: (weekly: boolean) => void; weekStart: number }) {
  const weeks: Row[] = [];
  if (weekly) for (const day of days) {
    const start = asDate(day.time);
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7);
    const key = asIso(start);
    if (weeks.at(-1)?.key !== key) weeks.push({ key, from: day.time, findings: 0, streetFindings: 0, minutes: 0, matched: 0 });
    const week = weeks.at(-1)!;
    week.time = `${week.from} ~ ${day.time}`;
    for (const count of ['findings', 'streetFindings', 'minutes', 'matched']) week[count] += day[count];
  }
  return <section className="report-block"><h3>기간별 찾기·노방 실적</h3><p className="muted">매주 {'일월화수목금토'[weekStart]}요일부터 조회 기간에 포함된 날짜를 묶습니다.</p>
    <Segments label="실적 집계 단위" items={[['day', '일별'], ['week', '주별']]} value={weekly ? 'week' : 'day'} onChange={value => setWeekly(value === 'week')} />
    <ReportGrid<Row> title={weekly ? '주별 찾기·노방 실적' : '일별 찾기·노방 실적'} rows={weekly ? weeks : days} rowKey={row => row.time} columns={[column('time', '기간'), column('findings', '찾기'), column('streetFindings', '노방 찾기'),
      column('minutes', '노방 순활동', row => hoursText(row.minutes)), column('matched', '노방 활동 중 찾기'), column('efficiency', '시간당 찾기', row => perHour(row.matched, row.minutes))]} /></section>;
}
