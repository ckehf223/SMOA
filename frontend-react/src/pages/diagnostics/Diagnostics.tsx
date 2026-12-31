import '@legacy-css/analysis-detail.css';
import { useRef, useState } from 'react';
import { Page } from '../../components/layout/Page';
import { ExportButton, FilterForm, ReportCards, ReportGrid, ReportStatus, ViewTabs, column } from '../../components/report/Report';
import { Button, Field, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { districtChoices } from '../../domain/scope';
import { useBoot, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { asDate, asIso, todayInSeoul } from '../../lib/dates';
import { splitDistrict } from '../../lib/districts';
import { reportNumber } from '../../lib/format';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { District, Row } from '../../types/common';
import { Activity, venueParams, venueSelection, type Place } from './Activity';
import { Demographics, PeriodReview, Staffing } from './Groups';

const base = '/api/programs/diagnostics', periodNames = ['선택 기간', '직전 기간', '두 기간 전'], ok = (value: unknown): value is number => Number.isFinite(value);
const percent = (value: number | null) => ok(value) ? `${(100 * value).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%` : '—', count = (value: unknown) => ok(value) ? `${reportNumber(value)}건` : '—';
const share = (part: number, whole: number) => ok(part) && whole > 0 ? part / whole : null, range = (period: Row) => `${period.from} ~ ${period.to}`;
const tabs = ['기간 비교', '장소·시간대', '단계 관찰', '반별 인력', '대상자 구성'].map((label, index) => [String(index), label] as const);
const noPlace: Place = { place: '', hour: '', weekday: '', district: '' };

export default function Diagnostics() {
  const today = todayInSeoul();
  const filters = useFilters('diagnostics', 'filters', { anchor: today, kind: 'week', district: '' }), { draft, applied } = filters, month = draft.kind === 'month';
  const [tab, setTab] = useViewState('diagnostics', 'tab', '0'), [selection, setPlace] = useViewState('diagnostics', 'location', noPlace);
  const params = { anchor: applied.kind === 'month' ? applied.anchor.slice(0, 7) + '-01' : applied.anchor, kind: applied.kind, ...splitDistrict(applied.district) };
  const districts = useBoot<District[]>(base + '/options' + queryString({ anchor: params.anchor, kind: params.kind }));
  const query = useReport<Row>(base + '/data/summary' + queryString(params)), { data } = query;
  const active = tabs.some(([key]) => key === tab) ? tab : '0';
  const drawn = useRef({ applied, params });
  if (data && !query.stale) drawn.current = { applied, params };
  const shown = drawn.current, localDistricts = shown.applied.district ? [] : districts;
  const place = venueSelection(data?.activity, selection, localDistricts);
  const local = active === '1' && !!data?.activity && !!(place.weekday || place.district);
  const venue = useReport<Row>(local ? base + '/data/venue' + queryString({ ...shown.params, ...venueParams(place, !localDistricts.length) }) : null);
  const change = (patch: Partial<typeof draft>) => { const next = { ...draft, ...patch }; if (!next.anchor) filters.set(patch); else if (!filters.submit(patch)) reload(); };
  function reload() { if (local) venue.reload(); return query.reload(); }
  function shift(direction: number) {
    const date = asDate(direction ? month ? (draft.anchor || today).slice(0, 7) + '-01' : draft.anchor || today : today);
    if (direction && month) date.setUTCMonth(date.getUTCMonth() + direction); else if (direction) date.setUTCDate(date.getUTCDate() + direction * 7);
    const day = asIso(date);
    change({ anchor: day > today ? today : day });
  }
  const exportUrl = base + '/export/summary.xlsx' + queryString(active === '1' ? { ...params, ...venueParams(place, !!applied.district, true), place: place.place ? JSON.parse(place.place) : '', hour: place.hour } : params);
  const shiftButton = (glyph: string, label: string, direction: number) => <Button className="diagnostic-shift" aria-label={label} disabled={direction > 0 && !!data && data.periods[0].period.to >= today} onClick={() => shift(direction)}><Icon name={glyph} /></Button>;
  return <Page bodyClass="report-view detail-analysis diagnostics-analysis"><FilterForm filters={filters} query={{ reload }} className="panel detail-filters diagnostics-filters" label="통계 진단 조회 조건" validate={() => draft.anchor ? '' : '기준일을 선택해 주세요.'}>
    <div className="diagnostic-period-group"><div className="diagnostic-period-unit" role="group" aria-label="기간 단위">{[['week', '주별'], ['month', '월별']].map(([kind, label]) => <Button key={kind} aria-pressed={draft.kind === kind} onClick={() => { if (draft.kind !== kind) change({ kind, anchor: draft.anchor || today }); }}>{label}</Button>)}</div>
      <div className="diagnostic-anchor-row">{shiftButton('back', '이전 기간', -1)}<Field label={month ? '조회월' : '주 기준일'}>{month ? <input type="month" required max={today.slice(0, 7)} value={draft.anchor.slice(0, 7)} onChange={event => change({ anchor: event.target.value && event.target.value + '-01' })} />
        : <DateInput label="주 기준일" value={draft.anchor} max={today} required onChange={anchor => change({ anchor })} />}</Field>{shiftButton('chevron', '다음 기간', 1)}<Button onClick={() => shift(0)}>{month ? '이번 달' : '이번 주'}</Button></div></div>
    <div className="diagnostic-period-scope"><Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...districtChoices(districts)]} onValue={district => change({ district })} /></Field>
      <div className="detail-actions"><Button onClick={() => { setPlace(noPlace); if (!filters.reset()) query.reload(); }}>조건 초기화</Button><Button look="primary" type="submit" disabled={query.fetching}>조회</Button>
        <ExportButton label="진단 엑셀" url={data ? exportUrl : null} filename="통계 진단.xlsx" disabled={query.fetching || query.stale || (local && (venue.fetching || venue.stale || !venue.data))} /></div></div></FilterForm>
    <ReportStatus query={query} loading="기간별 통계와 기록 누락을 조회하는 중입니다." />
    {data && <div className="detail-results" aria-busy={query.fetching}><ViewTabs label="통계 진단 보기" items={tabs} value={active} onChange={setTab} />
      <div className="detail-scope diagnostic-period-caption"><strong>{data.periods[0] ? range(data.periods[0].period) : '선택 기간'}</strong><span>{districtChoices(districts).find(item => item[0] === shown.applied.district)?.[1] || '전체 구역'} · {shown.applied.kind === 'month' ? '월별' : '주별'}</span></div>
      <div>{active === '0' ? <Comparisons data={data} /> : active === '1' ? <Activity data={data.activity} query={venue} place={place} setPlace={setPlace} districts={localDistricts} />
        : active === '2' ? <Cohorts data={data} /> : active === '3' ? <Staffing data={data.staffing} /> : <Demographics data={data.demographics} />}</div>
      {data.periods[0] && <Summary current={data.periods[0]} prior={data.periods[1]} />}</div>}</Page>;
}

