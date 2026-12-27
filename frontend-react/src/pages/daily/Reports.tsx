import { useRef, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { column, ReportGrid } from '../../components/report/Report';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { queryString } from '../../lib/query';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { activityOptions, base, count, data as url, type Scope } from './shared';

const actions: Record<string, string> = { NEW: '신규 등록', STAGE: '단계 변경', DROP: '탈락', RETURN: '복귀', DETAIL: '정보 수정' }, kindOf = (row: Row) => row.action === 'STAGE' && !row.toStage ? 'RETURN' : row.action, range = ({ from, to }: Row) => from === to ? from : `${from} ~ ${to}`, difference = (value: number | null) => value != null && value > 0 ? '+' + count(value) : count(value);

export function DailyReports({ scope, context, admin, manage }: { scope: Scope; context: Row; admin: boolean; manage: ReactNode }) {
  const { me, permission } = useProgram(), content = useRef<HTMLDivElement>(null), selected = !!scope.districtCode, regional = admin && me.dataScope?.type === 'ALL', exporting = admin && permission.export, query = useReport<Row>(selected ? url + '/summary' + queryString({ ...scope }) : null), summary = selected ? query.data : undefined;
  if (!selected && !regional && !exporting && !manage) return <Notice>{context.districts.length ? '구역과 일자를 선택한 뒤 조회하세요.' : '조회할 수 있는 구역이 없습니다.'}</Notice>;
  const jumps = ([[regional, 'daily-regional-text', '지역 보고 텍스트', true], [true, 'daily-period-day', '일일 보고', !!summary], [admin, 'daily-period-week', '주간 보고', !!summary], [admin, 'daily-report-comparison', '전주 비교', !!summary], [exporting, 'daily-export', '누적 엑셀', true]] as const).filter(([show]) => show);
  return <div ref={content} style={{ display: 'contents' }}>{selected && <nav className="daily-report-jumps" aria-label="보고서 이동">{jumps.map(([, id, label, ready]) => <Button key={id} look="ghost" disabled={!ready} onClick={() => { const section = content.current!.querySelector('#' + id); section?.scrollIntoView({ block: 'start' }); section?.querySelector('h3')?.focus({ preventScroll: true }); }}>{label}</Button>)}</nav>}
    {manage && <section className="panel daily-attendance-settings" aria-label="출결 설정">
      <div><h3>출결 설정</h3><p className="muted">활동 명단과 일일·주간 집계에서 제외할 구성원을 지정합니다.</p></div>
      {manage}
    </section>}
    {regional && <RegionalText key={'text' + scope.date + scope.regionCode} scope={scope} districts={context.districts} />}
    {selected && <div aria-busy={query.fetching}>{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!summary} /> : !summary && <Notice>{admin ? '일보와 주간 보고를 조회하는 중입니다.' : '일일 보고를 조회하는 중입니다.'}</Notice>}{summary && <><Period id="daily-period-day" label="일일 보고" period={summary.day} context={context} />{admin && <><Period id="daily-period-week" label="주간 보고" period={summary.week} context={context} /><Comparison week={summary.week} previous={summary.previousWeek} comparison={summary.weeklyComparison} context={context} /></>}</>}</div>}
    {exporting && <Cumulative key={'workbook' + scope.date + scope.regionCode} scope={scope} districts={context.districts} />}</div>;
}

