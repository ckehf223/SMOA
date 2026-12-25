import type { ReactNode } from 'react';
import { ReportGrid, column } from '../../components/report/Report';
import type { Row } from '../../types/common';

const roles = ['전일자', '반일자', '직장인', '미입력'], formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 }), ok = (n: unknown): n is number => Number.isFinite(n);
const number = (n: unknown) => ok(n) ? formatter.format(n) : '—', percent = (n: unknown) => ok(n) ? number(100 * n) + '%' : '—', fraction = (a: number, b: number) => b ? a / b : null;
const Panel = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => <section className="panel"><h3>{title}</h3>{hint && <p className="muted">{hint}</p>}{children}</section>;

export function Staffing({ data }: { data: Row }) {
  const rows = data.classes as Row[], label = column<Row>('label', '반');
  const breakdown = (key: string, total?: string) => roles.map(role => column<Row>(key + role, role, row => { const n = row[key][role] || 0; return total ? `${number(n)}명 · ${percent(fraction(n, row[total]))}` : number(n); }));
  return <div className="detail-view-stack">
    <Panel title="반별 명부 구성" hint="현재 명부에 있는 인원을 반과 직업구분별로 집계합니다."><ReportGrid<Row> title="반별 명부 구성" rows={rows} columns={[label, column('roster', '명부 인원'), ...breakdown('roles', 'roster')]} /></Panel>
    <Panel title="실제 노방 참여" hint="활동 당시 반과 현재 반이 일치하는 활동자는 기간에 한 번 셉니다."><ReportGrid<Row> title="반별 노방 참여" rows={rows} columns={[label, column('participants', '참여자'), ...breakdown('participantRoles'), column('hours', '순인시간', row => number(row.minutes / 60)), column('matched', '연결 찾기'), column('rate', '건/인시간', row => number(fraction(row.matched * 60, row.minutes)))]} /></Panel>
    <Panel title="반별 찾기와 7일 내 만픽"><ReportGrid<Row> title="반별 찾기와 도달" rows={rows} columns={[label, column('findings', '찾B'), column('completed', '관찰 완료'), column('reached', '7일 내 만픽'), column('observing', '관찰 중'), column('rate', '도달률', row => percent(fraction(row.reached, row.completed)))]} /></Panel>
    <Panel title="명부 구성과 실적의 관계" hint="구역·반별 직업 인원과 기간 중 찾B 인원의 스피어만 순위상관입니다."><div className="diagnostic-comparison-cards">{data.associations.map((item: Row) => <article key={item.role}><h4>{item.role} 수와 고유 찾B 인원</h4><strong>{number(item.rho)}</strong>
      <p>{item.districts}개 구역 · {item.samples}개 구역·반</p>{item.reason && <small>{item.reason}</small>}</article>)}</div></Panel></div>;
}

export function Demographics({ data }: { data: Row }) {
  return <Panel title="대상자 구성" hint={`선택 기간에 찾은 고유 대상자 ${number(data.total)}명 기준 · 미입력도 구성비에 포함합니다.`}><div className="diagnostic-populations">{([['나이', data.age], ['성별', data.gender], ['거주 권역', data.residence]] as [string, Row][]).map(([label, dist]) => <section key={label}><h4>{label}</h4>
    <small>입력 {dist.recorded}명 · 미입력 {dist.missing}명 · 확인 필요 {dist.uncertain}명</small>{dist.rows.length ? <ul>{dist.rows.map((row: Row) => <li key={row.label}><span>{row.label}</span><strong>{number(row.count)}명 · {percent(row.share)}</strong><progress max={1} value={row.share} aria-label={`${label} ${row.label} 구성비`} /></li>)}</ul>
      : <p>기간 내 찾기 기록이 없습니다.</p>}</section>)}</div></Panel>;
}

interface Measure { label: string; threshold: number; value: (p: Row) => number | null; base: (p: Row) => number; sample: (p: Row) => string; pending?: (p: Row) => unknown; quality?: (p: Row) => unknown; display: (n: number | null) => string; unit: string }
export function PeriodReview({ periods }: { periods: Row[] }) {
  if (periods.length !== 3) return null;
  const measures: Measure[] = [{ label: '노방 인시간당 찾기', threshold: 3, value: p => p.linked.perHour, base: p => p.linked.sessions, sample: p => `${p.linked.matched}건 / ${number(p.linked.minutes / 60)}인시간`,
    quality: p => p.linked.unmatched || Object.entries(p.linkageQuality).some(([key, n]) => key !== 'missingPlace' && key !== 'missingTime' && n), display: number, unit: '건/인시간' },
  ...periods[0].cohorts.map((cohort: Row, i: number): Measure => ({ label: `${cohort.label} · ${cohort.days}일`, threshold: 10, value: p => p.cohorts[i].rate, base: p => p.cohorts[i].completed, sample: p => `${p.cohorts[i].reached}명 / 관찰 완료 ${p.cohorts[i].completed}명`, pending: p => p.cohorts[i].observing, display: percent, unit: '' }))];
  return <Panel title="이번 기간의 변화"><div className="diagnostic-comparison-cards">{measures.map(measure => {
    const [current, prior, earlier] = periods.map(measure.value), delta = current == null || prior == null ? null : current - prior;
    const incomplete = periods.some(p => measure.base(p) < measure.threshold || measure.value(p) == null || measure.pending?.(p) || measure.quality?.(p));
    let status = '추가 관찰';
    if (periods.slice(0, 2).some(p => measure.quality?.(p))) status = '자료 보완';
    else if (!incomplete) { if (current! > prior! && prior! > earlier!) status = '유지 후보'; if (current! < prior! && prior! < earlier!) status = '점검 후보'; if (current === prior) status = '같은 값'; }
    const show = (value: number | null) => measure.display(value) + (value == null ? '' : measure.unit);
    return <article key={measure.label} className="diagnostic-review-card"><header><h4>{measure.label}</h4><span className="diagnostic-review-status">{status}</span></header><strong>{show(current)}</strong><p>{measure.sample(periods[0])}</p>
      <dl><div><dt>직전 기간</dt><dd>{show(prior)}</dd></div><div><dt>증감</dt><dd>{delta == null ? '—' : (delta > 0 ? '+' : '') + number(measure.unit ? delta : delta * 100) + (measure.unit || '%p')}</dd></div></dl>
      {incomplete && <small>{measure.unit ? '기간별 3회차와 활동 연결 기록을 확인하세요.' : '기간별 관찰 완료 10명과 관찰 중 인원을 확인하세요.'}</small>}</article>; })}</div></Panel>;
}
