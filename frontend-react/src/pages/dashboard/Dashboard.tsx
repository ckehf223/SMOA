import '@legacy-css/dashboard-analysis.css';
import '@legacy-css/dashboard-workbench.css';
import type { FormEvent, ReactNode } from 'react';
import { useState } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { DailyTrend, type DayPoint } from '../../components/charts/DailyTrend';
import { Page } from '../../components/layout/Page';
import { ReportGrid, column } from '../../components/report/Report';
import { Button, Field, LoadError, Notice, Select, StatusTabs } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink, useProgramHref } from '../../components/ui/ProgramLink';
import { useSuspenseQueries } from '@tanstack/react-query';
import { bootQuery, calendarQuery, useBoot, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { asDate, asIso, normalizeDay, shiftDay, todayInSeoul } from '../../lib/dates';
import { reportNumber as number } from '../../lib/format';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { District, Row } from '../../types/common';
import { ActivityPanels, ClassTable, GoalPanels, StageHistory, StagePath, StageScores, type Comparison, type Mode } from './Workbench';

interface Summary { period: { from: string; to: string; regionCode?: string; districtCode?: string }; days: DayPoint[]; districts: Row[]; totals: Row }
const base = '/api/programs/dashboard';
const districtValue = (row: Partial<District>) => row.regionCode && row.districtCode ? row.regionCode + '|' + row.districtCode : '';
const identity = (row: Row) => districtValue(row) || row.name;
const metrics: Record<string, [string, string]> = {
  findings: ['기간 내 찾기', '건'], activities: ['활동 기록', '건'], minutes: ['노방 누적 활동 시간', '분'], people: ['현재 대상자', '명'], dropped: ['현재 탈락', '명'],
};
const modes: [Mode, string][] = [['week', '주별'], ['month', '월별'], ['custom', '기간 지정']];
const tabs = [['performance', '성과 개요'], ['activity', '활동분석'], ['goals', '목표']] as const;
const deltaText = (value: number) => (value > 0 ? '+' : '') + number(value);

export function periodOf(anchor: string, mode: Mode, weekStart = 0, offset = 0): [string, string] {
  const start = asDate(anchor);
  if (mode === 'month') {
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() + offset);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return [asIso(start), asIso(end)];
  }
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7 + offset * 7);
  return [asIso(start), shiftDay(asIso(start), 6)];
}

/** 진행 중인 기간은 지난 기간도 같은 일수까지만 비교한다. */
export function comparisonFor({ from, to }: { from: string; to: string }, mode: Mode, weekStart: number, today: string): Comparison | null {
  if (from > today) return null;
  const through = to < today ? to : today;
  const elapsed = Math.round((Date.parse(through) - Date.parse(from)) / 86_400_000);
  if (mode === 'custom') return { from: shiftDay(from, -elapsed - 1), to: shiftDay(from, -1), label: '직전 같은 일수' };
  const [start, end] = periodOf(from, mode, weekStart, -1), projected = shiftDay(start, elapsed);
  return { from: start, to: to <= today || projected > end ? end : projected, label: mode === 'month' ? '지난달' : '지난주' };
}

const Panel = ({ title, description, className = '', action, children }: { title: string; description?: string; className?: string; action?: ReactNode; children: ReactNode }) =>
  <section className={`panel ${className}`.trim()}><header className="panel-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header><div className="panel-body">{children}</div></section>;