function Period({ id, label, period, context }: { id: string; label: string; period: Row; context: Row }) {
  const changes: Row[] = period.changes ?? [], list = <ul className="daily-change-list">{changes.map((row, index) => { const detail = row.action === 'DROP' ? row.dropReason : [row.fromStage, row.toStage].filter(Boolean).join(' → '); return <li key={index}><strong>{row.name}</strong><Badge>{actions[kindOf(row)] || row.action}</Badge><span className="muted daily-change-date">{row.date}</span>{detail && <p className="daily-change-detail">{detail}</p>}</li>; })}</ul>;
  return <section id={id} className="panel daily-report-section"><div className="daily-report-heading"><div className="table-section-title"><h3 tabIndex={-1}>{label}</h3></div><p className="daily-report-period">{range(period)}</p></div><dl className="daily-report-counts">{[['활동자', period.activeCount], ...activityOptions(context).map(([code, name]) => [name, period.statusCounts?.[code]])].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{count(value)}</dd></div>)}</dl>
    {changes.length > 6 ? <details className="daily-report-changes"><summary>대상자 변경 기록 {count(changes.length)}건</summary><div className="daily-change-scroll" role="region" aria-label={label + ' 대상자 변경 기록'} tabIndex={0}>{list}</div></details> : changes.length ? list : <p className="daily-empty">대상자 변경 기록이 없습니다.</p>}</section>;
}
function Comparison({ week, previous, comparison, context }: { week: Row; previous: Row; comparison?: Row; context: Row }) {
  const pair = (name: string, current?: number | null, before?: number | null, delta?: number | null): Row => ({ name, current, before, delta: delta ?? (current == null || before == null ? null : current - before) }), changed = (period: Row, code: string): number | undefined => (period.changes as Row[] | undefined)?.filter(row => kindOf(row) === code).length, inactive: string[] = comparison?.activeToInactive ?? [];
  const rows = [pair('활동자', week.activeCount, previous.activeCount, comparison?.activeDifference), ...activityOptions(context).map(([code, name]) => pair(name, week.statusCounts?.[code], previous.statusCounts?.[code])), ...Object.entries(actions).map(([code, name]) => pair(name, changed(week, code), changed(previous, code)))];
  return <section id="daily-report-comparison" className="panel daily-report-section daily-report-comparison"><div className="daily-report-heading"><div className="table-section-title"><h3 tabIndex={-1}>전주 비교</h3></div></div><p className="daily-comparison-period daily-report-period"><span>이번 주 {range(week)}</span><span>지난주 {range(previous)}</span></p>
    <ReportGrid<Row> plain title="전주 비교" rows={rows} columns={[column('name', '항목'), column('current', '이번 주', row => count(row.current)), column('before', '지난주', row => count(row.before)), column('delta', '증감', row => difference(row.delta))]} /><p>지난주 활동 → 이번 주 비활동 {count(inactive.length)}명{inactive.length > 0 && ' · ' + inactive.join(', ')}</p></section>;
}

const texts = [['dailyText', '일일 보고', 14], ['weeklyText', '주간 활동자', 20]] as const;
function RegionalText({ scope, districts }: { scope: Scope; districts: Row[] }) {
  const regions = [...new Map(districts.filter(row => row.regionCode).map(row => [row.regionCode as string, (row.regionName || row.regionCode) as string]))], [form, setForm] = useState({ date: scope.date, regionCode: regions.some(([code]) => code === scope.regionCode) ? scope.regionCode : regions[0]?.[0] ?? '' }), [asked, setAsked] = useState(form), [active, setActive] = useState(0), [copied, setCopied] = useState(''), area = useRef<HTMLTextAreaElement>(null);
  const query = useReport<Row>(asked.regionCode && asked.date ? url + '/text-report' + queryString(asked) : null), same = form.date === asked.date && form.regionCode === asked.regionCode, report = same && !query.stale && !query.fetching && !query.error ? query.data : undefined, [key, label, rows] = texts[active], text: string = report?.[key] || '';
  const change = (patch: Partial<typeof form>) => { setCopied(''); setForm({ ...form, ...patch }); };
  async function copy() { try { await navigator.clipboard.writeText(text); setCopied(label + ' 텍스트를 복사했습니다.'); toast(label + ' 텍스트를 복사했습니다.', 'ok'); } catch { area.current!.focus({ preventScroll: true }); area.current!.select(); setCopied('텍스트를 선택했습니다. 복사 키 또는 휴대폰의 복사 기능을 사용해 주세요.'); } }
  return <section id="daily-regional-text" className="panel daily-report-section daily-regional-text" aria-busy={query.fetching}><div className="daily-report-heading"><h3 tabIndex={-1}>지역 보고 텍스트</h3></div><p className="muted daily-regional-text-help">지역 전체의 일일 보고와 주간 활동자 명단을 복사합니다. 저장된 활동을 기준으로 활동 상태 1~3을 활동자로 집계합니다.</p>
    <form className="daily-regional-text-filters" aria-label="지역 보고 텍스트 조회 조건" onSubmit={event => { event.preventDefault(); setCopied(''); if (same) query.reload(); else setAsked(form); }}><Field label="지역"><Select required value={form.regionCode} disabled={!regions.length} options={regions.length ? regions : [['', '조회할 수 있는 지역이 없습니다.']]} onValue={regionCode => change({ regionCode })} /></Field><Field label="보고 일자"><DateInput label="보고 일자" value={form.date} required onChange={date => change({ date })} /></Field><Button look="primary" type="submit" icon="search" disabled={!regions.length || query.fetching}>텍스트 조회</Button></form>
    <div className="daily-regional-text-status">{!regions.length ? <Notice>조회할 수 있는 지역이 없습니다.</Notice> : !same ? <Notice>조회 조건이 바뀌었습니다. 텍스트 조회를 눌러 주세요.</Notice> : query.fetching ? <Notice>지역 전체의 보고 텍스트를 조회하는 중입니다.</Notice> : query.error ? <Notice kind="error">{errorMessage(query.error)}</Notice> : report && !report.dailyText && !report.weeklyText && <Notice>조회된 보고 텍스트가 없습니다.</Notice>}</div>
    <p className="muted daily-regional-text-period">{report && `${report.regionName || form.regionCode} · ${report.date} · 주간 ${report.weekFrom} ~ ${report.weekTo} (토~금)`}</p><div className="daily-regional-text-tabs" role="tablist" aria-label="지역 보고 텍스트 종류">{texts.map(([id, name], index) => <button key={id} type="button" className="btn" role="tab" aria-selected={index === active} onClick={() => { setActive(index); setCopied(''); }}>{name}</button>)}</div>
    <p className="muted daily-regional-text-help">주간은 선택한 날짜가 포함된 토요일~금요일입니다. 한 주에 여러 번 기록된 구성원은 적극적·전도비후원·소극적·미활동 순으로 한 번 집계합니다.</p>
    <div className="daily-regional-text-pane" role="tabpanel"><div className="daily-regional-text-preview-head"><h4>{label}</h4><Button look="primary" icon="file" disabled={!text} onClick={() => void copy()}>{label} 복사</Button></div><textarea ref={area} className="daily-regional-text-preview" readOnly rows={rows} spellCheck={false} aria-label={label + ' 텍스트'} value={text} /><p className="muted daily-regional-text-copy-status" role="status">{copied}</p></div></section>;
}

