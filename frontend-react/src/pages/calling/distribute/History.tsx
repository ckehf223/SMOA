import { assignmentBatches, assignmentChange, isManpikResult, koreaDay } from '@legacy/calling-distribute-model.js';
import { sexLabel } from '@legacy/calling-manpik.js';
import { useQuery } from '@tanstack/react-query';
import { useViewState } from '../../../lib/viewState';
import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { api, ApiError, errorMessage } from '../../../api/client';
import { Button, Field, Notice, Select } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog } from '../../../components/ui/Dialog';
import { MemberPicker } from '../../../components/ui/MemberPicker';
import type { Row } from '../../../types/common';
import { BASE, entriesKey, isConflict, loadEntries, PartialSaveError, type AssignContext } from './Assign';
import { AssignmentTextDialog, canExtract, ManpikDialog, type ManpikTarget } from './Manpik';
import { DialogHead } from './Messages';
import type { SheetHandle } from '../sheet/Sheet';
import { useAssignmentResult } from './useAssignmentResult';

const labels: Record<string, string> = { pending: '미완료', done: '완료' };
const dateTime = (time?: string) => { const at = Date.parse(time || ''); return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ') : ''; }, dayOf = ({ round }: Row): string => koreaDay(new Date(round.assignedAt));
const keyOf = ({ row, round }: Row) => row.id + '/' + round.code, personKey = (round: Row): string => round.callerEmployeeId || 'name:' + round.callerName, exportable = ({ row, round, state }: Row) => state === 'done' && row.manpikRound === round.code, changeable = ({ state }: Row) => state === 'pending';
interface Feedback { kind: 'info' | 'warn' | 'error'; text: string }
interface Props extends AssignContext { active: boolean; busy: RefObject<boolean>; openResult: SheetHandle['openResult']; onChanged: () => void }

/** 배분 내역. 배분일은 모든 건에서, 콜링자 변경과 배분 취소는 미완료 건에서만 고친다. */
export function AssignmentHistory({ opts, today, canAssign, districtName, members, saveRounds, active, busy, openResult, onChanged }: Props) {
  const day = (offset: number) => koreaDay(new Date(today), offset), [range, setRange] = useViewState('callingAssign', 'history.range', { from: day(-6), to: today }), [applied, setApplied] = useViewState('callingAssign', 'history.applied', range);
  const [state, setState] = useViewState('callingAssign','history.state',''), [person, setPerson] = useViewState('callingAssign','history.person',''), [search, setSearch] = useViewState('callingAssign','history.search',''), [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [feedback, setFeedback] = useState<Feedback | null>(null), [saving, setSaving] = useState(false);
  const [caller, setCaller] = useState<{ one?: Row } | null>(null), [target, setTarget] = useState<Row | null>(null), [text, setText] = useState<ManpikTarget | null>(null), [bulk, setBulk] = useState<Row[] | null>(null), [dating, setDating] = useState<Row[] | null>(null), [log, setLog] = useState<Row | null>(null), all = useRef<HTMLInputElement>(null), wasActive = useRef(active), { canRecordAttempts: canRecord, canExport } = opts;
  const invalid = !range.from || !range.to || range.from > range.to, waiting = range.from !== applied.from || range.to !== applied.to, query = useQuery({ queryKey: entriesKey(applied.from, applied.to), queryFn: () => loadEntries(applied.from, applied.to) }), { refetch } = query;
  busy.current = saving;
  useEffect(() => {
    // 배분하기에서 내역을 직접 선택한 경우만 갱신한다. 업무 탭 복귀 시에도 effect가 다시 실행된다.
    if (active && !wasActive.current) void refetch();
    wasActive.current = active;
  }, [active, refetch]);
  function load(next = range, message: Feedback | null = null) { setRange(next); setFeedback(message); setPicked(new Set()); if (!next.from || !next.to || next.from > next.to) return; if (next.from === applied.from && next.to === applied.to) void refetch(); else setApplied(next); }
  const edit = (patch: Partial<typeof range>) => { setRange({ ...range, ...patch }); setPicked(new Set()); setFeedback(null); }, filter = (run: () => void) => { run(); setPicked(new Set()); };
  const items = query.data ?? [], callers = useMemo(() => [...new Map((query.data ?? []).map(({ round }) => [personKey(round), String(round.callerName)]))].sort((a, b) => a[1].localeCompare(b[1], 'ko')), [query.data]), chosenPerson = callers.some(([key]) => key === person) ? person : '', term = search.trim().toLowerCase();
  const visible = items.filter(({ row, round, state: now, hasChanges: changed }) => (state === 'changed' ? changed : !state || state === now) && (!chosenPerson || chosenPerson === personKey(round)) && (!term || [row.targetName, row.introducerName].some(name => name?.toLowerCase().includes(term)))), open = visible.filter(({ state: now }) => now === 'pending'), chosen = visible.filter(item => picked.has(keyOf(item))), selected = chosen.length, completed = chosen.filter(item => !changeable(item)).length, ready = !waiting && !invalid && !!query.data, exports = ready ? visible.filter(exportable) : [];
  const { root, open: editResult } = useAssignmentResult({
    openResult, refresh: () => { onChanged(); load(applied); }, pending: open, total: open.length,
    version: query.data, busy: query.isFetching, disabled: !active || !ready || !!query.error || !canRecord,
  });
  useEffect(() => { if (all.current) all.current.indeterminate = selected > 0 && selected < visible.length; });
  const toggle = (rows: Row[], on: boolean) => { const next = new Set(picked); for (const item of rows) if (on) next.add(keyOf(item)); else next.delete(keyOf(item)); setPicked(next); }, fail = (error: unknown) => setFeedback({ kind: 'error', text: errorMessage(error) });

  async function preview({ row, round, result }: Row) {
    if (saving || !isManpikResult(result)) return;
    try {
      const { item } = await api.get<Row>(`${BASE}/items/${row.id}/worksheet`);
      if (item.rowVersion !== row.rowVersion || item.roundRevisions?.[round.code] !== row.roundRevisions?.[round.code]) return load(applied, { kind: 'warn', text: '배분이나 결과가 바뀌었습니다. 새 내역에서 다시 추출하세요.' });
      const target = { row: item, round };
      if (canExtract(target)) setText(target);
    } catch (error) { fail(error); }
  }
  async function exportVisible() {
    const selection = Object.fromEntries(exports.map(({ row, round }) => [row.id, round.code])), size = Object.keys(selection).length;
    try {
      const rows = await api.post<Row[]>(`${BASE}/export/manpik?${new URLSearchParams({ assignedFrom: applied.from, assignedTo: applied.to })}`, selection);
      if (rows.length !== size) setFeedback({ kind: 'warn', text: '만픽 결과 또는 조회 범위가 바뀌었습니다. 배분 내역을 다시 조회하세요.' }); else setBulk(rows);
    } catch (error) { fail(error); }
  }
  async function apply(member: { id: string; name: string } | null, one?: Row) {
    if (saving || !canAssign || !one && completed) return;
    const chosen = visible.filter(item => changeable(item) && (one ? item === one : picked.has(keyOf(item))) && (!member || item.round.callerEmployeeId !== member.id));
    if (!chosen.length) { setFeedback({ kind: 'info', text: '이미 같은 콜링자에게 배분되어 있습니다.' }); root.current?.scrollIntoView({ block: 'start' }); return; }
    const what = one ? `${one.row.targetName} · ${one.round.code}차 · ${one.round.callerName}` : `선택한 ${chosen.length}건`;
    if (!window.confirm(member ? `${what}의 콜링자를 ${member.name}(으)로 변경할까요?` : what + ' 배분을 취소할까요? 취소 이력은 남지 않으며 다른 차수와 시트 메모는 유지됩니다.')) return;
    setSaving(true); setFeedback({ kind: 'info', text: '변경 사항을 저장하고 있습니다.' }); root.current?.scrollIntoView({ block: 'start' });
    let result: Feedback;
    try { const count = await saveRounds(chosen.map(({ row, round }) => assignmentChange(row, round.code, member?.id as never, !!member))); result = { kind: 'info', text: `${count}건의 ${member ? '콜링자를 변경' : '배분을 취소'}했습니다.${member ? ' 새 콜링자 · ' + member.name : ''}` }; }
    catch (error) { const saved = error instanceof PartialSaveError ? error.saved : 0; result = { kind: 'error', text: (saved ? saved + '건 저장 후 중단했습니다. ' : '') + (isConflict(error) ? '그 사이 결과나 배분이 바뀌었습니다. 새 내역을 확인하세요.' : errorMessage(error)) }; }
    setSaving(false); onChanged(); load(applied, result);
  }
  return <div ref={root}><header className="ca-row"><span className="ca-title"><strong>배분 내역</strong><small>{canAssign ? '여러 건을 선택해 배분일을 한 번에 수정할 수 있습니다. 콜링자 변경과 배분 취소는 미완료 건만 가능합니다.' : '배분일 기준으로 표시합니다.'}</small></span>{canExport && exports.length > 0 && <Button look="small primary" onClick={() => void exportVisible()}>만픽 일괄 추출 {exports.length}건</Button>}</header><div aria-live="polite">{feedback && <Notice kind={feedback.kind}>{feedback.text}</Notice>}</div>
    <div inert={saving}><div className="ca-history-filters"><Field label="시작일"><DateInput required label="시작일" value={range.from} onChange={from => edit({ from })} /></Field><Field label="종료일"><DateInput required label="종료일" value={range.to} onChange={to => edit({ to })} /></Field>
      <div className="ca-period"><Button look="small" onClick={() => load({ from: day(0), to: day(0) })}>오늘</Button><Button look="small" onClick={() => load({ from: day(-1), to: day(-1) })}>어제</Button><Button look="small" onClick={() => load({ from: day(-6), to: day(0) })}>최근 7일</Button><Button look="small primary" onClick={() => load()}>조회</Button></div>
      <Select aria-label="배분 콜링자" disabled={!ready} value={chosenPerson} onValue={value => filter(() => setPerson(value))} options={[['', '전체 콜링자'], ...callers]} /><Select aria-label="배분 상태" disabled={!ready} value={state} onValue={value => filter(() => setState(value))} options={[['', '전체 상태'], ...Object.entries(labels), ['changed', '변경 이력 있음']]} /><input type="search" disabled={!ready} placeholder="대상자 또는 인도자" aria-label="배분 내역 검색" value={search} onChange={event => filter(() => setSearch(event.target.value))} /></div>
      <div aria-busy={query.isFetching}>{invalid ? <Notice kind="warn">시작일과 종료일을 확인하세요.</Notice> : waiting ? <Notice>조회 버튼을 눌러 선택한 기간의 내역을 확인하세요.</Notice> : query.error ? <Notice kind="error">{errorMessage(query.error)}</Notice> : !query.data ? <Notice>배분 내역을 불러오는 중입니다.</Notice> : !visible.length ? <Notice>조건에 맞는 배분 내역이 없습니다.</Notice> : <>
        <div className="ca-history-summary">{canAssign && <label className="cd-check"><input ref={all} type="checkbox" checked={selected === visible.length} onChange={event => setPicked(new Set(event.target.checked ? visible.map(keyOf) : []))} />전체 선택</label>}{canAssign && open.length > 0 && open.length < visible.length && <Button look="small" onClick={() => setPicked(new Set(open.map(keyOf)))}>미완료 {open.length}건만 선택</Button>}<small>전체 {visible.length}건 · 완료 {visible.filter(({ state: now }) => now === 'done').length}건</small></div>
        <ul className="cd-rows">{visible.map(item => { const { row, round, state: now, result } = item, pending = now === 'pending', reassign = canAssign && pending, editable = canRecord && (pending || row.roundResults?.[round.code]), when = dateTime(round.assignedAt).slice(5, 16);
          return <li key={keyOf(item)} className="ca-record"><div className="cd-row-main">{canAssign && <input type="checkbox" aria-label={`${row.targetName} ${round.code}차 선택`} checked={picked.has(keyOf(item))} onChange={event => toggle([item], event.target.checked)} />}<span className="cd-row-text"><Button look="ca-target-link" onClick={() => setTarget(item)}>{row.targetName} · {round.code}차</Button><small>{[districtName(row), row.introducerName && '인도 ' + row.introducerName, result].filter(Boolean).join(' · ')}</small></span></div>
            <span className="cd-row-text"><strong>{round.callerName}</strong>{!round.assignedAt ? null : canAssign ? <button type="button" className="ca-date-edit" aria-haspopup="dialog" aria-label={`${row.targetName} ${round.code}차 배분일 수정`} onClick={() => setDating([item])}>배분 {when}<span>수정</span></button> : <small>배분 {when}</small>}</span><span className={'cd-tag cd-tag-' + now}>{labels[now]}</span>
            <div className="ca-record-actions">{editable && <Button look="small primary" aria-haspopup="dialog" onClick={event => void editResult(row, round.code, event.currentTarget).catch(fail)}>{pending ? '결과 입력' : '결과 수정'}</Button>}{(canRecord || canExport) && <Button look="small" className="cd-manpik" disabled={!isManpikResult(result)} onClick={() => void preview(item)}>만픽 추출</Button>}{reassign && <Button look="small" onClick={() => setCaller({ one: item })}>콜링자 변경</Button>}{reassign && <Button look="small danger" onClick={() => void apply(null, item)}>배분 취소</Button>}</div>
            <Button look="small" className="ca-log-button" aria-haspopup="dialog" aria-label={`${row.targetName} ${round.code}차 배분 이력`} onClick={() => setLog(item)}>이력</Button></li>; })}</ul></>}</div>
      {canAssign && ready && selected > 0 && <div className="cd-sticky ca-history-actions"><strong>선택 {selected}건{completed > 0 && ` · 완료 ${completed}건 포함`}</strong><Button look="primary small" onClick={() => setDating(chosen)}>배분일 수정</Button>{!completed && <><Button look="small" onClick={() => setCaller({})}>콜링자 변경</Button><Button look="small danger" onClick={() => void apply(null)}>배분 취소</Button></>}</div>}</div>
    {dating && <DateDialog chosen={dating} period={applied} onClose={() => setDating(null)} onDone={message => { setDating(null); onChanged(); load(applied, message); }} />}{log && <LogDialog item={log} onClose={() => setLog(null)} />}
    {caller && <MemberPicker compact title="새 콜링자 선택" emptyLabel="" queryKey={['calling-members', BASE]} load={members} onClose={() => setCaller(null)} onSelect={({ id, name }) => { if (id) void apply({ id, name }, caller.one); }} />}
    {target && <TargetDialog item={target} districtName={districtName} onClose={() => setTarget(null)} />}{text && <AssignmentTextDialog programId="callingAssign" target={text} useExport={!canRecord && canExport} onClose={() => setText(null)} />}{bulk && <ManpikDialog programId="callingAssign" rows={bulk} onClose={() => setBulk(null)} />}</div>;
}
/** 배분일만 고친다. 배분 시각과 통화일은 서버가 그대로 둔다. */
function DateDialog({ chosen, period, onClose, onDone }: { chosen: Row[]; period: { from: string; to: string }; onClose: () => void; onDone: (message: Feedback) => void }) {
  const days = new Set(chosen.map(dayOf)), current = days.size === 1 ? dayOf(chosen[0]) : '', multiple = chosen.length > 1, describe = ({ row, round }: Row) => [row.targetName, round.code + '차', round.callerName].join(' · ');
  const [date, setDate] = useState(current), [busy, setBusy] = useState(false), [error, setError] = useState(''), form = useRef<HTMLFormElement>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); event.stopPropagation();
    if (busy || !form.current!.reportValidity()) return;
    const changes = chosen.filter(item => dayOf(item) !== date).map(({ row, round }) => ({ id: row.id, code: round.code, rowVersion: row.rowVersion }));
    if (!changes.length) return setError('현재 배분일과 같은 날짜입니다.');
    setBusy(true); setError('');
    let saved = 0;
    try {
      for (const items of assignmentBatches(changes as never) as unknown as typeof changes[]) { if (multiple) await api.write('PUT', BASE + '/assignments/date/batch', { items, assignedDate: date }); else await api.write('PUT', BASE + '/assignments/date', { ...items[0], assignedDate: date }); saved += items.length; }
      const same = chosen.length - saved;
      onDone({ kind: 'info', text: `${multiple ? saved + '건의 ' : ''}배분일을 ${date}로 변경했습니다.${same ? ` 이미 같은 날짜인 ${same}건은 유지했습니다.` : ''}${date < period.from || date > period.to ? ' 현재 조회 기간 밖이라 목록에서 제외됩니다.' : ''}` });
    } catch (failure) {
      const conflict = failure instanceof ApiError && (failure.status === 409 || failure.status === 404);
      if (!saved && !conflict) { setBusy(false); return setError(errorMessage(failure)); }
      onDone({ kind: 'warn', text: (saved ? saved + '건 저장 후 중단했습니다. ' : '') + (conflict ? '배분이 변경되어 저장하지 못했습니다. 최신 내역을 확인하세요.' : errorMessage(failure)) });
    }
  }
  return <Dialog className="panel cd-dialog ca-date-dialog" label="배분일 수정" locked={busy} onClose={onClose}><form ref={form} onSubmit={event => void submit(event)}><h3>배분일 수정</h3><strong>{multiple ? `선택한 ${chosen.length}건` : describe(chosen[0])}</strong>
    {multiple && <ul className="ca-date-selection" aria-label="배분일 수정 대상">{chosen.map(item => <li key={keyOf(item)}><span>{describe(item)}</span><time>{dayOf(item)}</time></li>)}</ul>}<p className="muted">{multiple ? '' : `현재 배분일 ${current} · `}배분 시각과 실제 통화일은 유지됩니다.</p>{chosen.length > 100 && <small>최대 100건씩 나누어 저장합니다.</small>}
    <Field label="새 배분일"><DateInput required label="새 배분일" min="1900-01-01" max="2100-12-31" disabled={busy} value={date} onChange={setDate} /></Field><p role="alert">{error}</p><div className="row"><Button disabled={busy} onClick={onClose}>취소</Button><button type="submit" className="btn primary" disabled={busy}>{busy ? '저장 중…' : '배분일 저장'}</button></div></form></Dialog>;
}
/** 고른 차수의 현재 배분과 지난 변경·취소를 새것부터 보여준다. */
function LogDialog({ item: { row, round }, onClose }: { item: Row; onClose: () => void }) {
  const title = `${row.targetName} · ${round.code}차 배분 이력`, query = useQuery({ queryKey: ['assign-history', row.id, round.code, row.rowVersion], gcTime: 0, queryFn: ({ signal }) => api.get<Row[]>(`${BASE}/assignments/history?${new URLSearchParams({ id: String(row.id), code: String(round.code), rowVersion: String(row.rowVersion) })}`, { signal }) });
  const entry = (event: Row, key: string | number, current = false) => { const action = event.nextCaller ? '변경' : '취소'; return <li key={key}><span className="cd-tag">{current ? '현재 배분' : action}</span><div className="cd-row-text"><strong>{!current && event.nextCaller ? `${event.callerName} → ${event.nextCaller}` : event.callerName}</strong><small>배분 {dateTime(event.assignedAt) || '일시 미기록'}</small>{!current && <small>{action} {dateTime(event.endedAt) || '일시 미기록'}</small>}</div></li>; };
  return <Dialog className="panel cd-dialog ca-log-dialog" label={title} onClose={onClose}><DialogHead title={title} onClose={onClose} /><div role="status">{query.error ? <Notice kind="error">{isConflict(query.error) ? '배분 정보가 바뀌었습니다. 창을 닫고 다시 조회하세요.' : errorMessage(query.error)}</Notice> : !query.data ? '배분 이력을 불러오는 중입니다.' : <ol className="ca-log-list">{entry(round, 'now', true)}{[...query.data].reverse().map((event, index) => entry(event, index))}</ol>}</div></Dialog>;
}
function TargetDialog({ item: { row, round }, districtName, onClose }: { item: Row; districtName: (row: Row) => string; onClose: () => void }) {
  const query = useQuery({ queryKey: ['assign-target', row.id], gcTime: 0, queryFn: async ({ signal }) => (await api.get<Row>(`${BASE}/items/${row.id}/worksheet`, { signal })).item as Row }), item = query.data, current: Row | undefined = item?.roundResults?.[round.code], details: Row = current?.details || {};
  const fields: [string, unknown][] = item ? [['구역', districtName(item)], ['인도자', item.introducerName], ['찾기일', item.foundDate], ['연락처', item.phone || (item.phoneLast4 ? '끝 ' + item.phoneLast4 : '')], ['성별', sexLabel(item.sexCode as never)], ['나이', item.ageText], ['거주지', item.residence], ['학교/직장정보', details.schoolWork], ['MBTI', details.mbti], ['컨설팅 주제', item.consultTopic], ['선호 장소', details.preferredPlace || item.preferredPlace], ['신청 비고', item.applicationRemarks], ['콜링 특이사항', item.notes], [round.code + '차 콜링자', round.callerName],
    ['결과', current?.result], ['만남 일시', [details.meetingDate, details.meetingTime].filter(Boolean).join(' ')], ['결과 특이사항', current?.notes]] : [];
  return <Dialog className="panel cd-dialog ca-target-dialog" label="대상자 정보" onClose={onClose}><DialogHead title={row.targetName + ' · 대상자 정보'} onClose={onClose} /><div role="status">{query.error ? <Notice kind="error">{errorMessage(query.error)}</Notice> : !item ? '대상자 정보를 불러오는 중입니다.' : <dl className="cd-info">{fields.map(([label, value]) => [<dt key={label}>{label}</dt>, <dd key={label + '-value'}>{String(value || '—')}</dd>])}</dl>}</div></Dialog>;
}
