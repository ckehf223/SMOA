import type { ReactNode } from 'react';
import { ReportGrid, column } from '../../components/report/Report';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { shortDate } from '../../lib/format';
import type { District, Row } from '../../types/common';

export type Mode = 'week' | 'month' | 'custom';
export interface Comparison { from: string; to: string; label: string }
export interface PeriodRow { from: string; to: string; counts: Row }

const tracked = [['CB', '찾B'], ['CA', '찾A'], ['HB', '합B']] as const;
const numbers = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const count = (value?: number | null) => numbers.format(value ?? 0);
const ratio = (part: number, base: number) => base > 0 && Number.isFinite(part) ? part * 100 / base : null;
const percent = (value: number | null) => value !== null && Number.isFinite(value) ? numbers.format(value) + '%' : '—';
const number = (value: number | undefined | null, unit = '') => typeof value === 'number' && Number.isFinite(value) ? count(value) + unit : '—';

function Panel({ title, detail, action, className = '', children }: { title: string; detail?: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return <section className={`panel dashboard-wb-panel ${className}`.trim()}><header className="panel-head"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>{action}</header>{children}</section>;
}
const Delta = ({ value, unit, score }: { value: number; unit: string; score?: boolean }) =>
  <span className="dashboard-wb-delta" data-tone={value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral'} data-score-delta={score ? '' : undefined}>
    {(value > 0 ? '+' : value < 0 ? '−' : '') + count(Math.abs(value)) + unit}</span>;
const Track = ({ value, max, className, label }: { value: number; max: number; className: string; label?: string }) =>
  <progress className={`dashboard-wb-track ${className}`} value={Math.min(value, max)} max={max} aria-label={label} aria-hidden={label ? undefined : true} />;
const Measure = ({ label, amount, detail, tone, glyph, children }: { label: string; amount: string; detail?: string; tone: string; glyph?: string; children?: ReactNode }) =>
  <article className="dashboard-wb-measure" data-tone={tone}><h3>{label}{glyph && <Icon name={glyph} />}</h3><strong>{amount}</strong><p>{detail}</p>{children}</article>;

function Sparkline({ values, label }: { values: number[]; label: string }) {
  const maximum = Math.max(...values.filter(Number.isFinite), 1);
  const segments: [number, number][][] = [[]];
  values.forEach((value, index) => {
    if (Number.isFinite(value)) segments.at(-1)!.push([3 + 94 * index / Math.max(1, values.length - 1), 27 - 23 * value / maximum]);
    else if (segments.at(-1)!.length) segments.push([]);
  });
  return <svg viewBox="0 0 100 30" className="workbench-sparkline" role="img" aria-label={`${label} 최근 ${values.length}개 기간 ${values.map(value => number(value)).join(', ')}건`}>
    {segments.filter(points => points.length).map((points, index) => points.length === 1 ? <circle key={index} cx={points[0][0]} cy={points[0][1]} r={2} />
      : <polyline key={index} points={points.map(point => point.join(',')).join(' ')} />)}</svg>;
}

export function usePerformanceWords(data: Row, mode: Mode, window: Comparison | null) {
  const previous = data.history.at(-2) as PeriodRow | undefined;
  const fallback = mode === 'month' ? '전월' : mode === 'week' ? '전주' : '직전 기간';
  const matching = previous?.from === window?.from && previous?.to === window?.to;
  return { matching, label: matching ? window?.label || fallback : fallback + ' 전체' };
}

export function StageScores({ data, mode, comparison }: { data: Row; mode: Mode; comparison: Comparison | null }) {
  const words = usePerformanceWords(data, mode, comparison);
  const history = data.history as PeriodRow[], current = history.at(-1), previous = history.at(-2);
  return <section className="panel workbench-scoreboard dashboard-wb-stage-scoreboard" aria-label="주요 단계 실적">{tracked.map(([key, label]) => {
    const actual = current?.counts[key], before = previous?.counts[key];
    const difference = Number.isFinite(actual) && Number.isFinite(before) && words.matching ? actual - before : null;
    const relative = difference === null ? null : ratio(difference, before);
    return <article key={key}><h2>{label} 건수</h2>
      <div className="workbench-score-value"><strong>{number(actual)}{Number.isFinite(actual) && <small>건</small>}</strong>
        <Sparkline values={history.map(row => row.counts[key])} label={label} /></div>
      <div className="dashboard-wb-score-change"><small className="dashboard-score-context">{words.label} {number(before, '건')}</small>
        {difference !== null && <div className="dashboard-wb-score-deltas"><Delta value={difference} unit="건" score />{relative !== null && <Delta value={relative} unit="%" score />}</div>}</div>
    </article>;
  })}</section>;
}

export function StageHistory({ data, mode, openPeriod }: { data: Row; mode: Mode; openPeriod: (row: PeriodRow) => void }) {
  const history = data.history as PeriodRow[];
  return <Panel title={`최근 ${mode === 'month' ? '월별' : mode === 'week' ? '주별' : '기간별'} 추이`} detail="기간을 선택하면 해당 기간의 현황을 엽니다." className="dashboard-wb-history">
    <ReportGrid<PeriodRow> plain title="최근 기간별 추이" rowKey={row => row.from} rows={history} columns={[
      column('from', '기간', row => <button type="button" className="btn small ghost" aria-current={row === history.at(-1) ? 'date' : undefined} onClick={() => openPeriod(row)}>
        {mode === 'month' ? row.from.slice(0, 7) : `${shortDate(row.from)} ~ ${shortDate(row.to)}`}</button>),
      ...tracked.map(([key, label]) => column<PeriodRow>(key, label, row => number(row.counts[key])))]} /></Panel>;
}

export const StagePath = ({ data }: { data: Row }) => <Panel title="지역 전체 단계향상률" detail="조회 기간에 출발 단계에 도달한 사람 중 오늘까지 다음 단계에 도달한 비율입니다.">
  <div className="dashboard-wb-path-grid">{(data.conversions as Row[]).map(row => {
    const progress = ratio(row.reached, row.started), title = `${row.from} → ${row.to}`;
    return <article key={title} className="dashboard-wb-path-card"><h3>{title}</h3>
      <div className="dashboard-wb-path-value"><strong>{percent(progress)}</strong><span>{count(row.reached)} / {count(row.started)}명</span></div>
      {progress !== null && <Track value={row.reached} max={row.started} className="dashboard-wb-path-track" label={`${title} ${percent(progress)}`} />}</article>;
  })}</div></Panel>;

export function ClassTable({ data, scope }: { data: Row; scope: Record<string, string | undefined> }) {
  const cell = (row: Row, from: string, to: string) => (row.conversions as Row[]).find(item => item.from === from && item.to === to);
  return <Panel title="반별 단계 실적과 향상률" detail="반 이름을 선택하면 같은 기간의 반별 데이터를 엽니다." className="dashboard-wb-class-table">
    <ReportGrid<Row> plain title="반별 단계 실적과 향상률" rows={data.classes} rowKey={row => row.code || row.name} empty="조회 범위에 반이 없습니다." columns={[
      column('name', '반', row => row.code ? <ProgramLink className="dashboard-analysis-link" to="classData" query={{ className: row.code, ...scope }} fallback={row.name}>{row.name}</ProgramLink> : row.name, { value: row => row.name }),
      ...tracked.map(([key, label]) => column<Row>(key, label, row => number(row.counts[key] ?? 0))),
      ...([['찾B', '찾A'], ['찾A', '합B']] as const).map(([from, to]) => column<Row>(from + to, `${from} → ${to}`, row => {
        const item = cell(row, from, to);
        if (!item) return '—';
        const rate = ratio(item.reached, item.started);
        return <div className="dashboard-wb-readout"><strong className="dashboard-wb-rate-mark" data-rate-tone={rate === null ? undefined : Math.min(4, Math.ceil(rate / 25))}>{percent(rate)}</strong>
          <small>{count(item.reached)} / {count(item.started)}명</small></div>;
      }, { value: row => { const item = cell(row, from, to); return item ? ratio(item.reached, item.started) : null; } }))]} /></Panel>;
}

const coverage = [['active', '활동 기록'], ['inactive', '비활동만 기록'], ['missing', '기록 없음']] as const;

export function ActivityPanels({ activity, comparison, link }: { activity: Row; comparison: string; link: ReactNode }) {
  const { current, previous, members, employments } = activity;
  const channels = activity.channels as Row[], roster = activity.coverageMembers ?? members, recorded = current.active + current.inactive;
  const findings = channels.reduce((sum, item) => sum + (item.findings ?? 0), 0);
  const workersFor = (name: string) => channels.find(row => row.name === name)?.workers ?? 0;
  const street = activity.streetWorkers ?? workersFor('노방');
  const rate = (label: string, workers: number, base: number, text: string, tone: string, glyph: string) =>
    <Measure key={label} label={label} amount={percent(ratio(workers, base))} detail={`${text}${count(workers)}명 / 명부 ${count(base)}명`} tone={tone} glyph={glyph} />;
  const totals: [string, string, string?][] = [];
  if (Number.isFinite(activity.streetSocialWorkers)) totals.push(['노방·소셜링 합산 참여율', percent(ratio(activity.streetSocialWorkers, members)), `고유 참여자 ${count(activity.streetSocialWorkers)}명`]);
  if (Number.isFinite(activity.workers)) totals.push(['전체 활동 참여율', percent(ratio(activity.workers, members)), `고유 참여자 ${count(activity.workers)}명`]);
  if (Number.isFinite(activity.streetMinutes)) totals.push(['노방 순활동 시간', `${count(Math.floor(activity.streetMinutes / 60))}시간 ${count(activity.streetMinutes % 60)}분`,
    activity.streetUnknownTimeCount > 0 ? `시간 미입력 ${count(activity.streetUnknownTimeCount)}건` : undefined]);
  const windowName = comparison === '전월' ? '월별' : comparison === '전주' ? '주별' : '기간별';
  return <>
    <Panel title="명부 활동기록률" detail="기간 중 상태가 기록된 구성원을 한 사람에 한 번씩 집계합니다." className="dashboard-wb-coverage">
      <div className="dashboard-wb-coverage-body">
        <div className="dashboard-wb-coverage-value"><strong>{percent(ratio(recorded, roster))}</strong><span>기록 {count(recorded)}명 / 현재 명부 {count(roster)}명</span></div>
        {roster > 0 && <div className="dashboard-wb-coverage-bar" aria-hidden="true"><Track value={recorded} max={roster} className="dashboard-wb-coverage-segment" />
          <Track value={current.active} max={roster} className="dashboard-wb-coverage-segment dashboard-wb-coverage-active" /></div>}
        <dl className="dashboard-wb-coverage-legend">{coverage.map(([key, label]) => <div key={key} data-coverage-group={key}><dt>{label}</dt>
          <dd><strong>{number(current[key], '명')}</strong><small>{comparison} {number(previous[key], '명')}</small></dd></div>)}</dl>
      </div></Panel>
    <Panel title="분류별 참여와 찾기" detail="현재 명부의 참여 인원과 찾기일 기준 실적입니다. 같은 사람은 참여한 분류별로 집계됩니다." className="dashboard-wb-channels">
      <ReportGrid<Row> plain title="분류별 참여와 찾기" rows={channels} rowKey={row => row.name} empty="이 기간에 분류별 활동과 찾기 기록이 없습니다." columns={[
        column('name', '분류'), column('workers', '참여 인원', row => number(row.workers, '명')), column('findings', '찾기 건수', row => number(row.findings, '건')),
        column('share', '찾기 비중', row => { const share = ratio(row.findings, findings);
          return <div className="dashboard-wb-channel-share">{share !== null && <Track value={row.findings} max={findings} className="dashboard-wb-channel-track" />}<strong>{percent(share)}</strong></div>; },
        { value: row => row.findings })]} /></Panel>
    <Panel title="활동자율" className="dashboard-wb-participation"><div className="dashboard-wb-activity-body"><div className="dashboard-wb-rates">
      {rate('지역 활동자율', current.active, roster, '활동 ', 'regional', 'people')}
      {rate('노방 활동자율', street, members, '참여 ', 'street', 'activity')}
      {rate('소셜링 활동자율', workersFor('소셜링'), members, '참여 ', 'social', 'activity')}
      {rate('전일자 비율', employments['전일자'] ?? 0, members, '', 'full-time', 'people')}
      {rate('반일자 비율', employments['반일자'] ?? 0, members, '', 'part-time', 'people')}</div>
      {totals.length > 0 && <dl className="dashboard-wb-activity-totals">{totals.map(([title, value, note]) => <div key={title}><dt>{title}</dt><dd><strong>{value}</strong>{note && <small>{note}</small>}</dd></div>)}</dl>}
    </div></Panel>
    <Panel title={`${windowName} 지역활동기록`} action={link} className="dashboard-wb-regional-panel"
      detail={`${activity.previousFrom && activity.previousTo ? `${comparison} ${activity.previousFrom} ~ ${activity.previousTo} 비교 · ` : ''}기간 중 상태 1~3을 기록한 인원을 활동자로 집계합니다.`}>
      <div className="dashboard-wb-regional">{([['활동자', current.active, previous.active, 'regional'],
        ['비활동자', current.inactive + current.missing, previous.inactive + previous.missing, 'inactive']] as const).map(([label, value, prior, tone]) =>
        <Measure key={label} label={label} amount={number(value, '명')} tone={tone}><div className="dashboard-wb-comparison"><span>{comparison} {number(prior, '명')}</span>
          {Number.isFinite(prior) && Number.isFinite(value) && <Delta value={value - prior} unit="명" />}</div></Measure>)}</div></Panel>
  </>;
}

export function GoalPanels({ data, from, to }: { data: Row; from: string; to: string }) {
  const { gaps, goals, achieved } = data as { gaps: (Row & District)[]; goals: Row[]; achieved: number };
  return <>
    <Panel title="구역별 목표까지 남은 건수" detail={`1건 이상 등록한 구역·단계 목표 · 달성 ${count(achieved)}개 · 미달 ${count(gaps.length)}개`} className="dashboard-wb-gaps">
      {gaps.length ? <ReportGrid<Row> plain title="구역별 목표까지 남은 건수" rows={gaps} rowKey={(row, index) => row.district + row.stage + index} columns={[
        column('district', '구역', row => row.regionCode && row.districtCode ? <ProgramLink className="dashboard-analysis-link" to="regionData" fallback={row.district}
          query={{ from, to, regionCode: row.regionCode, districtCode: row.districtCode }}>{row.district}</ProgramLink> : row.district, { value: row => row.district }),
        column('stage', '단계'), column('target', '목표', row => number(row.target, '건')), column('actual', '실적', row => number(row.actual, '건')),
        column('remaining', '남은 건수', row => <strong className="dashboard-wb-gap">{number(row.remaining, '건')}</strong>)]} />
        : <p className="dashboard-wb-empty">{achieved ? '이 기간에 등록한 구역별 목표를 모두 달성했습니다.' : '이 기간과 일치하는 1건 이상의 구역 목표가 없습니다.'}</p>}</Panel>
    <Panel title="단계별 목표 달성" detail="조회 기간이 일치하는 구역 목표와 해당 구역의 실적을 비교합니다." className="dashboard-wb-goals-panel"
      action={<ProgramLink className="dashboard-analysis-link" to="goals">목표 입력</ProgramLink>}>
      <div className="dashboard-wb-goals">{goals.map(row => {
        const actual = row.configured ? row.compared : row.allActual, registered = row.target !== null && row.target !== undefined, rate = ratio(actual, row.target);
        const tone = !registered ? 'unset' : row.target === 0 ? 'zero' : row.remaining === 0 ? 'complete' : 'remaining';
        const status = !registered ? '기간 목표 미설정' : row.target === 0 ? '목표 0건' : row.remaining === 0 ? '구역 목표 달성' : `구역별 총 ${count(row.remaining)}건 남음`;
        return <article key={row.stage} className="dashboard-stage-card dashboard-wb-goal-card" data-goal-tone={tone}>
          <h3 className="dashboard-stage-title">{row.stage}<small>{row.configured ? `${count(row.configured)}구역 목표` : '미설정'}</small></h3>
          <div className="dashboard-stage-values"><strong>{number(actual)}<small>{row.configured ? '목표 구역 실적' : '전체 실적'}</small></strong><span>/</span><div>{number(row.target)}<small>목표</small></div></div>
          <div className="dashboard-wb-goal-result"><strong>{percent(rate)}</strong><span>{status}</span></div>
          {rate !== null && <Track value={actual} max={row.target} className="dashboard-wb-goal-track" label={`${row.stage} 목표 달성률 ${percent(rate)}`} />}</article>;
      })}</div></Panel>
  </>;
}