/** 한 번에 하루의 최종 확정 일보만 반영한다. */
function Cumulative({ scope, districts }: { scope: Scope; districts: Row[] }) {
  const pair = (region: string, district: string) => JSON.stringify([region, district]), regions = [...new Map(districts.map(row => [row.regionCode as string, row.regionName as string]))], areas = [['', '전체 지역 · 전체 구역'], ...regions.map(([code, name]) => [pair(code, ''), name + ' · 전체 구역']), ...districts.map(row => [pair(row.regionCode, row.districtCode), row.regionName + ' / ' + row.name])] as [string, string][];
  const [saved, setArea] = useViewState('dailyEvangelism', 'daily.export.area', scope.regionCode ? pair(scope.regionCode, '') : ''), area = areas.some(([key]) => key === saved) ? saved : '', [date, setDate] = useState(scope.date), [file, setFile] = useState<File | null>(null), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function download() {
    setBusy(true); setError('');
    const [regionCode, districtCode] = area ? JSON.parse(area) as [string, string] : ['', ''];
    let body: FormData | undefined;
    if (file) { body = new FormData(); body.append('file', file); if (password) body.append('password', password); }
    try { await api.download(base + '/export/cumulative' + queryString({ from: date, to: date, regionCode, districtCode }), `SMOA-전도일보-${date}.xlsx`, body); setPassword(''); } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  }
  return <section id="daily-export" className="panel daily-report-section"><div className="daily-report-heading"><div className="table-section-title"><h3 tabIndex={-1}>누적 엑셀</h3></div></div><p className="muted">선택한 하루의 최종 확정 일보만 누적 엑셀에 반영합니다. 지역 또는 구역을 선택해 범위를 좁힐 수 있습니다.</p><form className="daily-report-export" onSubmit={event => { event.preventDefault(); void download(); }}>
    <Field label="반영 범위"><Select value={area} disabled={busy} options={areas} onValue={setArea} /></Field><Field label="반영할 일보 일자"><DateInput label="반영할 일보 일자" value={date} required disabled={busy} onChange={setDate} /></Field><Field label="기존 누적 엑셀 (선택)" className="daily-report-template daily-report-file" hint={file ? '선택한 파일: ' + file.name : '선택하지 않으면 새 누적 엑셀로 저장합니다.'}><input type="file" disabled={busy} accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={event => { setFile(event.target.files?.[0] ?? null); setPassword(''); }} /></Field>
    {file && <Field label="파일 열기 암호 (선택)" className="daily-report-template" hint="암호로 보호된 엑셀이면 입력하세요."><input type="password" autoComplete="off" disabled={busy} value={password} onChange={event => setPassword(event.target.value)} /></Field>}<Button look="primary" type="submit" icon="download" disabled={busy || !date}>엑셀 다운로드</Button></form><div role="status">{error && <Notice kind="error">{error}</Notice>}</div></section>;
}