export default function Dashboard() {
  // 두 목록 사이에 의존성이 없으므로 첫 요청에서 함께 가져온다.
  const [{ data: { weekStart } }, { data: initialOptions }] = useSuspenseQueries({
    queries: [calendarQuery, bootQuery<District[]>(base + '/options')],
  });
  const params = useTabSearch();
  const today = todayInSeoul(), initial = new Map(initialOptions.map(row => [districtValue(row), row.name ?? '']));
  const [routed] = useState(() => {
    const from = normalizeDay(params.get('from') || ''), to = normalizeDay(params.get('to') || ''), district = `${params.get('regionCode')}|${params.get('districtCode')}`;
    return from && to && from <= to ? { mode: 'custom', from, to, district: initial.has(district) ? district : '' } : null;
  });
  const [from, to] = periodOf(today, 'week', weekStart);
  const filters = useFilters('dashboard', 'period', { mode: 'week', from, to, district: '' }, routed);
  const { draft, applied } = filters, mode = applied.mode as Mode;
  const [tab, setTab] = useViewState<string>('dashboard', 'tab', 'performance');
  const [invalid, setInvalid] = useState('');

  const options = useBoot<District[]>(base + '/options' + queryString({ asOf: applied.to }));
  const known = new Map(options.map(row => [districtValue(row), row.name ?? '']));
  const [regionCode = '', districtCode = ''] = known.has(applied.district) ? applied.district.split('|') : [];
  const range = { from: applied.from, to: applied.to, regionCode, districtCode };
  const summary = useReport<Summary>(base + '/data/summary' + queryString(range));
  const workbench = useReport<Row>(base + '/data/workbench' + queryString({ ...range, unit: mode }));
  const comparison = comparisonFor(applied as { from: string; to: string }, mode, weekStart, today);
  const prior = useReport<Summary>(comparison ? base + '/data/summary' + queryString({ ...range, from: comparison.from, to: comparison.to }) : null);
  const ready = summary.data && !summary.stale, data = summary.data;

  const apply = (patch: Partial<typeof draft>) => { setInvalid(''); if (!filters.submit(patch)) { summary.reload(); workbench.reload(); if (comparison) prior.reload(); } };
  const setPeriod = (date: string, shift = 0, next = draft.mode as Mode) => {
    if (!date) return;
    const [start, end] = periodOf(date, next, weekStart, shift);
    apply({ mode: next, from: start, to: end });
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft.from > draft.to) setInvalid('시작일은 종료일 이전으로 선택해 주세요.'); else apply({});
  }
  const custom = draft.mode === 'custom', month = draft.mode === 'month';

  return <Page bodyClass="report-view"><div className="dashboard-root dashboard-analysis">
    <form className="filters overview-filters" aria-label="대시보드 조회 조건" onSubmit={submit}>
      <div className="dashboard-period-bar">
        <div className="dashboard-period-switch" role="group" aria-label="집계 단위">{modes.map(([key, label]) =>
          <Button key={key} aria-pressed={key === draft.mode} onClick={() => { if (key === draft.mode) return; if (key === 'custom') filters.set({ mode: key }); else setPeriod(draft.from || today, 0, key); }}>{label}</Button>)}</div>
        {custom ? <div className="dashboard-period-navigation dashboard-custom-period">
          <Field label="시작일"><DateInput label="시작일" required value={draft.from} onChange={value => filters.set({ from: value })} /></Field>
          <Field label="종료일"><DateInput label="종료일" required value={draft.to} onChange={value => filters.set({ to: value })} /></Field></div>
          : <div className="dashboard-period-navigation">
            <button type="button" className="btn icon" aria-label="이전 기간" onClick={() => setPeriod(draft.from, -1)}><Icon name="back" /></button>
            <label className="dashboard-anchor"><span>{month ? '조회월' : '주 기준일'}</span><DateInput key={draft.mode} type={month ? 'month' : 'date'} label={month ? '조회월' : '주 기준일'}
              value={month ? draft.from.slice(0, 7) : draft.from} onChange={value => setPeriod(month && value ? value + '-01' : value)} /></label>
            <button type="button" className="btn icon" aria-label="다음 기간" onClick={() => setPeriod(draft.from, 1)}><Icon name="chevron" /></button>
            <Button look="ghost" className="dashboard-current-period" onClick={() => setPeriod(today)}>{month ? '이번 달' : '이번 주'}</Button></div>}
        <div className="dashboard-scope"><Select aria-label="구역" value={draft.district} options={[['', '권한 내 모든 구역'], ...known]} onValue={district => apply({ district })} />
          <Button look="ghost" onClick={() => { const [start, end] = periodOf(today, 'week', weekStart); apply({ mode: 'week', from: start, to: end, district: '' }); }}>조건 초기화</Button>
          <Button look="primary" type="submit" disabled={summary.fetching}>조회</Button></div>
      </div>
      <div className="dashboard-period-caption"><span role="status"><strong>{summary.fetching ? '조회 중 · ' : ''}{applied.from} — {applied.to}</strong></span>
        <span className="dashboard-period-scope">{known.get(applied.district) || '권한 내 모든 구역'} · 모든 분류 합계</span></div>
    </form>
    {invalid && <Notice kind="error">{invalid}</Notice>}
    {summary.error && !summary.fetching && <LoadError error={summary.error} retry={summary.reload} previous={!!data} />}
    <div className="dashboard-page dashboard-workbench dashboard-reading-workbench" aria-busy={summary.fetching}>
      <StatusTabs tabClass="" className="workbench-tabs dashboard-reading-tabs" tabs={tabs} value={tab} onChange={setTab} label="대시보드 분석 항목" idPrefix="reading-tab" />
      <div className="workbench-view" role="tabpanel" aria-labelledby={`reading-tab-${tab}`}>
        {!data ? !summary.error && <Notice>대시보드 집계를 불러오는 중입니다.</Notice>
          : <Board {...{ tab, data, mode, comparison, today }} details={workbench.stale ? undefined : workbench.data} detailsQuery={workbench}
            prior={ready && !prior.stale ? prior.data : undefined} priorFailed={!!prior.error} options={options}
            selected={applied.district} chooseDistrict={district => apply({ district })} openPeriod={row => custom ? apply({ from: row.from, to: row.to }) : setPeriod(row.from)} />}
      </div></div>
  </div></Page>;
}

