import { FilterPlace } from '../../components/report/Report';
import '@legacy-css/growth-analysis.css';
import { useRef, useState } from 'react';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { districtChoices, labelOf, MemberField, membersInScope, scopeParams, type Scope } from '../../domain/scope';
import { type Program, type Window } from '../../domain/growth';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { District, Row } from '../../types/common';
import type { FilterOptions } from '../../types/performance';
import { StageGrowth } from './StageGrowth';
import { Trend, type TrendUi } from './Trend';

const periods = [['trend', '종합 분석'], ['week', '단계 · 전주'], ['month', '단계 · 전월']] as const;

export default function Growth({ options, districts, selection }: { options: FilterOptions; districts: District[]; selection: Partial<Scope> }) {
  const { programId } = useProgram(), program = programId as Program, member = program === 'memberData', classView = program === 'classData';
  const today = todayInSeoul();
  const [scope, setScope] = useState({ district: classView ? '' : selection.district ?? '', className: classView ? selection.className ?? '' : '', member: member ? selection.member ?? '' : '' });
  const [period, setPeriod] = useState<string>('trend');
  const [anchor, setAnchor] = useState(today);
  const [metric, setMetric] = useViewState(program, 'growth.metric', 'findings');
  const [ui, setUi] = useState<TrendUi>({ index: 1, dimension: program === 'regionData' ? 'place' : 'slot' });
  const form = useRef<HTMLFormElement>(null);
  const { allPeriod: _all, ...params } = scopeParams(scope);
  const query = useReport<Row>(`/api/programs/${program}/data/growth${queryString({ ...params, period, anchor })}`);
  const members = membersInScope({ district: scope.district }, options, districts);
  const change = (patch: Partial<typeof scope>) => setScope(previous => {
    const next = { ...previous, ...patch };
    return next.member && !membersInScope({ district: next.district }, options, districts).some(row => row.id === next.member) ? { ...next, member: '' } : next;
  });
  const openGroup = (id: string) => {
    if (member) { if (!members.some(row => row.id === id)) return false; change({ member: id }); }
    else if (classView) { const value = id || '__unclassified__'; if (value !== '__unclassified__' && !options.classes.some(row => row.value === value)) return false; change({ className: value }); }
    else { const found = districts.find(row => (row as District & { selection?: string }).selection === id); if (!found) return false; change({ district: JSON.stringify([found.regionCode, found.districtCode]) }); }
    form.current?.scrollIntoView({ block: 'start' });
    return true;
  };
  const move = (days: number) => { const next = shiftDay(anchor, days); setAnchor(!days || next > today ? today : next); };
  const names = [scope.className && labelOf(options.classes, scope.className), !scope.member && scope.district && districtChoices(districts).find(item => item[0] === scope.district)?.[1],
    scope.member && members.find(row => row.id === scope.member)?.name].filter(Boolean);
  const data = query.stale ? undefined : query.data;

  return <><FilterPlace><form ref={form} className="panel growth-filters" aria-label="성장 분석 조회 조건" onSubmit={event => { event.preventDefault(); query.reload(); }}><div className="growth-basic">
    {classView ? <Field label="반"><Select value={scope.className} options={[['', '전체 반'], ...options.classes.map(row => [row.value, row.label] as const), ['__unclassified__', '반 미입력']]} onValue={className => change({ className })} /></Field>
      : <Field label="구역"><Select value={scope.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => change({ district })} /></Field>}
    {member && <MemberField label="개인" value={scope.member} members={members} onChange={id => change({ member: id })} />}
    <Button onClick={() => setScope({ district: '', className: '', member: '' })}>전체 보기</Button></div></form></FilterPlace>
  <div className="growth-analysis"><div className="growth-toolbar">
    <div className="growth-period" role="group" aria-label="비교 기간">{periods.map(([key, label]) => <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}</div>
    <div className="growth-calendar" role="group" aria-label="기준일 이동"><button type="button" aria-label="7일 전" onClick={() => move(-7)}>‹</button><strong>기준일 {anchor}</strong>
      <button type="button" aria-label="7일 뒤" disabled={anchor === today} onClick={() => move(7)}>›</button><button type="button" disabled={anchor === today} onClick={() => move(0)}>오늘</button></div></div>
    {data && period !== 'trend' && <PeriodDates data={data} period={period} />}
    <div role="status" className="growth-status">{!data ? !query.error && (period === 'trend' ? '활동 기록·시간·사후보고, 찾기 장소·요일·시간대와 단계별 실적을 비교하고 있습니다.' : '두 기간의 실적을 비교하고 있습니다.')
      : period === 'trend' ? data.current.to === today && '오늘은 현재까지 입력된 기록을 포함합니다.'
        : [names.join(' · '), data.current.to < data.anchor && '전월이 더 짧아 두 달의 집계 일수를 전월에 맞췄습니다.', data.current.to === today && '오늘 실적은 현재까지 입력된 건수입니다.'].filter(Boolean).join(' · ')}</div>
    <div className="growth-results">{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} /> : data && (period === 'trend'
      ? <Trend key={anchor + JSON.stringify(scope)} data={data as unknown as { current: Window; previous: Window; history: Window[]; metrics: { key: string; label: string }[] }} program={program} ui={ui} setUi={setUi} openGroup={openGroup} />
      : !data.current.rows.length && !data.previous.rows.length ? <Notice>두 기간에 기록된 단계 실적이 없습니다. 비교 날짜나 대상을 바꿔 보세요.</Notice>
        : <StageGrowth key={period + anchor + JSON.stringify(scope)} data={data} program={program} metricKey={metric} setMetric={setMetric} />)}</div>
  </div></>;
}

function PeriodDates({ data, period }: { data: Row; period: string }) {
  const { current, previous } = data, days = 1 + (Date.parse(current.to) - Date.parse(current.from)) / 86_400_000;
  const range = ({ from, to }: { from: string; to: string }) => from === to ? from : from + ' ~ ' + to.slice(from.slice(0, 4) === to.slice(0, 4) ? 5 : 0);
  return <div className="growth-dates"><strong>{range(current)}</strong><span>{period === 'week' ? '전주' : '전월'} {range(previous)}</span><span>각 {days}일</span></div>;
}
