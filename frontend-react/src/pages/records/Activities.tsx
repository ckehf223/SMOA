import { useState } from 'react';
import { api } from '../../api/client';
import { Editor, formValues } from '../../components/form/Editor';
import { Page } from '../../components/layout/Page';
import { column } from '../../components/report/Report';
import { Badge, Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { Icon } from '../../components/ui/Icon';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { useBoot, useCurrentItem, useReport } from '../../hooks/useData';
import { useFilters } from '../../hooks/useFilters';
import { useServerList } from '../../hooks/useServerList';
import { useProgram } from '../../hooks/useSession';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import { queryString } from '../../lib/query';
import type { Row } from '../../types/common';
import { DetailGrid, districtLabeler, districtOptions, RecordDialog, RecordList } from './shared';

const base = '/api/programs/activities', number = new Intl.NumberFormat('ko-KR');
const minutesText = (value: number | null | undefined) => value == null ? '미기록' : value < 60 ? number.format(value) + '분' : number.format(Math.floor(value / 60)) + '시간' + (value % 60 ? ` ${value % 60}분` : '');
const interval = (row: Row) => row.startTime && row.endTime ? `${row.startTime}–${row.endTime}${row.endTime < row.startTime ? ' (다음 날)' : ''}` : '미기록';

export default function Activities() {
  const { permission } = useProgram(), options = useBoot<Row>(base + '/options'), today = todayInSeoul(), weekAgo = shiftDay(today, -6), yesterday = shiftDay(today, -1), choices = districtOptions(options.districts), labelOf = districtLabeler(choices);
  const empty = { district: '', worker: '', place: '' }, filters = useFilters('activities', 'activity-time-query', { ...empty, from: today, to: today }, null, { ...empty, from: weekAgo, to: today }), { draft, applied } = filters, [problem, setProblem] = useState('');
  const params = queryString({ worker: applied.worker.trim(), place: applied.place.trim(), from: applied.from, to: applied.to, ...splitDistrict(applied.district) }), segments = options.timeSegmentsOnly === true, list = useServerList<Row>('activities:활동 시간 목록', base + '/page' + params, { offset: true, fallback: 50 }), summary = useReport<Row>(base + '/summary' + params), metric = summary.data?.timeSegments;
  const [detail, setDetail] = useState<Row | null>(null), [editing, setEditing] = useState<{ id?: string } | null>(null), reload = () => { list.query.reload(); summary.reload(); };
  function submit(patch: Partial<typeof draft> = {}) { const next = { ...draft, ...patch }; if (next.from && next.to && next.from > next.to) return setProblem('종료일은 시작일과 같거나 이후여야 합니다.'); setProblem(''); if (!filters.submit(patch)) reload(); }
  const link = <ProgramLink to="afterAll" className="btn small"><Icon name="file" />사후 분석 열기</ProgramLink>, card = (label: string, value: string, text: string, glyph: string) => <article className="panel record-metric-card"><h3>{label}<Icon name={glyph} /></h3><strong>{value}</strong><p className="muted">{text}</p></article>;
  return <Page bodyClass="records-surface" actions={<>{permission.write && segments && <Button look="primary" icon="plus" onClick={() => setEditing({})}>활동 등록</Button>}{link}</>}>
    {!segments && <Notice kind="warn">연결된 자료 형식에서는 활동 시간을 조회만 할 수 있습니다.</Notice>}
    <form className="panel record-filters" aria-label="활동 시간 조회 조건" onSubmit={event => { event.preventDefault(); submit(); }}><div className="record-filter-primary"><Field label="구역"><Select value={draft.district} options={[['', '전체 구역'], ...choices]} onValue={district => filters.set({ district })} /></Field><Field label="인도자명(활동자)"><input type="search" maxLength={100} placeholder="이름 일부" value={draft.worker} onChange={event => filters.set({ worker: event.target.value })} /></Field><Field label="활동 장소"><input type="search" maxLength={200} placeholder="장소명 일부" value={draft.place} onChange={event => filters.set({ place: event.target.value })} /></Field>
      <div className="record-date-range" role="group" aria-label="활동 날짜 범위"><Field label="시작일"><DateInput label="시작일" value={draft.from} onChange={from => filters.set({ from })} /></Field><span aria-hidden="true">—</span><Field label="종료일"><DateInput label="종료일" value={draft.to} onChange={to => filters.set({ to })} /></Field></div><div className="actions"><Button look="primary" type="submit" icon="search">조회</Button></div></div>
      <div className="actions record-time-presets">{([[yesterday, yesterday, '어제'], [today, today, '오늘'], [weekAgo, today, '최근 7일'], ['', '', '전체 기간']] as const).map(([from, to, label]) => <Button key={label} look="small" aria-pressed={applied.from === from && applied.to === to} onClick={() => submit({ from, to })}>{label}</Button>)}<Button look="small ghost" onClick={() => { setProblem(''); if (!filters.reset()) reload(); }}>조건 초기화</Button></div>{problem && <Notice kind="warn">{problem}</Notice>}</form>
    <RecordList list={list} title="활동 시간 목록" unit="건" empty="조건에 맞는 활동 시간 기록이 없습니다." help="활동자 이름을 누르거나 행을 더블클릭하면 기록한 시간과 장소를 볼 수 있습니다." onOpen={setDetail} columns={[column('date', '활동일'), column('worker', '활동자 · 조직', row => <div className="record-person"><Button look="record-person-link" onClick={() => setDetail(row)}>{row.worker || '활동자 미기록'}</Button><small className="muted">{labelOf(row)}</small></div>, { className: 'mobile-record-primary', value: row => row.worker }), column('place', '활동 장소'), column('interval', '활동 시각', interval),
      ...(permission.write && segments ? [column<Row>('actions', '관리', row => <Button look="small" onClick={() => setEditing({ id: row.id })}>수정</Button>, { sort: false })] : []), column('minutes', '기록 시간', row => minutesText(row.minutes), { value: row => row.minutes }), column('type', '활동 종류', row => row.type ? <Badge kind="record-stage">{row.type}</Badge> : '—')]} />
    <div className="record-list-status" aria-live="polite">{summary.error && !summary.fetching ? <LoadError error={summary.error} retry={summary.reload} previous={!!summary.data} /> : summary.fetching && <p className="muted">시간을 집계하는 중…</p>}</div>
    {metric && <div className="record-activity-metrics record-time-metrics">{card('기록 시간 합계', minutesText(metric.minutes), '입력된 시간 구간의 합계', 'clock')}{card('활동 시간 기록', number.format(metric.count) + '건', '시간 구간 수', 'activity')}{card('시각 확인 필요', number.format(metric.missingTimeCount) + '건', '시간을 계산할 수 없는 구간', 'search')}</div>}
    {detail && <RecordDialog title="활동 시간 상세" onClose={() => setDetail(null)} head={title => <header className="record-detail-head"><span className="record-detail-avatar" aria-hidden="true">활</span><div>{title}<p className="muted">{detail.worker || '활동자 미기록'}</p></div></header>}><DetailGrid entries={[['활동일', detail.date], ['구역', labelOf(detail)], ['장소', detail.place], ['활동 시각', interval(detail)], ['기록 시간', minutesText(detail.minutes)], ['활동 종류', detail.type]]} /><div className="record-dialog-actions actions">{link}<Button onClick={() => setDetail(null)}>닫기</Button></div></RecordDialog>}
    {editing && <TimeEditor id={editing.id} district={draft.district} choices={choices} onClose={() => setEditing(null)} onSaved={reload} />}</Page>;
}

interface EditorProps { id?: string; district: string; choices: (readonly [string, string])[]; onClose: () => void; onSaved: () => void }
const segmentUrl = base + '/time-segments';
function TimeEditor(props: EditorProps) {
  const query = useCurrentItem<Row>(props.id ? segmentUrl + '/' + encodeURIComponent(props.id) : null);
  if (!props.id || query.data) return <TimeForm {...props} row={query.data ?? {}} />;
  return <Dialog className="panel business-editor" label="활동 기록 수정" onClose={props.onClose}>{query.error ? <LoadError error={query.error} retry={query.reload} /> : <Notice>활동 기록을 불러오는 중입니다.</Notice>}<div className="actions"><Button onClick={props.onClose}>닫기</Button></div></Dialog>;
}
function TimeForm({ id, district: firstDistrict, choices, onClose, onSaved, row }: EditorProps & { row: Row }) {
  const linked = !!Number(row.linkedReport), [day, setDay] = useState<string>(row.date || todayInSeoul()), [district, setDistrict] = useState(id ? districtKey(row) : firstDistrict || choices[0]?.[0] || ''), [worker, setWorker] = useState<string>(row.workerId ? String(row.workerId) : '');
  const roster = useCurrentItem<Row[]>(!linked && district && day ? segmentUrl + '/members' + queryString({ ...splitDistrict(district), date: day }) : null), ready = linked || (!!roster.data && !roster.stale && !roster.fetching), members = roster.data ?? [];
  const text = (name: string, label: string, attributes: Record<string, unknown> = {}, fallback = '') => <Field label={label}><input name={name} defaultValue={row[name] || fallback} {...attributes} /></Field>;
  return <Editor title={id ? '활동 기록 수정' : '활동 기록 등록'} onClose={onClose} onSaved={onSaved} onSave={async form => { if (!ready) throw new Error('구역 명부를 불러온 뒤 저장해 주세요.'); const body = { ...formValues(form), ...(linked ? {} : { date: day, workerId: worker }), ...splitDistrict(district), revision: row.revision }; await (id ? api.write('PUT', segmentUrl + '/' + encodeURIComponent(id), body) : api.write('POST', segmentUrl, body)); }}>
    <Field label="활동일"><DateInput label="활동일" value={day} required disabled={linked} onChange={value => { setDay(value); setWorker(''); }} /></Field><Field label="구역"><Select value={district} required disabled={linked} options={choices} onValue={value => { setDistrict(value); setWorker(''); }} /></Field>
    {linked ? <p className="muted">사후 보고에 연결된 활동입니다. 장소·시각·메모를 수정할 수 있습니다.</p> : <><Field label="명부에서 활동자 선택"><Select value={worker} disabled={!ready} options={[['', '직접 입력'], ...members.map(member => [String(member.id), [member.name, member.className].filter(Boolean).join(' · ')] as const)]} onValue={setWorker} /></Field>{roster.error && <LoadError error={roster.error} retry={roster.reload} />}
      {text('worker', '직접 입력할 활동자명', { maxLength: 80 })}{text('className', '반', { maxLength: 60 })}{text('classification2', '활동 분류', { required: true, maxLength: 20 }, 'LB')}{text('type', '활동 종류', { maxLength: 60 })}{text('sessionKey', '세션', { maxLength: 100 })}</>}
    {text('place', '활동 장소', { required: true, maxLength: 80 })}{text('startTime', '시작 시각', { type: 'time' })}{text('endTime', '종료 시각', { type: 'time' })}<Field label="메모"><textarea name="memo" maxLength={1000} rows={3} defaultValue={row.memo || ''} /></Field></Editor>;
}
