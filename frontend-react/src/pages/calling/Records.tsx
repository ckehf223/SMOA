import '@legacy-css/calling.css';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../api/client';
import { ActionButton } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { column, ExportButton, PeriodPresets, type Column } from '../../components/report/Report';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DataTable } from '../../components/ui/DataTable';
import { DateInput } from '../../components/ui/DateInput';
import { Icon } from '../../components/ui/Icon';
import { PageSize, TablePagination, useClientPages } from '../../components/ui/Pagination';
import { useBoot, useCalendar, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useServerList, type ServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { calendarPeriod } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { RecordEditor, ReportDialog, TargetDetail } from './RecordDialogs';
import { CallingStats } from './Stats';

export const manage = '/api/programs/callingManage', number = (value: unknown) => Number(value ?? 0).toLocaleString('ko-KR'), rate = (value: unknown, digits = 1) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) + '%' : '—';
const blank = { search: '', from: '', to: '', caller: '', district: '', round: '', result: '', results: '[]', ageFrom: '', ageTo: '', ageUnknown: '' };

export const numeric = <R,>(key: string, label: string, render: (row: R) => ReactNode): Column<R> => column(key, label, render, { className: 'calling-numeric', headClass: 'calling-numeric', value: row => (row as Row)[key] });
export const countColumns = (digits: number, word = '연결'): Column<Row>[] => [numeric('count', '콜링 건수', row => number(row.count)), numeric('successes', word + ' 건수', row => number(row.successes)), numeric('rate', word + '률', row => <span className="calling-rate">{rate(row.rate, digits)}</span>)];
export function CallingTable({ id, label, columns, rows, empty = '조회 조건에 맞는 콜링 기록이 없습니다.', ...rest }: { id: string; label: string; columns: Column<Row>[]; rows: Row[]; empty?: string } & Partial<Parameters<typeof DataTable<Row>>[0]>) {
  return rows.length ? <DataTable<Row> id={'calling.' + id} label={label} columns={columns} rows={rows} rowKey={(row, index) => row.id ?? index} {...rest} /> : <div className="calling-empty" role="status" aria-label={label}><Icon name="file" /><p>{empty}</p></div>;
}
type Open = { kind: 'edit'; row?: Row } | { kind: 'report'; summary: Row } | { kind: 'target'; row: Row };

