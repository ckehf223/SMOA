import '@legacy-css/regional-activity.css';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useTabSearch } from '../../hooks/useWorkspace';
import { api } from '../../api/client';
import { Page } from '../../components/layout/Page';
import { column, ExportButton, PeriodPresets } from '../../components/report/Report';
import { ActionButton } from '../../components/form/Editor';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { useCalendar, useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { calendarPeriod, normalizeDay, normalizeMonth, shiftMonth, todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { ImportPreview, RecordEditor, ReportText, RuleEditor } from './Dialogs';
import { base, codes, DailyHistory, Grid, labelOf, MonthlySummary, monthName, Panel, people, Pill, RecordCell, StatusTag, tally, Transitions, DistrictSummary } from './views';

const modes = [['month', '월별'], ['day', '일자별'], ['range', '기간 조회']] as const;
interface View { mode: string; month: string; date: string; from: string; to: string; status: string; scope: string }
type Open = { kind: 'rules' } | { kind: 'edit'; row: Row } | { kind: 'report'; label: string; report: Row } | { kind: 'import'; file: File };

function parameters(view: View) {
  const mode = view.mode === 'day' && !view.date ? 'month' : view.mode, scope = splitDistrict(view.scope);
  return queryString(mode === 'range' ? { mode, from: view.from, to: view.to, status: view.status, ...scope } : { mode, month: view.month, date: mode === 'day' ? view.date : '', ...scope });
}

export default function RegionalActivity() {
  const { permission, me } = useProgram(), calendar = useCalendar(), url = useTabSearch(), today = todayInSeoul(), week = calendarPeriod('week', calendar.weekStart ?? 0, today);
  const [view, setView] = useState<View>(() => {
    const get = (key: string) => url.get(key) ?? '', mode = modes.some(([key]) => key === get('mode')) ? get('mode') : 'month', date = normalizeDay(get('date')), from = normalizeDay(get('from')), to = normalizeDay(get('to'));
    return { mode, date, month: normalizeMonth(get('month')) || (date || today).slice(0, 7), status: /^[1-4]$/.test(get('status')) ? get('status') : '', scope: districtKey({ regionCode: get('regionCode'), districtCode: get('districtCode') }), ...(from && to ? { from, to } : { from: week[0], to: week[1] }) };
  });
  const query = useReport<Row>(base + '/data/list' + parameters(view)), data = query.data, [open, setOpen] = useState<Open | null>(null), uploader = useRef<HTMLInputElement>(null), [range, setRange] = useState({ from: view.from, to: view.to }), canWrite = permission.write, close = () => setOpen(null);
  // 새 조건의 결과가 오기 전에는 직전 결과를 그 조건 그대로 보여 준다.
  const drawn = useRef(view);
  if (data && !query.stale) drawn.current = view;
  const shown = drawn.current;
  const filters = useRef<HTMLElement>(null), openDayPicker = useRef(false);
  useLayoutEffect(() => {
    if (!openDayPicker.current || view.mode !== 'day') return;
    const trigger = filters.current?.querySelector<HTMLButtonElement>('.regional-day-field .smoa-date-trigger');
    // 월별 표가 사라질 때 발생하는 스크롤이 달력을 바로 닫지 않게 위치부터 맞춘다.
    trigger?.scrollIntoView({ block: 'center', behavior: 'instant' });
    const frame = requestAnimationFrame(() => {
      openDayPicker.current = false;
      trigger?.click();
    });
    return () => cancelAnimationFrame(frame);
  }, [view]);
  const districts: Row[] = data?.districts ?? [], repeated = new Set(districts.map(row => row.districtName).filter((name, index, all) => all.indexOf(name) !== index)), scopeLabel = (row: Row) => repeated.has(row.districtName) ? [row.regionName, row.districtName].filter(Boolean).join(' / ') : row.districtName || '구역 이름 없음', district = districts.find(row => districtKey(row) === view.scope);
  const shownDistrict = districts.find(row => districtKey(row) === shown.scope);
  const change = (patch: Partial<View>) => setView({ ...view, ...patch }), selectDay = (date: string) => change({ mode: 'day', date, month: date ? date.slice(0, 7) : view.month });
  const pickRange = (from: string, to: string) => { setRange({ from, to }); change({ from, to }); };
  const scope = <Field label="구역"><Select value={district ? view.scope : ''} options={[['', '전체 구역'], ...districts.map(row => [districtKey(row), scopeLabel(row)] as const)]} onValue={value => change({ scope: value })} /></Field>;
  const edit = (row: Row, label = '수정') => <Button look="small" disabled={query.stale} aria-label={`${row.memberName || row.name || '구성원'} ${label}`} onClick={() => setOpen({ kind: 'edit', row })}>{label}</Button>;
  const remove = (row: Row) => <ActionButton look="small danger" disabled={query.stale} aria-label={(row.memberName || '구성원') + ' 기록 삭제'} confirm="이 날짜의 활동 상태 기록을 지울까요?" success="활동 상태 기록을 지웠습니다." onDone={query.reload} run={() => api.write('DELETE', `${base}/data/items/${encodeURIComponent(row.id)}?version=${encodeURIComponent(row.version)}`)}>삭제</ActionButton>;
  const allMonth = calendarPeriod('month', 0, view.month + '-01'), exportQuery = view.mode === 'day' && !view.date ? queryString({ mode: 'all', from: allMonth[0], to: allMonth[1], ...splitDistrict(view.scope) }) : parameters(view);
  const submit = (event: FormEvent) => { event.preventDefault(); if (range.from === view.from && range.to === view.to) query.reload(); else change(range); };
  return <Page bodyClass="regional-page"><section ref={filters} className="panel regional-filters" aria-label="지역활동기록 조회 조건" data-mode={view.mode}>
    <div className="regional-mode-bar"><div className="regional-mode-switch" role="group" aria-label="조회 방식">{modes.map(([key, label]) => <Button key={key} look={key === view.mode ? 'primary' : ''} aria-pressed={key === view.mode} onClick={() => key !== view.mode && change({ mode: key, date: '' })}>{label}</Button>)}</div>
      <div className="regional-tools">{me.dataScope?.type === 'ALL' && <Button look="small" onClick={() => setOpen({ kind: 'rules' })}>활동자 제외·이름 통합</Button>}<ExportButton look="small" url={base + '/export' + exportQuery} filename="지역활동기록.xlsx" disabled={!data || query.fetching || query.stale} /></div></div>
    {view.mode === 'range' ? <form className="regional-filter-row" onSubmit={submit}><Field label="시작일"><DateInput label="시작일" value={range.from} max={range.to} required onChange={from => setRange({ ...range, from })} /></Field><Field label="종료일"><DateInput label="종료일" value={range.to} min={range.from} required onChange={to => setRange({ ...range, to })} /></Field>{scope}
      <Field label="활동 상태"><Select value={view.status} options={[['', '전체 상태'], ...codes.map(code => [code, labelOf(data ?? {}, code)] as const)]} onValue={status => change({ status })} /></Field><Button look="primary" type="submit" disabled={!range.from || !range.to || range.from > range.to}>조회</Button><PeriodPresets from={range.from} to={range.to} options={{ ...calendar, today }} onPick={pickRange} /></form>
      : <><div className="regional-filter-row"><div className="regional-picker-field"><span className="field-label">조회월</span><div className="regional-picker-controls"><Button look="regional-month-step" icon="back" aria-label="이전 달" onClick={() => change({ date: '', month: shiftMonth(view.month + '-01', -1).slice(0, 7) })} /><DateInput type="month" label="조회월" value={view.month} onChange={month => month && change({ month, date: '' })} /><Button look="regional-month-step" icon="chevron" aria-label="다음 달" data-regional-control="next-month" onClick={() => change({ date: '', month: shiftMonth(view.month + '-01', 1).slice(0, 7) })} /></div></div>
        {view.mode === 'day' && <Field label="조회일" className="regional-day-field"><DateInput label="조회일" value={view.date} onChange={selectDay} /></Field>}{scope}{canWrite && <div className="regional-import-control"><input ref={uploader} type="file" hidden accept=".xlsx,.xls" onChange={event => { const file = event.target.files?.[0]; if (file) setOpen({ kind: 'import', file }); event.target.value = ''; }} /><Button look="primary" icon="upload" disabled={!data || query.stale} onClick={() => uploader.current!.click()}>엑셀 불러오기</Button></div>}</div>
        {canWrite && <p className="regional-note">엑셀의 날짜·이름·활동종류(활동여부) 열을 읽습니다. 활동종류는 1~4를 입력하고, 구역은 구성원 명부를 따릅니다. 이전 양식의 종료시간 열도 사용할 수 있습니다. 날짜 열이 없으면 조회월을 적용합니다.</p>}</>}</section>
    <div className="regional-query-message" aria-live="polite">{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!data} /> : query.fetching && <Notice>활동기록을 불러오는 중입니다.</Notice>}</div>
    {data && <div className="regional-result" aria-busy={query.fetching} inert={query.fetching || query.stale}>{shown.mode === 'range' ? <Period data={data} onReport={(label, report) => setOpen({ kind: 'report', label, report })} /> : shown.mode === 'day' ? shown.date ? <DayRoster {...{ data, canWrite, edit, remove }} date={shown.date} onBack={() => selectDay('')} /> : <DailyHistory data={data} month={shown.month} onDay={selectDay} />
      : <><MonthlySummary data={data} month={shown.month} scope={shownDistrict ? scopeLabel(shownDistrict) : '전체 지역'} />{!shown.scope && <DistrictSummary data={data} onPick={row => change({ scope: districtKey(row) })} />}<Transitions data={data} /><MonthlyRoster {...{ data, canWrite, edit }} month={shown.month} onPickDay={() => { openDayPicker.current = true; setView({ ...shown, mode: 'day', date: '' }); }} /></>}</div>}
    {open?.kind === 'rules' && <RuleEditor onClose={close} onSaved={query.reload} />}{open?.kind === 'edit' && data && <RecordEditor data={data} row={open.row} month={shown.month} day={shown.date} onClose={close} onSaved={query.reload} />}
    {open?.kind === 'report' && <ReportText label={open.label} report={open.report} onClose={close} />}{open?.kind === 'import' && <ImportPreview data={data ?? {}} file={open.file} month={view.month} scope={view.scope} onClose={close} onSaved={query.reload} />}</Page>;
}

type Edit = (row: Row, label?: string) => React.ReactNode;
const place = column<Row>('districtName', '구역', row => row.districtName || '구역 미입력');
function MonthlyRoster({ data, month, canWrite, edit, onPickDay }: { data: Row; month: string; canWrite: boolean; edit: Edit; onPickDay: () => void }) {
  const title = '구성원별 월별 기록', rows: Row[] = data.monthlyMembers ?? [], undated: Row[] = data.undatedRecords ?? [];
  return <><Panel title={title} text="각 월의 가장 최근 날짜 기록을 표시합니다. 날짜 기록이 없으면 기존 월별 기록을 사용합니다." aside={<Pill>{people(rows.length)}</Pill>}><Grid title={title} long flavor="roster" rows={rows} columns={[column('name', '이름'), place, column('previous', monthName(data.previousMonth || shiftMonth(month + '-01', -1).slice(0, 7)), row => <RecordCell data={data} row={row.previousRecord} />), column('current', monthName(month), row => <RecordCell data={data} row={row.currentRecord} />),
    ...(canWrite ? [column<Row>('actions', '편집', row => !row.editable ? '—' : row.currentRecord?.id ? edit(row.currentRecord) : <Button look="small" onClick={onPickDay}>조회일 선택</Button>, { sort: false })] : [])]} /></Panel>
    {undated.length > 0 && <details className="panel regional-panel regional-fold"><summary>날짜 없는 월별 기록<Pill>{people(undated.length)}</Pill></summary><Grid title="날짜 없는 월별 기록" long flavor="roster" rows={undated} columns={[column('memberName', '이름'), place, column('status', '활동 상태', row => <StatusTag data={data} code={row.status} />), ...(canWrite ? [column<Row>('action', '편집', row => row.editable ? edit(row) : '—', { sort: false })] : [])]} /></details>}</>;
}
function DayRoster({ data, date, canWrite, edit, remove, onBack }: { data: Row; date: string; canWrite: boolean; edit: Edit; remove: (row: Row) => React.ReactNode; onBack: () => void }) {
  const rows: Row[] = data.items ?? [], recorded = rows.filter(row => row.id && row.date === date), available = canWrite ? rows.filter(row => !row.id && row.editable && row.memberId) : [], total = data.day || tally(data), title = date + ' 구성원별 일자 기록';
  return <><Panel title={title} text={`기록 ${people(recorded.length)} · 활동자 ${people(total.active)} · 비활동자 ${people(total.inactive)}`} aside={<Button look="small" onClick={onBack}>‹ 일자 목록으로</Button>}><Grid title={title} long flavor="roster" rows={recorded} empty="이 날짜에 기록된 구성원이 없습니다." columns={[column('memberName', '이름', row => row.memberName || '명부 미연결'), place, column('status', '활동 상태', row => <StatusTag data={data} code={row.status} />),
    ...(canWrite ? [column<Row>('action', '편집', row => row.editable ? <div className="regional-row-actions">{edit(row)}{remove(row)}</div> : '—', { sort: false })] : [])]} /></Panel>
    {available.length > 0 && <details className="panel regional-panel regional-fold"><summary>기록 추가<Pill>{people(available.length)}</Pill></summary><Grid title="기록 추가" long flavor="roster" rows={available} columns={[column('memberName', '이름'), column('districtName', '구역'), column('action', '추가', row => edit({ ...row, date }, '기록 추가'), { sort: false })]} /></details>}</>;
}
function Period({ data, onReport }: { data: Row; onReport: (label: string, report: Row) => void }) {
  const reports = ([['전주 대비', data.weekly], ['전월 대비', data.monthly]] as [string, Row | undefined][]).filter((entry): entry is [string, Row] => !!entry[1]), summary = data.period || tally(data), rows = ((data.items ?? []) as Row[]).filter(row => row.id && codes.includes(Number(row.status))), title = '구성원별 기간 활동기록';
  return <>{reports.length > 0 && <Panel title="활동 집계 텍스트" text="조회 종료일이 속하는 주와 월을 기준으로 비교합니다."><div className="regional-report-options">{reports.map(([label, report]) => <div key={label}><Button onClick={() => onReport(label, report)}>{label}</Button><small>{report.from} ~ {report.to}</small></div>)}</div></Panel>}
    <Panel title={title} text="기간 중 가장 낮은 활동 상태 번호를 구성원마다 한 번 집계합니다." aside={<Pill>{people(rows.length)} 표시</Pill>}><div className="regional-note regional-rates">{codes.map(code => <span key={code}>{labelOf(data, code)} <strong>{people(summary.counts?.[code])}</strong></span>)}<span>미기록 <strong>{people(summary.unrecorded)}</strong></span></div>
      <Grid title={title} long flavor="roster" rows={rows} columns={[column('memberName', '이름', row => row.memberName || '명부 미연결'), place, column('status', '기간 활동 상태', row => <StatusTag data={data} code={row.status} />), column('date', '해당 기록일')]} /></Panel></>;
}
