import { useRef, useState } from 'react';
import { ReportTable, type Column } from '../../components/report/Report';
import { Icon } from '../../components/ui/Icon';
import { Button, Select } from '../../components/ui/basic';
import { changeFor, growthBreakdown, nextStep, pairGroups, stageReview, type Breakdown, type BreakdownRow, type Pair, type Program, type Review, type Stage } from '../../domain/growth';
import { reportNumber as number } from '../../lib/format';
import type { Row } from '../../types/common';

const names = { regionData: '구역', classData: '반', memberData: '개인' };
const directions: Record<string, string> = { up: '증가', steady: '유지', down: '감소', zero: '양쪽 0건' };
const count = (value: number) => number(value) + '건';
const signed = (value: number) => (value > 0 ? '+' : '') + count(value);
const rate = (value: number | null) => value === null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1) + '%';
const pairName = (row: Pair, group: string) => group === '구역' ? row.district : group === '개인' ? row.group + ' · ' + row.district : row.group;
const Colored = ({ direction, text }: { direction: string; text: string }) => <strong data-growth={direction}>{text}</strong>;

export function StageGrowth({ data, program, metricKey, setMetric }: { data: Row; program: Program; metricKey: string; setMetric: (key: string) => void }) {
  const group = names[program], prior = data.period === 'week' ? '전주' : '전월', unit = group === '개인' ? '명' : '개';
  const [selected, setSelected] = useState<BreakdownRow | null>(null);
  const [filter, setFilter] = useState('');
  const detail = useRef<HTMLDivElement>(null), table = useRef<HTMLDivElement>(null);
  const metric = data.metrics.find((item: Row) => item.key === metricKey) ?? data.metrics[0];
  const breakdown = growthBreakdown(pairGroups(data), metric.key), { counts, rows, gained, lost } = breakdown;
  const total = changeFor({ current: data.current.total, previous: data.previous.total }, metric.key);
  const summary = total.previous === 0 && total.current > 0 ? prior + ' 0건으로 증감률을 계산하지 않습니다.' : total.direction === 'zero' ? '두 기간 모두 0건입니다. 다른 단계도 확인해 보세요.'
    : total.delta === 0 && gained ? '증가분과 감소분이 같아 합계는 그대로입니다.' : total.delta === 0 ? '모든 항목에서 건수가 같습니다.' : `증가분 ${count(gained)} · 감소분 ${count(lost)}`;
  const extremes = [['최대 증가', rows.find(row => row.change.direction === 'up')], ['최대 감소', rows.find(row => row.change.direction === 'down')]] as const;
  let offset = 0;
  const stops = Object.entries(counts).flatMap(([key, value]) => { const start = offset; offset += value * 100 / rows.length; return value ? [`var(--growth-${key}) ${start}% ${offset}%`] : []; });
  const review = stageReview(selected ?? { current: data.current.total, previous: data.previous.total }, data.metrics, metric.key);
  const peak = Math.max(1, ...rows.map(row => Math.abs(row.change.delta)));
  const reveal = (node: HTMLDivElement | null) => { node?.focus({ preventScroll: true }); node?.scrollIntoView({ block: 'start' }); };
  const columns: Column<BreakdownRow>[] = [
    { key: 'group', label: group, value: row => pairName(row, group), render: row => <button type="button" className="report-group-link" aria-label={`${pairName(row, group)} 단계별 분석`}
      onClick={() => { setSelected(row); reveal(detail.current); }}>{group === '구역' ? row.district : row.group}{group === '개인' && <small>{row.district}</small>}</button> },
    { key: 'previous', label: prior, render: row => number(row.change.previous) },
    { key: 'current', label: '기준 기간', render: row => <b>{number(row.change.current)}</b> },
    { key: 'delta', label: '증감', value: row => row.change.delta, render: ({ change }) => <span className="growth-difference" data-growth={change.direction}>
      <span aria-hidden="true"><i style={{ width: `${50 * Math.abs(change.delta) / peak}%` }} /></span><strong>{signed(change.delta)}</strong></span> },
    { key: 'rate', label: '증감률', value: row => row.change.rate, render: row => rate(row.change.rate) },
    { key: 'direction', label: '변화', render: row => <Colored direction={row.change.direction} text={directions[row.change.direction]} /> }];
  return <div className="growth-report"><div>
    <section className="growth-card growth-overview" aria-label={`${group}별 종합 분석`}>
      <div className="growth-total" aria-live="polite"><label>비교 단계<Select aria-label="비교 단계" value={metric.key} options={data.metrics.map((item: Row) => [item.key, item.label])} onValue={setMetric} /></label>
        <div><strong>{number(total.current)}</strong>건<Colored direction={total.direction} text={signed(total.delta)} /></div>
        <span>{prior} {count(total.previous)} · {directions[total.direction]} {total.rate !== null && <Colored direction={total.direction} text={rate(total.rate)} />}</span></div>
      <div className="growth-distribution"><div className="growth-ring" aria-hidden="true" style={{ backgroundImage: `conic-gradient(${stops.join(',')})` }}><strong>{number(rows.length)}</strong><span>분석 대상</span></div>
        <ul>{Object.entries(counts).map(([key, value]) => <li key={key} data-growth={key}><span>{directions[key]}</span><strong>{number(value)}{unit}</strong></li>)}</ul></div>
      <div className="growth-summary"><h3>{metric.label} 종합 분석</h3><p>{summary}</p>{extremes.map(([label, row]) => row && <p key={label} className="growth-extreme"><span>{label}</span><b>{pairName(row, group)}</b>
        <Colored direction={row.change.direction} text={signed(row.change.delta)} /></p>)}</div></section></div>
    <div ref={detail} className="growth-detail" tabIndex={-1}><div className="growth-heading"><h3>{selected ? pairName(selected, group) : '조회 범위 전체'}</h3>
      {selected ? <Button look="small" onClick={() => { setSelected(null); detail.current?.focus(); }}>전체 분석으로</Button>
        : <button type="button" className="report-group-link" onClick={() => reveal(table.current)}>{group}별 비교표<Icon name="down" /></button>}</div>
      <div className="growth-panels"><StageChart review={review} prior={prior} choose={setMetric} /><Guidance {...{ review, prior, group }} breakdown={selected ? null : breakdown} /></div></div>
    <div ref={table} className="growth-comparison" tabIndex={-1}><div className="growth-card growth-table"><div className="growth-heading"><span>표에서 이름을 선택하면 단계별 실적과 지향점을 볼 수 있습니다.</span>
      <Select aria-label="변화 유형" value={filter} options={[['', '전체 변화'], ...Object.entries(directions)]} onValue={setFilter} /></div>
      <ReportTable title={`${group}별 ${metric.label} 증감`} columns={columns} rows={rows.filter(row => !filter || row.change.direction === filter)} rowKey={row => row.selection} empty="해당하는 항목이 없습니다." />
      <p className="muted">어느 한 기간이라도 단계 실적이 있는 항목을 표시합니다. {prior} 0건의 증감률은 —로 표시합니다.</p></div></div></div>;
}