function Summary({ current, prior }: { current: Row; prior?: Row }) {
  const { quality: q } = current, delta = (key: string) => { if (!ok(current[key]) || !ok(prior?.[key])) return null; const value = (current[key] as number) - prior![key]; return `직전 기간 대비 ${value > 0 ? '+' : ''}${count(value)}`; };
  return <ReportCards label="선택 기간 통계 진단 요약" values={[['노방 찾기', count(current.roadFindings), delta('roadFindings')], ['노방 활동', count(current.roadActivities), delta('roadActivities')],
    ['찾기 시각 누락', count(q?.findingsWithoutTime), `노방 찾기 대비 ${percent(share(q?.findingsWithoutTime, current.roadFindings))}`], ['활동 시각 누락', count(q?.activitiesWithoutTime), `노방 활동 대비 ${percent(share(q?.activitiesWithoutTime, current.roadActivities))}`]]} />;
}
function Comparisons({ data }: { data: Row }) {
  const rows = data.periods.map((row: Row, index: number) => ({ ...row, label: periodNames[index], range: range(row.period), ...row.quality })) as Row[];
  return <div className="detail-view-stack"><PeriodReview periods={data.periods} /><section className="panel"><h3>기간 비교</h3><p className="muted">한 기록이 여러 항목에서 누락으로 집계될 수 있습니다.</p><ReportGrid<Row> title="기간 비교" rows={rows}
    columns={[column('label', '구분'), column('range', '조회 기간'), column('roadFindings', '노방 찾기'), column('roadActivities', '노방 활동'), column('findingsWithoutTime', '찾기 시각 누락'), column('findingsWithoutPlace', '찾기 장소 누락'), column('activitiesWithoutTime', '활동 시각 누락'), column('activitiesWithoutPlace', '활동 장소 누락'), column('activitiesWithoutWorker', '활동자 누락')]} /></section></div>;
}
function Cohorts({ data }: { data: Row }) {
  const rows = data.periods.flatMap((row: Row, index: number) => row.cohorts.map((value: Row) => ({ ...value, period: periodNames[index] }))) as Row[], [open, setOpen] = useState(false);
  return <section className="panel"><h3>단계 관찰</h3><p className="muted">관찰 기준일 {data.asOf}. 도달 비율은 기준 일수 내 도달 ÷ 관찰 완료입니다. 관찰 완료가 0이면 —로 표시합니다.</p>
    <ReportGrid<Row> title="단계 관찰" rows={rows} columns={[column('period', '기간'), column('label', '단계'), column('days', '기준 일수'), column('started', '전체'), column('completed', '관찰 완료'), column('observing', '관찰 중'), column('reached', '기간 내 도달'), column('rate', '도달 비율', row => percent(row.rate))]} />
    <details className="detail-fold" open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>선택 기간의 구역·반별 도달 내역</summary>{open && <ReportGrid<Row> title="구역·반별 도달 내역" rows={data.groupCohorts.map((row: Row) => ({ ...row, ...row.cohort }))}
      columns={[column('district', '구역'), column('className', '찾기 당시 반'), column('label', '단계'), column('started', '출발'), column('completed', '관찰 완료'), column('reached', '도달'), column('observing', '관찰 중'), column('rate', '도달률', row => percent(row.rate))]} />}</details></section>;
}
