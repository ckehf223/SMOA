import type { ReactNode } from 'react';
import { classGoalMatrix as buildMatrix } from '@legacy/class-goal-matrix.js';
import { CohortTable } from '../../components/report/Cohort';
import { ExportButton, ReportCards, ReportGrid, ReportStatus, ReportTable, column, type Column } from '../../components/report/Report';
import { Field, Notice, Select } from '../../components/ui/basic';
import { PageActions } from '../../components/ui/PageActions';
import { districtChoices, labelOf, scopeParams, scopeQuery, type Scope } from '../../domain/scope';
import { useReport } from '../../hooks/useData';
import { useNavigateProgram } from '../../hooks/useNavigateProgram';
import { useMe, useProgram } from '../../hooks/useSession';
import { periodLabel, reportNumber as number } from '../../lib/format';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import type { FilterOptions, GroupRow, Metric, PerformanceData } from '../../types/performance';
import { Bars, base, countText, Insight, percent, PerformanceForm, ratio, type Performance } from './shared';

const duration = (minutes: number) => Number.isFinite(minutes) ? `${number(Math.floor(minutes / 60))}시간 ${minutes % 60}분` : '—';
const activityKeys = ['activities', 'minutes', 'matched'];
type Choose = ((selection: string) => void) | null;

export function Overview(shared: Performance) {
  const { programId } = useProgram(), me = useMe(), navigate = useNavigateProgram(), { filters, districts, options } = shared, { applied } = filters;
  const member = programId === 'memberData', classes = programId === 'classData', group = member ? '활동자·인도자' : classes ? '반' : '';
  const query = useReport<PerformanceData>(base(programId) + '/data/summary' + scopeQuery(applied));
  const { data } = query, scope: Scope | null = query.stale ? null : applied;
  const choose: Choose = member ? value => filters.submit({ member: value }) : classes && me.permissions.memberData?.read ? value => {
    const { classification, ...params } = scopeParams(applied) as Record<string, string | undefined>;
    navigate('memberData', queryString({ ...params, classification2: classification || 'all', className: value || '__unclassified__' }));
  } : null;
  const exporter = <ExportButton label="데이터 엑셀" url={data ? base(programId) + '/export/summary.xlsx' + scopeQuery(applied) : null} filename={programId + '.xlsx'} disabled={query.fetching || query.stale} />;
  const names = scope && [scope.district ? districtChoices(districts).find(item => item[0] === scope.district)?.[1] : '전체 구역', scope.employment && labelOf(options.employments, scope.employment),
    scope.member && options.members.find(row => row.value === scope.member)?.label, '분류2 ' + (scope.classification ? labelOf(options.classifications, scope.classification) : '전체'), scope.className && '반 ' + labelOf(options.classes, scope.className)];
  return <><PerformanceForm {...shared} query={query} member={member} label="성과 분석 조회 조건">{!group && exporter}</PerformanceForm>{group && <PageActions>{exporter}</PageActions>}
    <ReportStatus query={query} loading="실적을 불러오는 중입니다." />
    {data && <><p className="performance-status" role="status">{data.rows.length ? `${number(data.rows.length)}개 항목을 조회했습니다.` : '조회에 해당하는 기록이 없습니다.'}</p>
      <div className="performance-results" aria-busy={query.fetching}><div className="performance-result-scope"><strong>{periodLabel(data.period)}</strong><span>{names?.filter(Boolean).join(' · ')}</span></div>
        <Results {...{ data, group, choose, options }} showLeaders={member && !scope?.member} selectedClass={scope?.className ?? ''} /></div></>}</>;
}