function Board({ tab, data, mode, comparison, today, details, detailsQuery, prior, priorFailed, options, selected, chooseDistrict, openPeriod }: {
  tab: string; data: Summary; mode: Mode; comparison: Comparison | null; today: string; details?: Row; detailsQuery: ReturnType<typeof useReport<Row>>; prior?: Summary; priorFailed: boolean;
  options: District[]; selected: string; chooseDistrict: (value: string) => void; openPeriod: (row: { from: string; to: string }) => void;
}) {
  const href = useProgramHref();
  const { from, to, regionCode, districtCode } = data.period, scope = { from, to, regionCode, districtCode };
  const days = data.days.filter(({ day }) => day <= today), reportDate = from <= today && today <= to ? today : to;
  const districtFor = (row: Row) => {
    if (districtValue(row)) return row as District;
    const matches = options.filter(option => option.name === row.name);
    return matches.length === 1 ? matches[0] : null;
  };
  const retry = detailsQuery.error && !detailsQuery.fetching ? <div className="dashboard-retry"><Notice kind="error">대시보드 상세 집계를 불러오지 못했습니다.</Notice><Button look="small" onClick={detailsQuery.reload}>다시 조회</Button></div>
    : <Notice>상세 집계를 불러오는 중입니다.</Notice>;
  const scoreBoard = (keys: string[]) => <section className="panel workbench-scoreboard" aria-label="주요 지표">{keys.map(key => <article key={key}><h2>{metrics[key][0]}</h2>
    <div className="workbench-score-value"><strong>{number(data.totals[key])}{Number.isFinite(data.totals[key]) && <small>{metrics[key][1]}</small>}</strong></div></article>)}</section>;

  if (tab === 'activity') return <>
    {details ? <ActivityPanels activity={details.activity} comparison={mode === 'month' ? '전월' : mode === 'week' ? '전주' : '직전 기간'}
      link={<ProgramLink className="dashboard-analysis-link" to="regionalActivity" query={{ mode: 'range', ...scope }}>지역활동기록 보기</ProgramLink>} />
      : <>{scoreBoard(['activities', 'minutes', 'findings'])}{retry}</>}
    <Panel title="구역별 활동 현황" description="활동 건수는 전체 분류, 시간은 노방 기록 구간 합계" action={<ProgramLink className="dashboard-analysis-link" to="memberData" query={scope}>개인별 분석</ProgramLink>}>
      <ReportGrid<Row> plain title="구역별 활동 현황" rows={data.districts} rowKey={identity} empty="표시할 구역이 없습니다." columns={[column('name', '구역'),
        ...['activities', 'minutes'].map(key => column<Row>(key, `${metrics[key][0]} (${metrics[key][1]})`, row => <span className="numeric">{number(row[key])}</span>))]} /></Panel></>;
  if (tab === 'goals') return details ? <GoalPanels data={details} from={from} to={to} /> : retry;

  const ranked = data.districts.toSorted((a, b) => (b.findings ?? -1) - (a.findings ?? -1)), highest = Math.max(1, ...ranked.map(row => row.findings ?? 0));
  const drill = (day: string) => href('regionData', { from: day, to: day, regionCode, districtCode, classification2: 'all' });
  const trendPanel = <Panel title="일별 찾기 흐름" description="날짜별 점을 선택하면 해당 날짜의 구역별 데이터로 이동합니다." className="dashboard-trend-panel"
    action={<ProgramLink className="dashboard-analysis-link" to="regionData" query={{ view: 'trend', anchor: shiftDay(reportDate, 1), regionCode, districtCode }}>구역별 8주 추이</ProgramLink>}>
    <div className="dashboard-chart-body"><DailyTrend key={from + to} days={days} previous={prior?.days ?? []} comparison={comparison} href={drill} linkText="이 날짜의 구역별 데이터" />
      {priorFailed && <p className="muted dashboard-week-ranges">현재 기간의 일별 찾기만 표시합니다.</p>}</div></Panel>;
  return <>
    {details ? <StageScores data={details} mode={mode} comparison={comparison} /> : scoreBoard(['findings', 'people', 'dropped'])}
    <Panel title="구역별 찾기 증감" className="dashboard-change-panel" description={comparison ? `${comparison.from} ~ ${comparison.to} 비교 · 절대 증감 기준 상위 3개 구역` : '조회 기간과 직전 기간의 변화'}>
      <div className="dashboard-change-results">{prior && comparison ? <DistrictChanges {...{ data, prior, comparison, districtFor }} />
        : <p className="muted">{priorFailed ? '직전 기간을 조회하지 못했습니다.' : comparison && days.length ? '직전 기간과 비교하는 중입니다.' : '집계된 조회일이 없습니다.'}</p>}</div></Panel>
    {details ? <><div className="workbench-trend-grid dashboard-overview-trends">{trendPanel}<StageHistory data={details} mode={mode} openPeriod={openPeriod} /></div>
      <StagePath data={details} /><ClassTable data={details} scope={scope} /></> : <>{trendPanel}{retry}</>}
    <Panel title="구역별 찾기 현황" description="찾기 건수 순" className="dashboard-district-panel" action={<ProgramLink className="dashboard-analysis-link" to="districtDailyReport"
      query={{ date: reportDate, regionCode, districtCode, period: mode === 'custom' ? 'day' : mode }}>구역별 보고</ProgramLink>}>
      {ranked.length ? <ol className="dashboard-district-bars">{ranked.map(row => {
        const option = districtFor(row), value = option && districtValue(option), counted = Number.isFinite(row.findings);
        return <li key={identity(row)}>{value && value !== selected ? <button type="button" className="dashboard-district-name dashboard-district-link" title={`${row.name}으로 조회`} onClick={() => chooseDistrict(value)}>{row.name}</button>
          : <span className="dashboard-district-name">{row.name}</span>}<strong>{counted ? number(row.findings) + '건' : '—'}</strong>
          <progress className="dashboard-bar-track" max={highest} value={counted ? row.findings : 0} aria-hidden="true" /></li>;
      })}</ol> : <Notice>조회 범위에 표시할 구역이 없습니다.</Notice>}</Panel></>;
}

