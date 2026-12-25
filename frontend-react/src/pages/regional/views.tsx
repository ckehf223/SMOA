import type { ReactNode } from 'react';
import { column, ReportGrid } from '../../components/report/Report';
import { Button } from '../../components/ui/basic';
import type { Column } from '../../components/ui/DataTable';
import { shiftMonth } from '../../lib/dates';
import type { Row } from '../../types/common';

export const base = '/api/programs/regionalActivity', codes = [1, 2, 3, 4];
const statuses = ['미기록', '적극적 활동자', '전도비 후원자', '소극적 활동자', '비활동자'];
export const num = (value: unknown) => Number(value || 0).toLocaleString('ko-KR'), people = (value: unknown) => num(value) + '명';
export const labelOf = (data: Row, code: unknown): string => data.statusLabels?.[String(code)] || statuses[Number(code)] || '미분류';
export const monthName = (value: string) => { const [year, month] = value.split('-'); return value ? `${year}년 ${Number(month)}월` : '—'; };
const rate = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) + '%' : '—';

export function tally(data: Row): Row {
  const counts = data.countsByStatus || {}, active = [1, 2, 3].reduce((sum, code) => sum + Number(counts[code] || 0), 0), inactive = Number(counts[4] || 0), recorded = active + inactive, unrecorded = Number(counts[0] || 0);
  return { active, inactive, recorded, unrecorded, counts, activeRate: recorded ? active * 100 / recorded : null, coverageRate: recorded + unrecorded ? recorded * 100 / (recorded + unrecorded) : null };
}
export function StatusTag({ data, code }: { data: Row; code: unknown }) {
  const known = codes.includes(Number(code));
  return <span className={`regional-state regional-state-${known ? Number(code) : 'missing'}`}>{known && <span aria-hidden="true">{Number(code)}</span>}{labelOf(data, code ?? 0)}</span>;
}
export const RecordCell = ({ data, row }: { data: Row; row?: Row | null }) => <div className="regional-record-cell"><StatusTag data={data} code={row?.status} />{row && <small>{row.date || '날짜 없는 월별 기록'}</small>}</div>;
export const Pill = ({ children }: { children: ReactNode }) => <span className="regional-pill">{children}</span>;
export const Panel = ({ title, text, aside, className = '', children }: { title: string; text?: string; aside?: ReactNode; className?: string; children: ReactNode }) => <section className={`panel regional-panel ${className}`.trim()}><header className="regional-panel-head"><div><h3>{title}</h3>{text && <p>{text}</p>}</div>{aside}</header>{children}</section>;
export const Grid = ({ title, rows, columns, empty = '조회 조건에 맞는 활동기록이 없습니다.', long, flavor }: { title: string; rows: Row[]; columns: Column<Row>[]; empty?: string; long?: boolean; flavor?: string }) =>
  <ReportGrid<Row> hint={false} title={title} rows={rows} empty={empty} className={['regional-grid', long && 'regional-grid-long', flavor && 'regional-grid-' + flavor].filter(Boolean).join(' ')} columns={columns.map((item, index) => index ? item : { ...item, rowHeader: true })} />;

