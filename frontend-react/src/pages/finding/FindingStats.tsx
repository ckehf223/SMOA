import '@legacy-css/analysis-detail.css';
import { useRef, useState, type ReactNode } from 'react';
import { FindingChart } from '../../components/charts/FindingChart';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, PeriodPresets, ReportCards, ReportGrid, ReportStatus, ViewTabs, column } from '../../components/report/Report';
import { Button, Field, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { currentWeek, districtChoices } from '../../domain/scope';
import { useBoot, useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { District, Row } from '../../types/common';

const base = '/api/programs/findingStats', formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }), ok = (value: unknown): value is number => Number.isFinite(value);
const number = (value: unknown) => ok(value) ? formatter.format(value) : '—', count = (value: unknown) => ok(value) ? `${number(value)}건` : '—', percent = (value: number | null, total: number) => ok(value) && total > 0 ? `${number(value * 100 / total)}%` : '—';
const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}시`;
const tabs = ['주관자', '회차·장소 점수', '시간대·일자', '미연결 사유'].map((label, index) => [String(index), label] as const);
const Panel = ({ title, children }: { title: string; children: ReactNode }) => <section className="panel"><h3>{title}</h3>{children}</section>;

export default function FindingStats() {
  const calendar = useCalendar();
  const filters = useFilters('findingStats', 'finding.filters', { ...currentWeek(calendar.weekStart), district: '', job: '' }), { draft, applied } = filters;
  const districts = useBoot<District[]>(base + '/options' + queryString({ asOf: applied.to }));
  const [display, setDisplay] = useViewState('findingStats', 'finding.display', { active: 0, empty: false });
  const params = queryString({ from: applied.from, to: applied.to, job: applied.job, ...splitDistrict(applied.district) });
  const query = useReport<Row>(base + '/data/summary' + params), { data } = query;
  const shown = useRef(applied);
  if (data && !query.stale) shown.current = applied;
  const labelOf = (code: string) => data?.jobLabels?.[code] || (code === '__unclassified__' ? '미입력' : code);
  const jobs = [...new Set<string>([...(data?.jobCodes ?? []), '__unclassified__', ...(draft.job ? [draft.job] : [])])];
  const change = (patch: Partial<typeof draft>) => { const next = { ...draft, ...patch }; if (next.from && next.to && next.from > next.to) filters.set(patch); else filters.submit(patch); };
  const pick = (from: string, to: string) => { if (!filters.submit({ from, to })) query.reload(); };
  const actions = <ExportButton label="통계 엑셀" url={data ? base + '/export/summary.xlsx' + params : null} filename="찾기·주관자 통계.xlsx" disabled={query.fetching || query.stale} />;
  return <Page actions={actions} bodyClass="report-view detail-analysis finding-analysis">
    <FilterForm filters={filters} query={query} className="panel detail-filters finding-filters" label="찾기 통계 조회 조건">
      <div className="detail-date-fields"><Field label="찾은 날짜 시작"><DateInput label="찾은 날짜 시작" value={draft.from} max={draft.to} onChange={from => change({ from })} /></Field><Field label="찾은 날짜 종료"><DateInput label="찾은 날짜 종료" value={draft.to} min={draft.from} onChange={to => change({ to })} /></Field></div>
      <div className="detail-select-fields"><Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => change({ district })} /></Field>
        <Field label="주관자 직업구분"><Select value={draft.job} options={[['', '전체 직업구분'], ...jobs.map(code => [code, labelOf(code)] as const)]} onValue={job => change({ job })} /></Field></div>
      <PeriodPresets className="detail-presets" from={draft.from} to={draft.to} onPick={pick} options={{ weekStart: calendar.weekStart }} all extra={<Button look="small" onClick={() => { setDisplay({ ...display, empty: false }); if (!filters.reset()) query.reload(); }}>조건 초기화</Button>} />
      <div className="detail-actions"><Button look="primary" type="submit" disabled={query.fetching}>조회</Button></div></FilterForm>
    <ReportStatus query={query} loading="노방 찾기와 주관 구간을 조회하는 중입니다." />
    {data && <Results {...{ data, labelOf, display, setDisplay }} job={shown.current.job} scope={districts.find(row => JSON.stringify([row.regionCode, row.districtCode]) === shown.current.district)?.name || '전체 구역'} />}</Page>;
}

function Results({ data, labelOf, job, scope, display, setDisplay }: { data: Row; labelOf: (code: string) => string; job: string; scope: string; display: { active: number; empty: boolean }; setDisplay: (display: { active: number; empty: boolean }) => void }) {
  const [leader, setLeader] = useState<Row | null>(null), leaders = data.leaders as Row[], { gaps, venueScores: scores, filters = {} } = data;
  const groups = Map.groupBy(leaders.filter(row => row.sessions.length), row => row.sessions.length as number), top = [...groups].sort(([a], [b]) => b - a).slice(0, 3);
  const unlinked = ok(data.total) && ok(data.linked) ? data.total - data.linked : null, max = Math.max(1, ...data.hours.map((row: Row) => row.total));
  const leaderLink = (row: Row) => <button type="button" className="report-group-link" onClick={() => setLeader(row)}>{row.name}</button>;
  const reasons: Row[] = [['시각 미입력', gaps.missingTime], ['구역 미입력', gaps.missingDistrict], ['주관 구간 없음', gaps.noSession], ['여러 주관자와 겹침', gaps.ambiguous]].map(([label, total]) => ({ label, total }));
  const views = [
    () => <Panel title="주관자별 찾기"><p className="muted">시간당 찾기는 연결 건수를 중복을 합친 순주관시간으로 나눕니다.</p><ReportGrid<Row> title="주관자별 찾기" rows={leaders} empty="선택 조건에 해당하는 주관 기록이 없습니다." columns={[column('name', '주관자', leaderLink, { value: row => row.name }), column('jobCode', '직업구분', row => labelOf(row.jobCode)),
      column('linked', '주관 시간대 찾기'), column('peakHours', '주요 주관 시간대', row => row.peakHours.map(hourLabel).join(', ') || '—'), column('minutes', '순주관시간(분)'), column('efficiency', '시간당 찾기', row => number(row.efficiency))]} /></Panel>,
    () => <Panel title="주관자·장소별 회차 점수"><ReportCards label="회차별 연결 집계" values={[['선택 직업 연결', count(scores.assigned)], ['다른 직업 연결', count(scores.outsideJob)], ['회차 후보 중복', count(scores.ambiguous)], ['연결 근거 부족', count(scores.unmatched)]]} />
      <p className="muted">인도자의 참석 시간과 주관 시간이 겹치는 회차에 찾기 1건당 1점을 줍니다. 주관자·장소 확인이 필요한 회차 {number(scores.unclearSessions)}개 · 시간 미입력 주관 기록 {count(scores.untimedLeaders)}</p>
      <ReportGrid<Row> title="주관자·장소별 회차 점수" rows={scores.rows} empty="선택한 조건에 주관자와 장소가 확인된 회차가 없습니다." columns={[column('rank', '순위'), column('name', '주관자'), column('jobCode', '직업구분', row => labelOf(row.jobCode)), column('place', '주관 장소'), column('sessions', '회차'), column('findings', '연결 찾기(점)'), column('perSession', '회차당 찾기', row => number(row.perSession))]} /></Panel>,
    () => <><Panel title="시간대별 찾기"><p className="muted">시각 미입력 {count(gaps.missingTime)}은 시간대 표에서 빠집니다.</p><FindingChart rows={data.hours} title="시간대별 활동자 수와 찾기 건수" hourly />
      <label className="detail-toggle"><input type="checkbox" checked={display.empty} onChange={event => setDisplay({ ...display, empty: event.target.checked })} />기록 없는 시간대 포함</label>
      <ReportGrid<Row> title="시간대별 찾기" rows={display.empty ? data.hours : data.hours.filter((row: Row) => row.total > 0 || row.workers > 0)} rowKey={row => row.hour} empty="시각이 입력된 활동·찾기가 없습니다." columns={[column('hour', '시간대', row => hourLabel(row.hour)), column('total', '찾기'), column('linked', job ? '선택 직업 연결' : '주관 연결'),
        column('workers', '활동자'), column('workerDays', '연인원'), column('minutes', '순인분'), column('covered', '활동 시간 내 찾기'), column('rate', '건/인시간', row => number(row.minutes ? row.covered * 60 / row.minutes : null)), column('meter', '찾기 분포', row => <meter min={0} max={max} value={row.total} aria-hidden="true" />, { value: row => row.total })]} /></Panel>
      <Panel title="일자별 찾기"><FindingChart rows={data.days} title="일자별 찾기 건수" /><details className="detail-fold"><summary>일자별 수치</summary><ReportGrid<Row> title="일자별 찾기" rows={data.days} rowKey={row => row.date} empty="선택한 기간에 찾기 기록이 없습니다." columns={[column('date', '날짜'), column('total', '찾기'), column('missingTime', '시각 미입력')]} /></details></Panel></>,
    () => <Panel title="미연결 사유"><p className="muted">비중은 주관 구간 미연결 건수를 기준으로 계산합니다.</p><ReportGrid<Row> title="미연결 사유" rows={reasons} rowKey={row => row.label} columns={[column('label', '항목'), column('total', '건수', row => count(row.total)), column('share', '미연결 내 비중', row => percent(row.total, unlinked ?? 0))]} /></Panel>];
  return <div className="detail-results"><ViewTabs label="찾기 통계 보기" items={tabs} value={String(display.active)} onChange={value => setDisplay({ ...display, active: Number(value) })} />
    <div className="detail-scope"><strong>{filters.from || filters.to ? `${filters.from || '처음'} ~ ${filters.to || '최근'}` : '전체 기간'}</strong><span>{scope} · {job ? labelOf(job) : '전체 직업구분'}</span></div>
    <Panel title="기간 내 주관 횟수 상위">{top.length ? <ol className="detail-leader-rank">{top.map(([times, people], index) => <li key={times}><h4>{index + 1}위<span>{number(times)}회</span></h4><ul>{people.map((row, i) => <li key={i}>{leaderLink(row)}</li>)}</ul></li>)}</ol> : <p className="muted">선택 조건에 시간이 입력된 주관 기록이 없습니다.</p>}</Panel>
    <ReportCards label="노방 찾기와 주관 구간 요약" values={[['기간 내 노방 찾기', count(data.total), null, 'target'], ['주관 구간 연결', count(data.linked), `전체 찾기 대비 ${percent(data.linked, data.total)}`, 'flow'],
      [job ? '선택 직업의 연결' : '주관자', job ? count(data.selectedLinked) : `${number(leaders.length)}명`, null, 'people'], ['주관 구간 미연결', count(unlinked), `전체 찾기 대비 ${percent(unlinked, data.total)}`, 'activity']]} />
    <div className="detail-view-stack">{(views[display.active] ?? views[0])()}</div>
    {leader && <Dialog onClose={() => setLeader(null)} className="panel detail-dialog" labelledBy="finding-leader-heading"><header><h3 id="finding-leader-heading">{leader.name} 주관 구간</h3><Button onClick={() => setLeader(null)}>닫기</Button></header><div>
      <p>{labelOf(leader.jobCode)} · 순주관시간 {number(leader.minutes)}분 · 찾기 {count(leader.linked)}</p>{!!leader.missingTime && <p className="muted">구간 시각이 없는 활동 {count(leader.missingTime)}</p>}
      {!!leader.uncertainSessions && <p className="muted">같은 주관자의 여러 구간과 겹친 {leader.uncertainSessions}건은 주관자 합계에 한 번 반영했습니다.</p>}
      <ReportGrid<Row> title="주관 시간과 연결 찾기" rows={leader.sessions} empty="시작과 종료 시각이 기록된 구간이 없습니다." columns={[column('district', '구역'), column('start', '시작'), column('end', '종료'), column('minutes', '주관시간(분)'), column('linked', '연결 찾기')]} /></div></Dialog>}</div>;
}
