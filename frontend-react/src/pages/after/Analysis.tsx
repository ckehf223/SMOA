import type { ReactNode } from 'react';
import { ReportGrid, column } from '../../components/report/Report';
import type { Row } from '../../types/common';

export const viewNames = { opinions: '분석 요약', records: '전체 기록', daily: '일별 활동 집계', monthly: '월별 찾기 실적', checklist: '체크리스트 분석', locations: '장소별 비교', slots: '타임별 비교' };
export type AnalysisView = keyof typeof viewNames;
const formatter = new Intl.NumberFormat('ko-KR'), number = (value: unknown) => formatter.format(Number(value) || 0), percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 }), roles: Record<string, string> = { ORGANIZER: '주관자', PARTICIPANT: '활동자' };
function timeText(minutes: number | null | undefined) {
  if (!minutes) return '—';
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && number(hours) + '시간', rest && rest + '분'].filter(Boolean).join(' ');
}
const Cards = ({ values }: { values: [string, ReactNode][] }) => <div className="after-report-insight-cards">{values.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>;
export { Cards as InsightCards };

export function Analysis({ view, data }: { view: AnalysisView; data: Row }) {
  if (view === 'opinions') return <Insights data={data} />;
  if (view === 'locations' || view === 'slots') return <Breakdown rows={data[view] || []} label={viewNames[view]} />;
  const count = (key: string, label: string) => column<Row>(key, label, row => <span className="numeric">{number(row[key])}</span>);
  if (view === 'checklist') { const rows: Row[] = data.checklist || []; return <div className="after-report-checklist-sections"><OrganizerChecks rows={data.organizerChecklist || []} /><section><h4>활동자 응답 분포</h4><Distribution rows={rows} /><ReportGrid<Row> plain title={viewNames.checklist} rows={rows.some(row => row.total > 0) ? rows : []} empty="조회 조건에 맞는 활동자 응답이 없습니다."
    columns={[column('label', '체크리스트 항목'), count('score1', '아니다'), count('score2', '때때로'), count('score3', '그렇다'), count('total', '응답 수'), column('rate', '그렇다 비율', row => <span className="numeric">{row.score3Rate == null ? '—' : percent.format(row.score3Rate / 100)}</span>)]} /></section></div>; }
  const daily = view === 'daily';
  return <ReportGrid<Row> plain title={viewNames[view]} rows={data[view] || []} empty="조회 조건에 맞는 활동 집계가 없습니다." columns={[column('period', daily ? '활동일' : '활동월'), count('organizerFindings', '전체 찾기 (주관자 보고)'), count('participantFindings', '본인 찾기 (활동자 보고)'), count('organizerReports', '주관자 보고 수'), count('participantReports', '활동자 보고 수'), ...(daily ? [count('headcount', '실제 참여 인원')] : [])]} />;
}

function Insights({ data }: { data: Row }) {
  const daily: Row[] = data.daily || [], overview: Row = data.overview || {}, themes: Row[] = data.opinionThemes || [], opinions: Row[] = data.opinions || [], opinionCount = data.opinionCount || 0, total = (key: string) => daily.reduce((sum, row) => sum + (row[key] || 0), 0);
  const questions = (data.checklist as Row[] || []).filter(row => row.total), ordered = [...questions].sort((a, b) => b.score3Rate - a.score3Rate), strongest = ordered[0], weakest = ordered.at(-1), rate = (row: Row) => percent.format(row.score3Rate / 100);
  return <div className="after-report-insights"><Cards values={[['활동일', number(overview.activeDays ?? daily.length) + '일'], ['주관자 보고', number(total('organizerReports')) + '건'], ['활동자 보고', number(total('participantReports')) + '건'], ['주관자 보고의 전체 찾기', number(total('organizerFindings')) + '건'], ['활동자 보고의 본인 찾기', number(total('participantFindings')) + '건'], ['활동자 누적 활동시간', timeText(overview.participantMinutes)]]} />
    <p className="muted after-report-analysis-note">주관자의 전체 찾기와 활동자의 본인 찾기는 같은 실적이 포함될 수 있어 합산하지 않습니다. 활동시간은 보고된 시간 구간의 합계입니다.</p>
    <section><h4>함께 확인할 내용</h4><ul className="after-report-review-points"><li>찾기 0건으로 보고한 주관자 {number(overview.zeroFindingOrganizerReports)}건, 활동자 {number(overview.zeroFindingParticipantReports)}건입니다. 아래 실제 의견과 함께 활동 상황을 확인하세요.</li>
      {!!overview.personalFindingReports && <li>주관자 본인 찾기는 입력된 보고 {number(overview.personalFindingReports)}건에서 {number(overview.organizerPersonalFindings)}건입니다. 전체 찾기와 구분해 집계했습니다.</li>}{!!overview.unassignedReports && <li>구역이 연결되지 않은 보고 {number(overview.unassignedReports)}건이 있습니다. 전체 기록에서 이름과 소속을 확인할 수 있습니다.</li>}{!!overview.missingTimeReports && <li>유효한 활동시간이 없는 보고 {number(overview.missingTimeReports)}건이 있습니다. 시간당 실적은 시간 입력을 확인한 뒤 비교하세요.</li>}</ul></section>
    <section><h4>장소별 실적</h4><Breakdown rows={(data.locations || []).slice(0, 6)} label="장소별 실적 상위 6곳" /><p className="muted">주관자 전체 찾기 순으로 표시합니다. 전체 장소와 타임은 각각의 비교 탭에서 볼 수 있습니다.</p></section><OrganizerChecks rows={data.organizerChecklist || []} />
    <section><h4>활동자 체크리스트 해석</h4>{strongest ? <p>‘{strongest.label}’에서 ‘그렇다’ 응답이 {rate(strongest)}로 가장 높았습니다(응답 {number(strongest.total)}건).</p> : <p className="muted">조회 기간에 체크리스트 응답이 없습니다.</p>}
      {strongest && weakest && weakest.score3Rate < strongest.score3Rate && <p>‘{weakest.label}’의 ‘그렇다’ 비율은 {rate(weakest)}입니다(응답 {number(weakest.total)}건). 다음 활동 전에 이 항목의 진행 방식을 함께 점검해 보세요.</p>}<Distribution rows={questions} /></section>
    <section><h4>특이사항·비고의 주요 주제</h4><p className="muted">{opinionCount ? `의견이 입력된 보고 ${number(opinionCount)}건에서 정해진 주제별 키워드를 집계했습니다. 같은 보고가 여러 주제에 포함될 수 있습니다.` : '조회 기간에 입력된 의견이 없습니다.'}</p>
      {themes.length ? <ul>{themes.map(theme => <li key={theme.label}><strong>{theme.label}</strong> <span>{number(theme.reports)}건</span></li>)}</ul> : !!opinionCount && <p className="muted">반복해서 확인할 수 있는 분류 키워드가 없습니다.</p>}{!!overview.unclassifiedOpinionReports && <p className="muted">키워드로 분류되지 않은 의견 {number(overview.unclassifiedOpinionReports)}건도 아래 원문에 포함됩니다.</p>}</section>
    <section><h4>실제 활동 의견</h4><p className="muted">최근 활동일 순으로 최대 12건을 표시합니다. 의견은 작성된 내용이며, 긴 의견은 전체 기록에서 확인할 수 있습니다.</p>{opinions.length ? <div className="after-report-opinion-list">{opinions.map((row, index) => <article key={index}><header><strong>{row.date} {roles[row.role]}</strong><span className="muted">{row.location || '장소 미입력'}</span></header><p className="after-report-opinion">{row.text}</p>{row.themes?.length > 0 && <small className="muted">{row.themes.join(' · ')}</small>}</article>)}</div> : <p className="muted">조회 기간에 작성된 활동 의견이 없습니다.</p>}</section></div>;
}
function Breakdown({ rows, label }: { rows: Row[]; label: string }) {
  const count = (key: string, title: string) => column<Row>(key, title, row => number(row[key]) + '건');
  return <ReportGrid<Row> plain title={label} rows={rows} empty="조회 조건에 맞는 사후 보고가 없습니다." columns={[column('label', '장소 / 타임'), count('organizerReports', '주관자 보고'), count('organizerFindings', '전체 찾기'), count('participantReports', '활동자 보고'), count('participantFindings', '본인 찾기'), column('participantMinutes', '활동자 누적 시간', row => timeText(row.participantMinutes), { value: row => row.participantMinutes }),
    column('hourly', '활동자 시간당 찾기', row => row.participantMinutes > 0 && row.participantTimedReports === row.participantReports ? number(Math.round(row.participantFindings * 600 / row.participantMinutes) / 10) + '건' : '—')]} />;
}
function OrganizerChecks({ rows }: { rows: Row[] }) {
  return <section className="after-report-organizer-checks"><h4>주관자 준비와 진행</h4>{rows.some(row => row.total) ? <div className="after-report-check-distribution">{rows.map(row => <article key={row.label}><strong>{row.label}</strong><div className="after-report-check-stats"><span>예 {number(row.yes)}건</span><span>아니오 {number(row.no)}건</span>{!!row.unanswered && <span>미응답 {number(row.unanswered)}건</span>}<strong>{row.yesRate == null ? '응답 없음' : percent.format(row.yesRate / 100)}</strong></div>
    <progress value={row.yes || 0} max={Math.max(1, row.yes + row.no)} aria-label={row.label + ' 예 응답 비율'} /></article>)}</div> : <p className="muted">조회 기간에 주관자 체크리스트 응답이 없습니다.</p>}</section>;
}
const scoreNames = ['아니다', '때때로', '그렇다'], Swatch = ({ index }: { index: number }) => <span className={`after-report-score-swatch after-report-score-${index + 1}`} aria-hidden="true" />;
function Distribution({ rows }: { rows: Row[] }) {
  const answered = rows.filter(row => row.total > 0);
  if (!answered.length) return <p className="muted">조회 기간에 활동자 응답이 없습니다.</p>;
  return <div className="after-report-response-distribution"><div className="after-report-score-legend" role="group" aria-label="활동자 응답 색상 범례">{scoreNames.map((name, index) => <span key={name}><Swatch index={index} />{name}</span>)}</div>
    <div className="after-report-check-distribution">{answered.map(row => { const responses = [row.score1, row.score2, row.score3].map((count: number, index) => ({ count, index, label: scoreNames[index], rate: percent.format(count / row.total) }));
      return <article key={row.label}><header className="after-report-response-heading"><strong>{row.label}</strong><span className="muted">응답 {number(row.total)}건</span></header><div className="after-report-score-track" role="img" aria-label={`${row.label} · 응답 ${number(row.total)}건 · ` + responses.map(item => `${item.label} ${number(item.count)}건 ${item.rate}`).join(', ')}>{responses.map(item => <span key={item.index} className={`after-report-score-${item.index + 1}`} style={{ flexGrow: item.count }} title={`${item.label} ${number(item.count)}건 (${item.rate})`} aria-hidden="true" />)}</div>
        <div className="after-report-response-stats">{responses.map(item => <div key={item.index}><span className="after-report-response-label"><Swatch index={item.index} />{item.label}</span><strong>{item.rate}</strong><span className="muted">{number(item.count)}건</span></div>)}</div></article>; })}</div><p className="muted after-report-response-note">비율은 각 문항의 실제 응답 수를 기준으로 표시합니다.</p></div>;
}