function Delta({ value, comparable = true, zero = '0명' }: { value: number; comparable?: boolean; zero?: string }) {
  return !comparable ? '—' : value === 0 ? zero : <strong className={`regional-delta ${value > 0 ? 'positive' : 'negative'}`}>{(value > 0 ? '+' : '-') + people(Math.abs(value))}</strong>;
}
export function MonthlySummary({ data, month, scope }: { data: Row; month: string; scope: string }) {
  const current = data.current || tally(data), previous = data.previous || tally({}), now = monthName(month), before = monthName(data.previousMonth || shiftMonth(month + '-01', -1).slice(0, 7)), comparable = !!(current.recorded && previous.recorded), change = (code: number) => Number(current.counts?.[code] || 0) - Number(previous.counts?.[code] || 0);
  return <Panel title="월별 활동 상태 비교" text={`${scope} · ${before}와 ${now} 비교`} className="regional-summary"><div className="regional-metrics">{[['활동자', 'active'], ['비활동자', 'inactive'], ['기록 인원', 'recorded'], ['명부 미기록', 'unrecorded']].map(([label, key]) => <article key={key} className="regional-metric"><h4>{label}</h4><strong>{num(current[key])}<small>명</small></strong><p>{previous.recorded ? '전월 ' + people(previous[key]) : '전월 기록 없음'}<span className="regional-metric-change">{comparable ? <Delta value={current[key] - previous[key]} zero="변동 없음" /> : '비교 불가'}</span></p></article>)}</div>
    <div className="regional-note regional-rates"><span>기록 인원 중 활동자 <strong>{rate(current.activeRate)}</strong></span><span>현재 명부 기록률 <strong>{rate(current.coverageRate)}</strong></span><span>인원 증감에는 월별 기록 범위와 구역 이동이 반영됩니다. 전환은 두 달에 기록된 상태를 비교합니다.</span></div>
    <Grid title="월별 활동 상태 비교" flavor="breakdown" rows={codes.map(code => ({ code }))} columns={[column('label', '활동 상태', row => <StatusTag data={data} code={row.code} />, { value: row => row.code }), column('previous', before, row => previous.recorded ? people(previous.counts?.[row.code]) : '—', { value: row => previous.counts?.[row.code] ?? 0 }), column('current', now, row => <strong>{current.recorded ? people(current.counts?.[row.code]) : '—'}</strong>, { value: row => current.counts?.[row.code] ?? 0 }), column('delta', '증감', row => <Delta value={change(row.code)} comparable={comparable} />, { value: row => change(row.code) })]} /></Panel>;
}
export function DistrictSummary({ data, onPick }: { data: Row; onPick: (row: Row) => void }) {
  const rows: Row[] = data.districtSummaries ?? [], title = '구역별 월간 활동 상태', active = (period?: Row) => period?.recorded ? people(period.active) : '—', change = (row: Row) => (row.current?.active || 0) - (row.previous?.active || 0);
  return rows.length ? <Panel title={title} text="구역명을 눌러 같은 월의 구성원과 전환을 확인할 수 있습니다."><Grid title={title} long flavor="districts" rows={rows} columns={[column('districtName', '구역', row => <Button look="regional-link" onClick={() => onPick(row)}>{row.districtName || '구역 이름 없음'}</Button>, { value: row => row.districtName }), column('previous', '전월 활동자', row => active(row.previous), { value: row => row.previous?.active }), column('current', '조회월 활동자', row => <strong>{active(row.current)}</strong>, { value: row => row.current?.active }),
    column('delta', '활동자 증감', row => <Delta value={change(row)} comparable={!!(row.current?.recorded && row.previous?.recorded)} />, { value: change }), column('inactive', '조회월 비활동자', row => row.current?.recorded ? people(row.current.inactive) : '—', { value: row => row.current?.inactive }), column('unrecorded', '조회월 미기록', row => people(row.current?.unrecorded), { value: row => row.current?.unrecorded })]} /></Panel> : null;
}
function Changes({ data, title, text, rows }: { data: Row; title: string; text?: string; rows: Row[] }) {
  const cell = (key: string, label: string) => column<Row>(key, label, row => <div className="regional-record-cell"><StatusTag data={data} code={row[key]} />{row[key + 'Region'] && <small>{row[key + 'Region']}</small>}</div>, { value: row => row[key] });
  return <Panel title={title} text={text} aside={<Pill>{people(rows.length)}</Pill>}>{rows.length ? <Grid title={title} long={rows.length > 8} flavor="transitions" rows={rows} columns={[column('name', '이름'), cell('from', '전월'), cell('to', '조회월')]} /> : <p className="regional-empty">해당하는 인원이 없습니다.</p>}</Panel>;
}
export function Transitions({ data }: { data: Row }) {
  const of = (direction: string) => ((data.changes ?? []) as Row[]).filter(row => row.direction === direction);
  return <><div className="regional-transitions"><Changes data={data} title="활동으로 전환" text="비활동자(4) → 활동자(1–3)" rows={of('activated')} /><Changes data={data} title="비활동으로 전환" text="활동자(1–3) → 비활동자(4)" rows={of('deactivated')} /></div>
    <details className="panel regional-panel regional-fold"><summary>그 밖의 월별 변화</summary><div className="regional-other-grid"><Changes data={data} title="활동 유형 변경" rows={of('changed')} /><Changes data={data} title="기록상 구역 변경" rows={data.transfers ?? []} /><Changes data={data} title="이번 달 새로 기록" rows={data.entered ?? []} /><Changes data={data} title="전월 기록 · 이번 달 미기록" rows={data.missing ?? []} /></div></details></>;
}
export function DailyHistory({ data, month, onDay }: { data: Row; month: string; onDay: (date: string) => void }) {
  const days = new Map<string, Row>();
  for (const row of (data.dailyRecords ?? []) as Row[]) {
    if (!row.date || !codes.includes(Number(row.status))) continue;
    const day = days.get(row.date) ?? { date: row.date, active: 0, inactive: 0 };
    day[Number(row.status) === 4 ? 'inactive' : 'active']++;
    days.set(row.date, day);
  }
  const rows = [...days.values()].sort((a, b) => b.date.localeCompare(a.date)), title = monthName(month) + ' 일자별 기록';
  return <Panel title={title} text="날짜를 누르면 그날 기록된 구성원을 볼 수 있습니다. 새 기록은 위의 조회일을 선택해 추가하세요." aside={<Pill>{num(rows.length)}일</Pill>}><Grid title={title} long flavor="daily" rows={rows} empty="이 달의 날짜별 기록이 없습니다." columns={[column('date', '기록 날짜', row => <Button look="regional-link" onClick={() => onDay(row.date)}>{row.date} ›</Button>, { value: row => row.date }), column('recorded', '기록 인원', row => people(row.active + row.inactive), { value: row => row.active + row.inactive }), column('active', '활동자', row => people(row.active), { value: row => row.active }), column('inactive', '비활동자', row => people(row.inactive), { value: row => row.inactive })]} /></Panel>;
}