function Results({ data, group, choose, options, showLeaders, selectedClass }: { data: PerformanceData; group: string; choose: Choose; options: FilterOptions; showLeaders: boolean; selectedClass: string }) {
  const { metrics } = data, total: GroupRow = { district: '전체', group: '합계', selection: '__total__', values: data.total }, isTotal = (row: GroupRow) => row === total;
  const rows = data.rows.length ? [...data.rows, total] : [];
  const lead: Column<GroupRow>[] = [];
  if (group) lead.push(column('group', group, row => isTotal(row) ? <strong className="report-total">합계</strong> : choose ? <button type="button" className="btn small" onClick={() => choose(row.selection)}>{row.group}</button> : row.group, { value: row => row.group }));
  lead.push(column('district', '구역', row => isTotal(row) ? group ? '전체' : <strong className="report-total">전체</strong> : row.district, { value: row => row.district }));
  const stageColumns = metrics.filter(metric => !activityKeys.includes(metric.key)).map(({ key, label }) => column<GroupRow>(key, label, row => number(row.values[key])));
  const heat = metrics.map((metric, index) => column<GroupRow>(metric.key, metric.label, row => <StageCell metric={metric} prior={metrics[index - 1]} values={row.values} total={data.total} />, { value: row => row.values[metric.key] ?? null }));
  const table = { rows, pinnedRow: isTotal, countTotal: !group, rowKey: (row: GroupRow) => row.selection ?? row.district };
  const stages = <ReportTable<GroupRow> title={group ? '기간 내 단계별 실적' : '기간별 단계 실적과 비율'} columns={[...lead, ...(group ? stageColumns : heat)]} {...table} empty="선택 조건에 해당하는 실적이 없습니다."
    description={group ? '찾은 날짜와 저장된 단계 날짜를 기준으로 집계합니다.' + (group === '반' ? ' 담당 구역이 포함된 반 전체를 조회할 수 있습니다. 구역을 선택하면 해당 구역만 집계합니다.' : '')
      : '각 칸에 신규 건수, 직전 단계 대비 비율, 조회 범위 전체 비율과의 차이를 표시합니다.'} />;
  const participation = group && <ReportTable<GroupRow> title={group === '반' ? '반별 참여 데이터' : '개인별 참여와 실적'} {...table} empty="선택 조건에 해당하는 활동이 없습니다."
    columns={[...lead, column('activities', '활동 건수', row => number(row.values.activities)), column('minutes', '노방 순활동시간', row => duration(row.values.minutes), { value: row => row.values.minutes }),
      column('matched', '본인 활동 중 찾기', row => number(row.values.matched)), column('hourly', '시간당 찾기', row => row.values.minutes ? (row.values.matched * 60 / row.values.minutes).toFixed(2) + '건' : '—')]}
    description="활동 건수는 선택한 분류의 기록입니다. 노방 순활동시간은 한 사람의 겹치는 구간을 합산하며, 시간당 찾기는 본인 활동 중 찾기를 순활동시간으로 나눈 값입니다." />;
  const cards = group ? [['찾B', countText(data.total.findings), null, 'target'], ['만픽', countText(data.total.manpik), null, 'flow'], ['활동 건수', countText(data.total.activities), null, 'activity'], ['노방 활동 시간', duration(data.total.minutes), null, 'clock']] as const
    : metrics.slice(0, 4).map(({ key, label }) => [label, countText(data.total[key]), null, 'flow'] as const);
  return <>
    {showLeaders && <Leaders data={data} choose={choose!} />}{group === '반' && data.participation && <ClassParticipation rows={data.participation.engagement} />}
    {group === '반' ? <>{stages}{data.participation && <ClassGoals goals={data.participation.goals} {...{ options, selectedClass, metrics }} />}{participation}</> : <>{participation}{stages}</>}
    {group && <CohortTable data={data} label={group} />}
    <ReportCards label="기간 실적 요약" values={[...cards]} />
    {!data.rows.length ? <Notice>선택 조건에 해당하는 실적이나 활동 기록이 없습니다.</Notice> : group ? <Ranking data={data} group={group} /> : <>
      <Insight title="단계별 신규 실적" text="건수는 같은 기간의 단계별 신규 기록입니다. 비율은 직전 단계 건수 기준입니다." action={<span className="performance-legend">신규 건수 / 직전 단계 대비</span>}>
        <Bars items={metrics.map(({ key, label }, index) => ({ label, value: data.total[key], text: countText(data.total[key]), rate: index ? ratio(data.total[key], data.total[metrics[index - 1].key]) : null }))} />
        <p className="performance-help">직전 단계 건수가 0이거나 집계되지 않은 비율은 —로 표시합니다. 단계마다 집계 대상이 달라 100%를 넘을 수 있습니다.</p></Insight>
      <details className="performance-ratio-details"><summary>비율 산출 건수 보기</summary><ReportTable<Row> title="전체 단계별 실적 비율" description="같은 조회 기간의 두 단계 건수를 비교합니다."
        rows={metrics.slice(1).map((metric, index) => ({ stage: metric.label, prior: metrics[index].label, previous: data.total[metrics[index].key], current: data.total[metric.key] }))}
        columns={[column('prior', '직전 단계'), column('stage', '비교 단계'), column('previous', '직전 건수', row => number(row.previous)), column('current', '비교 건수', row => number(row.current)), column('rate', '실적 비율', row => percent(ratio(row.current, row.previous)))]} /></details></>}
  </>;
}