export default function CallingRecords() {
  const { programId, permission } = useProgram(), stats = programId === 'callingStats', base = '/api/programs/' + programId, options = useBoot<Row>(base + '/options'), shared = useCalendar(), calendar = { weekStart: options.weekStart ?? shared.weekStart, today: options.today ?? shared.today }, week = calendarPeriod('week', calendar.weekStart, calendar.today), defaults = { ...blank, from: week[0], to: week[1] };
  const filters = useFilters(programId, 'query-filters', defaults), { draft, applied } = filters, [invalid, setInvalid] = useState(''), chosen = JSON.parse(draft.results) as string[], [open, setOpen] = useState<Open | null>(null);
  const params = queryString({ search: applied.search.trim(), from: applied.from, to: applied.to, caller: applied.caller, ...splitDistrict(applied.district), ...(stats ? { round: applied.round, ageFrom: applied.ageFrom, ageTo: applied.ageTo, ageUnknown: applied.ageUnknown, results: applied.results === '[]' ? '' : applied.results } : { result: applied.result }) });
  const list = useServerList<Row>('callingManage.records', `${base}/page${params}${params ? '&' : '?'}includeSummary=true`, { offset: true, enabled: !stats }), summary = useReport<Row>(stats ? base + '/summary' + params : null), query = stats ? summary : list.query;
  // 이전 표가 보이는 동안 그 표의 기간을 유지하고 새 조건으로 보고를 만들지 않는다.
  const shown = useRef(applied);
  if (query.data && !query.stale) shown.current = applied;
  const unavailable = !query.data || query.fetching || query.stale;
  const download = <ExportButton url={base + '/export/xlsx' + params} filename="SMOA-콜링-현황.xlsx" label="집계 엑셀" disabled={unavailable} look="calling-icon-button" />;
  function submit(patch: Partial<typeof draft> = {}) {
    const next = { ...draft, ...patch }, problem = next.from && next.to && next.from > next.to ? '종료일은 시작일과 같거나 이후여야 합니다.' : next.ageFrom && next.ageTo && Number(next.ageFrom) > Number(next.ageTo) ? '최대 나이는 최소 나이와 같거나 커야 합니다.' : '';
    setInvalid(problem);
    if (!problem && !filters.submit(patch)) query.reload();
  }
  const results: string[] = options.recordedResults ?? options.results, age = (key: 'ageFrom' | 'ageTo', label: string) => <input type="number" min={0} max={120} step={1} placeholder="제한 없음" aria-label={label} disabled={!!draft.ageUnknown} value={draft[key]} onChange={event => filters.set({ [key]: event.target.value })} />, close = () => setOpen(null);
  return <Page bodyClass="calling-module" actions={stats ? download : <>{permission.write && <Button look="calling-icon-button primary" icon="plus" onClick={() => setOpen({ kind: 'edit' })}>콜링 기록 추가</Button>}</>}>
    <form className="panel calling-filters" aria-label="콜링 조회 조건" onSubmit={(event: FormEvent) => { event.preventDefault(); submit(); }}><div className="calling-filter-fields"><Field label="검색" className="calling-filter-search"><input type="search" maxLength={200} placeholder="대상자명, 인도자, 특이사항 등 검색" value={draft.search} onChange={event => filters.set({ search: event.target.value })} /></Field>
      <fieldset className="calling-filter-dates"><legend className="field-label">조회 기간</legend><div className="calling-date-range"><DateInput label="시작일" value={draft.from} onChange={from => filters.set({ from })} /><span aria-hidden="true">—</span><DateInput label="종료일" value={draft.to} onChange={to => filters.set({ to })} /></div></fieldset>
      <Field label="콜링자"><Select value={draft.caller} options={[['', '전체 콜링자'], ...new Set<string>([...options.callers, ...(draft.caller ? [draft.caller] : [])])]} onValue={caller => filters.set({ caller })} /></Field><Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...(options.districts as Row[]).map(row => [districtKey(row), row.name] as const)]} onValue={district => filters.set({ district })} /></Field>
      {stats && <Field label="차수"><Select value={draft.round} options={[['', '전체 차수'], ...(options.rounds as Row[]).map(row => [row.value, row.label] as const)]} onValue={round => filters.set({ round })} /></Field>}
      <div className="field calling-filter-result"><span className="field-label">{stats ? '콜링 결과 · 여러 개 선택' : '콜링 결과'}</span>{stats ? <ResultPicker values={results} chosen={chosen} onChange={values => filters.set({ results: JSON.stringify(values) })} /> : <Select aria-label="콜링 결과" value={draft.result} options={[['', '전체 결과'], ...new Set([...results, ...(draft.result ? [draft.result] : [])])]} onValue={result => filters.set({ result })} />}</div>
      {stats && <fieldset className="calling-filter-ages"><legend className="field-label">나이 선택</legend><div className="calling-age-range">{age('ageFrom', '최소 나이')}<span aria-hidden="true">~</span>{age('ageTo', '최대 나이')}</div><label className="calling-age-unknown"><input type="checkbox" checked={!!draft.ageUnknown} onChange={event => filters.set(event.target.checked ? { ageUnknown: 'true', ageFrom: '', ageTo: '' } : { ageUnknown: '' })} /><span>나이 미상만</span></label></fieldset>}<Button look="primary" type="submit">조회</Button></div>
      <div className="calling-filter-foot"><PeriodPresets className="actions calling-periods" highlight daysFirst all from={draft.from} to={draft.to} options={calendar} onPick={(from, to) => submit({ from, to })} /><Button look="small ghost" onClick={() => submit(defaults)}>초기화</Button></div>{invalid && <Notice kind="error">{invalid}</Notice>}</form>
    <div className="calling-results" aria-live="polite" aria-busy={query.fetching}>{query.error && !query.fetching ? <LoadError error={query.error} retry={query.reload} previous={!!query.data} /> : query.fetching && <Notice>콜링 기록을 조회하고 있습니다.</Notice>}
      {stats ? summary.data && <CallingStats summary={summary.data} /> : list.query.data && <><ReportPanel summary={(list.query.data as unknown as Row).summary} range={shown.current} disabled={unavailable} exportUrl={manage + '/export/report.xlsx' + params} onCopy={value => setOpen({ kind: 'report', summary: value })} /><History list={list} onEdit={row => setOpen({ kind: 'edit', row })} onTarget={row => setOpen({ kind: 'target', row })} /></>}</div>
    {open?.kind === 'edit' && <RecordEditor record={open.row} options={options} today={calendar.today} onClose={close} onSaved={list.query.reload} />}
    {open?.kind === 'report' && <ReportDialog summary={open.summary} filters={applied} params={params} today={calendar.today!} onClose={close} />}{open?.kind === 'target' && <TargetDetail row={open.row} onClose={close} />}</Page>;
}