function DistrictChanges({ data, prior, comparison, districtFor }: { data: Summary; prior: Summary; comparison: Comparison; districtFor: (row: Row) => District | null }) {
  const before = new Map(prior.districts.map(row => [identity(row), row.findings]));
  const ranked = data.districts.filter(row => before.has(identity(row))).map((row): Row => ({ ...row, prior: before.get(identity(row)), delta: row.findings - before.get(identity(row)) }))
    .filter(row => Number.isFinite(row.delta)).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const tiles = ranked.filter(row => row.delta !== 0).slice(0, 3);
  const link = (row: Row, fallback: ReactNode) => { const option = districtFor(row);
    return option ? <ProgramLink className="dashboard-analysis-link" to="regionData" fallback={fallback} query={{ from: data.period.from, to: data.period.to,
      regionCode: option.regionCode, districtCode: option.districtCode, classification2: 'all' }}>{row.name}</ProgramLink> : fallback; };
  return <>
    {tiles.length ? <div className="dashboard-delta-tiles">{tiles.map(row => <article key={identity(row)} data-direction={row.delta > 0 ? 'up' : 'down'}>
      <div>{link(row, <strong>{row.name}</strong>)}<strong className="dashboard-delta-value">{deltaText(row.delta)}건</strong></div>
      <p>{comparison.label} {number(row.prior)}건 → 조회 기간 {number(row.findings)}건</p></article>)}</div> : <p className="muted">구역별 찾기 건수가 직전 기간과 같습니다.</p>}
    {ranked.length > tiles.length && <details className="dashboard-reading-detail"><summary>전체 구역 비교</summary>
      <ReportGrid<Row> title="전체 구역 비교" rows={ranked} rowKey={identity} columns={[column('name', '구역', row => link(row, row.name), { value: row => row.name }), column('findings', '조회 기간'),
        column('prior', comparison.label), column('delta', '증감', row => deltaText(row.delta) + '건')]} /></details>}</>;
}