function StageCell({ metric, prior, values, total }: { metric: Metric; prior?: Metric; values: Record<string, number>; total: Record<string, number> }): ReactNode {
  if (!prior) return number(values[metric.key]);
  const value = ratio(values[metric.key], values[prior.key]), overall = ratio(total[metric.key], total[prior.key]), delta = value === null || overall === null ? 0 : Math.round((value - overall) * 10) / 10;
  return <span className="report-heat-value" data-delta={delta > 0 ? 'over' : delta < 0 ? 'under' : undefined}><strong>{countText(values[metric.key])}</strong><small>{percent(value)}</small>{delta !== 0 && <small>{delta > 0 ? '+' : ''}{delta.toFixed(1)}%p</small>}</span>;
}

function Leaders({ data, choose }: { data: PerformanceData; choose: (selection: string) => void }) {
  return <Insight title="단계별 최다 창출자" text="조회 조건에 해당하는 인도자의 단계별 신규 건수입니다."><div className="performance-leader-cards">{data.metrics.filter(({ key }) => ['findings', 'findA', 'habB', 'bokshin', 'cardReceived'].includes(key)).map(({ key, label }) => {
    const top = Math.max(0, ...data.rows.map(row => row.values[key])), tied = top ? data.rows.filter(row => row.values[key] === top) : [];
    return <article key={key}><h3>{label}</h3>{top ? <p><strong>{number(top)}</strong>건{tied.length > 1 && <small>공동 1위</small>}</p> : <p className="muted">실적 없음</p>}
      {tied.map(row => <button key={row.selection} type="button" className="report-group-link" onClick={() => choose(row.selection)}>{row.group} · {row.district}</button>)}</article>;
  })}</div></Insight>;
}

function Ranking({ data, group }: { data: PerformanceData; group: string }) {
  const { programId } = useProgram(), available = data.metrics.filter(({ key }) => ['findings', 'manpik', 'activities', 'minutes'].includes(key));
  const [saved, setKey] = useViewState(programId, 'overview.metric', available[0]?.key), key = available.some(metric => metric.key === saved) ? saved : available[0]?.key;
  const ranked = data.rows.filter(row => Number.isFinite(row.values[key]) && row.values[key] > 0).toSorted((a, b) => b.values[key] - a.values[key]), cutoff = ranked[Math.min(ranked.length, 5) - 1]?.values[key];
  const items = ranked.filter(row => row.values[key] >= cutoff).map(row => ({ label: row.group, district: group !== '반' ? row.district : undefined, value: row.values[key], text: key === 'minutes' ? duration(row.values[key]) : countText(row.values[key]) }));
  return <Insight title={`주요 ${group} 실적`} text="상위 5개와 같은 수치의 항목을 함께 표시합니다." action={<Field label="비교 지표"><Select value={key} options={available.map(metric => [metric.key, metric.key === 'minutes' ? '노방 시간' : metric.label])} onValue={setKey} /></Field>}>
    {items.length ? <Bars items={items.slice(0, 8)} /> : <Notice>선택한 지표에 실적이 기록된 항목이 없습니다.</Notice>}
    {items.length > 8 && <details className="performance-ratio-details"><summary>동률 {number(items.length - 8)}개 더 보기</summary><Bars items={items.slice(8)} max={items[0].value} /></details>}</Insight>;
}