/** 저장된 결과를 검색해 최대 100개까지 고른다. 조회를 눌러야 적용된다. */
function ResultPicker({ values, chosen, onChange }: { values: string[]; chosen: string[]; onChange: (values: string[]) => void }) {
  const [text, setText] = useState(''), [limit, setLimit] = useState(false), key = text.trim().toLocaleLowerCase('ko-KR'), matches = [...new Set([...values, ...chosen])].filter(value => value.toLocaleLowerCase('ko-KR').includes(key));
  const toggle = (value: string, on: boolean) => { if (on && chosen.length >= 100) return setLimit(true); setLimit(false); onChange(on ? [...chosen, value] : chosen.filter(item => item !== value)); };
  return <details className="calling-result-picker" onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.preventDefault(); } }}><summary aria-label="콜링 결과 선택" title={chosen.join(' · ') || '전체 결과'}>{!chosen.length ? '전체 결과' : chosen.length === 1 ? chosen[0] : chosen.length + '개 결과 선택'}</summary><div className="calling-result-popup"><input type="search" placeholder="저장된 결과 검색" maxLength={100} aria-label="저장된 콜링 결과 검색" value={text} onChange={event => setText(event.target.value)} />
    <div className="calling-result-choices" role="group" aria-label="저장된 콜링 결과">{matches.map(value => <label key={value} className="calling-result-choice"><input type="checkbox" checked={chosen.includes(value)} onChange={event => toggle(value, event.target.checked)} /><span>{value}</span></label>)}{!matches.length && <p className="muted">{values.length ? '검색한 결과가 없습니다.' : '저장된 결과가 없습니다.'}</p>}</div>
    <small className="muted" role="status">{limit ? '결과는 최대 100개까지 선택할 수 있습니다.' : chosen.length ? chosen.length + '개 결과를 선택했습니다. 조회를 누르면 적용됩니다.' : '선택하지 않으면 전체 결과를 조회합니다.'}</small><Button look="small ghost" onClick={() => { setText(''); setLimit(false); onChange([]); }}>선택 해제 · 전체 결과</Button></div></details>;
}
function periodLabel(from: string, to: string) { return from && to ? from === to ? from : `${from} ~ ${to}` : from ? from + '부터' : to ? to + '까지' : '전체 기간'; }
function ReportPanel({ summary, range, disabled, exportUrl, onCopy }: { summary: Row; range: { from: string; to: string }; disabled: boolean; exportUrl: string; onCopy: (summary: Row) => void }) {
  const { totals, connected } = summary, pairs = useClientPages<Row>('callingManage.connectedPairs', connected, '만픽 정보 페이지', 10);
  return <section className="panel calling-panel" aria-labelledby="calling-report-title"><div className="calling-panel-head calling-report-head"><div><h2 id="calling-report-title">콜링 전체 결과 보고</h2><p className="muted">조회 기간 {periodLabel(range.from, range.to)}</p></div><div className="actions"><strong className="calling-report-total">총 {number(totals.count)}건 중 {number(totals.successes)}건 연결 ({rate(totals.rate ?? 0, 0)})</strong><Button look="small" disabled={disabled} aria-haspopup="dialog" onClick={() => onCopy(summary)}>결과 보고 복사</Button><ExportButton look="small" plain disabled={disabled} url={exportUrl} filename="SMOA-콜링-결과보고.xlsx" label="결과 보고 엑셀" /></div></div>
    <div className="calling-report-grid"><section className="calling-report-rounds"><div className="table-view-heading-row" data-table-controls-host=""><h3>차수별 연결 결과</h3></div><CallingTable id="rounds" label="차수별 연결 결과" rows={summary.byRound} columns={[column('roundLabel', '차수', undefined, { rowHeader: true }), ...countColumns(0)]} /></section>
      <section><div className="calling-report-head table-view-heading-row"><div className="table-section-title"><h3>만픽 정보</h3><span className="muted" role="status">{number(connected.length)}건</span></div>{!!connected.length && <div className="actions">{pairs.sizer}</div>}</div><CallingTable id="connectedPairs" label="만픽 정보" paging={false} rows={pairs.visible} empty="조회 조건에 맞는 만픽 기록이 없습니다." columns={[column('caller', '콜링자', undefined, { rowHeader: true }), column('introducer', '인도자', row => row.introducer || '미입력'), column('personName', '대상자')]} />{pairs.pager}</section></div></section>;
}
function History({ list, onEdit, onTarget }: { list: ServerList<Row>; onEdit: (row: Row) => void; onTarget: (row: Row) => void }) {
  const { me, permission } = useProgram(), sub = (text: string) => <small className="muted calling-record-subline">{text}</small>;
  const columns: Column<Row>[] = [column('introducer', '인도자'), column('districtName', '인도자구역', row => { const label = row.districtName || row.area; return row.districtCode ? label || row.districtCode : label ? <div>{label}{sub('구역 미확인')}</div> : <span className="muted">미확인</span>; }), column('personName', '대상자명', row => <div>{me.permissions.people?.read && row.personId && !row.personDeleted ? <Button look="small ghost calling-target-link" onClick={() => onTarget(row)}>{row.personName || '—'}</Button> : <strong>{row.personName || '—'}</strong>}{row.personCode && sub(row.personCode)}{row.personUnlinked && sub('대상자 미연결')}{row.personDeleted && sub('기록 당시 정보')}</div>, { className: 'mobile-record-primary', rowHeader: true, value: row => row.personName }), column('caller', '콜링자'), column('date', '콜링날짜'), column('time', '콜링시간', row => row.time || <span className="muted">미입력</span>, { value: row => row.time }), column('roundLabel', '차수'),
    column('resultText', '콜링결과', row => <div className={`calling-result-text${row.result === '만픽' ? ' calling-rate' : ''}`}>{row.resultText || row.result || '—'}</div>, { value: row => row.resultText || row.result }), column('notes', '특이사항', row => <div className="calling-record-notes" {...(row.notes ? { tabIndex: 0, role: 'region', 'aria-label': '특이사항' } : {})}>{row.notes || '—'}</div>, { value: row => row.notes }),
    ...(permission.write ? [column<Row>('actions', '관리', row => <div className="actions calling-row-actions"><Button look="small ghost" onClick={() => onEdit(row)}>수정</Button><ActionButton look="small danger" confirm="이 콜링 기록을 삭제할까요?" success="콜링 기록을 삭제했습니다." onDone={list.query.reload} run={() => api.write('DELETE', `${manage}/items/${encodeURIComponent(row.id)}${queryString({ rowVersion: row.rowVersion })}`)}>삭제</ActionButton></div>, { sort: false })] : [])];
  return <section className="panel calling-panel calling-history" inert={list.query.fetching || list.query.stale}><div className="calling-panel-head calling-report-head table-view-heading-row"><div className="table-section-title"><h2>콜링 기록</h2><span className="table-title-count" role="status">{number(list.total)}건</span></div><div className="actions"><PageSize value={list.size} onChange={list.setSize} /></div></div><CallingTable id="records" label="콜링 기록" columns={columns} rows={list.items} paging={false} mobileCards /><TablePagination page={list.page} pages={list.pages} label="콜링 기록 페이지" busy={list.query.fetching} onPage={list.setPage} /></section>;
}