function StageChart({ review, prior, choose }: { review: Review; prior: string; choose: (key: string) => void }) {
  const max = Math.max(1, ...review.stages.flatMap(stage => [stage.previous, stage.current]));
  return <section className="growth-card growth-chart" style={{ '--growth-number': number(max).length + 'ch' } as React.CSSProperties}>
    <div className="growth-heading"><h3>단계별 실적</h3><div className="growth-legend"><span>{prior}</span><span>기준 기간</span></div></div>
    <div className="growth-axis" aria-hidden="true"><span>단계</span><span /><span>{prior}</span><span>기준</span><span>증감</span></div>
    {review.stages.map(stage => <button key={stage.key} type="button" className="growth-line" aria-pressed={stage === review.selected} onClick={() => choose(stage.key)}
      aria-label={`${stage.label} 비교 · ${prior} ${count(stage.previous)}, 기준 기간 ${count(stage.current)}, 증감 ${signed(stage.delta)}`}><span>{stage.label}</span>
      <span className="growth-bars" aria-hidden="true"><span className="prior" style={{ width: `${stage.previous * 100 / max}%` }} /><span className="current" style={{ width: `${stage.current * 100 / max}%` }} /></span>
      <span>{number(stage.previous)}</span><b>{number(stage.current)}</b><Colored direction={stage.direction} text={(stage.delta > 0 ? '+' : '') + number(stage.delta)} /></button>)}
    <p className="muted">단계를 누르면 해당 단계로 비교합니다. 각 단계의 도달일 기준 건수입니다.</p></section>;
}

function Guidance({ review, prior, group, breakdown }: { review: Review; prior: string; group: string; breakdown: Breakdown | null }) {
  const { stages, selected, rising, falling, next } = review, more = rising[0], less = falling[0], step = nextStep(selected, breakdown);
  const missing = !stages.some(stage => stage.current) ? '기준 기간' : !stages.some(stage => stage.previous) ? prior : '';
  const text = (stage: Stage) => `${stage.label} ${count(stage.previous)} → ${count(stage.current)} (${signed(stage.delta)})`;
  const concerns = missing ? `${missing}에 기록된 실적이 없습니다. 누락된 기록이 있는지 먼저 확인하세요.` : less ? `${text(less)}. ${less.label} 단계의 진행 일정과 누락된 기록을 먼저 확인하세요.`
    : next ? `${text(next)}. 다음 단계로 이어질 일정과 담당자를 확인하세요.` : '줄어든 단계가 없습니다. 센터등록 전 단계의 진행 일정을 확인하세요.';
  const action = selected.key === 'findings' ? '활동 시간과 시간당 찾기를 비교해 다음 활동 시간대를 정해 보세요.'
    : `${stages[stages.indexOf(selected) - 1]?.label ?? '이전'} 단계에서 ${selected.label} 일정이 잡히지 않은 대상을 점검하세요.`;
  const target = step.type === 'recover' ? `${prior} 수준을 회복하려면 ${count(-selected.delta)}이 더 필요합니다.`
    : step.lag ? `다른 실적이 유지되고 ${pairName(step.lag, group)} 실적이 ${prior} 수준으로 돌아오면 ${count(-step.lag.change.delta)}이 늘어납니다.` : '같은 일수 동안 현재보다 1건 더 늘리는 기준입니다.';
  const steady = stages.filter(stage => stage.direction === 'steady').length, zero = stages.length - rising.length - falling.length - steady;
  const notes = [[`증가 ${rising.length}단계 · 유지 ${steady}단계 · 감소 ${falling.length}단계`,
    (more ? `가장 많이 늘어난 단계는 ${text(more)}입니다.` : '늘어난 단계가 없습니다.') + (zero ? ` 두 기간 모두 0건인 단계는 ${zero}개입니다.` : ''), 'activity'],
  ['우선 점검', concerns, 'search'], [`다음 목표 제안 · ${selected.label} ${count(step.count)}`, target + ' ' + action, 'target']];
  return <section className="growth-card growth-guidance"><h3>분석 및 지향점</h3>{notes.map(([title, body, glyph]) => <div key={glyph} className="growth-note"><Icon name={glyph} /><div><h4>{title}</h4><p>{body}</p></div></div>)}</section>;
}