function ClassParticipation({ rows }: { rows: Row[] }) {
  const rate = (row: Row) => percent(ratio(row.active, row.roster)), fields = [['roster', '현재 명부'], ['active', '전체 활동자'], ['proactive', '적극적 활동자'], ['street', '노방 참여'], ['social', '소셜링 참여']];
  return <div className="class-participation"><Insight title="반별 활동 기록 참여" text="현재 명부에서 기간 내 지역활동기록 상태 1~3을 기록한 구성원을 한 번씩 셉니다.">
    {rows.length ? <div className="class-participation-cards">{rows.map(row => <article key={row.className}><h3>{row.className}</h3><div className="class-card-rate"><small>전체 활동자율</small><strong>{rate(row)}</strong></div>
      <dl>{fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{number(row[key])}명</dd></div>)}</dl></article>)}</div> : <p className="muted">해당하는 반 명부가 없습니다.</p>}</Insight>
    <details className="performance-ratio-details"><summary>반별 활동 기록 표로 보기</summary><ReportTable<Row> title="반별 활동 기록 참여" rows={rows} rowKey={row => row.className} empty="해당하는 반 명부가 없습니다."
      columns={[column('className', '반'), ...fields.map(([key, label]) => column<Row>(key, label)), column('rate', '전체 활동자율', rate)]} /></details></div>;
}

interface GoalCell { target: number | null; actual: number | null; rate: number | null }
interface GoalMatrix { stages: string[]; rows: { className: string; cells: GoalCell[] }[]; hasGoals: boolean }
const classGoalMatrix = buildMatrix as unknown as (goals: Row[], classes: FilterOptions['classes'], selected: string, metrics: Metric[]) => GoalMatrix;
type GoalLine = ReturnType<typeof classGoalMatrix>['rows'][number];
function ClassGoals({ goals, options, selectedClass, metrics }: { goals: Row[]; options: FilterOptions; selectedClass: string; metrics: Metric[] }) {
  const { stages, rows, hasGoals } = classGoalMatrix(goals, options.classes, selectedClass, metrics);
  const columns: Column<GoalLine>[] = [column('className', '반', undefined, { rowHeader: true }), ...stages.flatMap((stage, i) => [
    column<GoalLine>(stage + '.target', '목표', row => countText(row.cells[i].target), { group: stage, headProps: { 'aria-label': stage + ' 목표' } }),
    column<GoalLine>(stage + '.actual', '실적', row => countText(row.cells[i].actual), { group: stage, headProps: { 'aria-label': stage + ' 실적' } }),
    column<GoalLine>(stage + '.rate', '달성률', row => percent(row.cells[i].rate), { group: stage, headProps: { 'aria-label': stage + ' 달성률' }, className: row => { const rate = row.cells[i].rate; return rate !== null && rate >= 100 ? 'class-goal-achieved' : undefined; } })])];
  return <section className="report-block class-goal-block" aria-label="반별 목표 달성"><div className="table-view-heading-row" data-table-controls-host=""><h3>반별 목표 달성</h3></div><p>기간이 일치하는 목표와 같은 반의 전체 분류·직업 실적을 비교합니다. 미설정 목표는 —로 표시합니다.</p>
    {!hasGoals && <p className="muted">선택한 기간과 구역에 등록된 반별 목표가 없습니다.</p>}<p className="muted report-scroll-hint">표를 옆으로 밀어 다른 단계 보기</p>
    <ReportGrid<GoalLine> plain title="반별 목표 달성" tableClass="class-goal-table" rows={rows} rowKey={row => row.className} columns={columns} empty="조회 조건에 해당하는 1·2·3반이 없습니다." /></section>;
}
