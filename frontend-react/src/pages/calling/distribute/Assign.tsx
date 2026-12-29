import '@legacy-css/calling-distribute.css';
import { markAssignmentsChanged } from '../assignmentChanges';
import { assignmentBatches, assignmentChange, assignmentEntries, assignPreviewToCaller, assignmentProgress, callingMessage, candidatePriority, classifyCandidate, canPickForAssignment, DUPLICATE_ASSIGNMENT_MESSAGE, countByPerson, distribute, koreaDay, previousNotes, teamStatus } from '@legacy/calling-distribute-model.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useViewState } from '../../../lib/viewState';
import { api, ApiError, errorMessage } from '../../../api/client';
import { Page } from '../../../components/layout/Page';
import { Button, Field, Notice, Select } from '../../../components/ui/basic';
import { Dialog, DialogHost } from '../../../components/ui/Dialog';
import { MemberPicker, type MemberOption } from '../../../components/ui/MemberPicker';
import { toast } from '../../../components/ui/toast';
import { useBoot } from '../../../hooks/useData';
import type { Row } from '../../../types/common';
import { NotionSheet, type SheetHandle, type Worksheet } from '../sheet/Sheet';
import { AssignmentHistory } from './History';
import { DialogHead, MessageDialog, type Message } from './Messages';
import { ProgressBar, readStore, useCallers } from './shared';

export const BASE = '/api/programs/callingAssign';
const reasons: Record<string, string> = { new: '신규', next: '다음 회차', pending: '미진행', excluded: '제외' };
export interface Person { id: string; name: string }
interface Load { name: string; count: number; pending: Row[]; done: Row[]; employeeId?: string }
export interface AssignContext { opts: Row; today: string; canAssign: boolean; districtName: (row: Row) => string; members: (q: string) => Promise<MemberOption[]>; saveRounds: (changes: unknown[]) => Promise<number> }

/** 기간 안의 배분을 모두 읽는다. 페이지를 넘기는 동안 바뀌면 다시 조회하게 한다. */
type AssignmentEntry = Row & { row: Row; round: Row };
export async function loadEntries(from: string, to: string): Promise<AssignmentEntry[]> {
  const rows = new Map<string, Row>();
  for (let page = 1; ; page++) {
    const data = await api.get<Row>(`${BASE}/assignments?${new URLSearchParams({ assignedFrom: from, assignedTo: to, page: String(page) })}`), before = rows.size;
    for (const row of data.items) rows.set(row.id, row);
    if (rows.size >= data.total) return assignmentEntries([...rows.values()] as never, from as never, to as never) as AssignmentEntry[];
    if (before === rows.size) throw new Error('조회 중 배분 내역이 바뀌었습니다. 다시 조회하세요.');
  }
}
export class PartialSaveError extends Error { constructor(readonly cause: unknown, readonly saved: number) { super(errorMessage(cause)); } }
export const isConflict = (error: unknown) => { const cause = error instanceof PartialSaveError ? error.cause : error; return cause instanceof ApiError && cause.status === 409; };
export function assignmentError(error: unknown, conflict: string) {
  const cause = error instanceof PartialSaveError ? error.cause : error;
  if (cause instanceof ApiError && ['DUPLICATE_ASSIGNMENT', 'ASSIGNMENT_PENDING', 'ROUND_CLOSED'].includes(cause.code)) return errorMessage(cause);
  return isConflict(error) ? conflict : errorMessage(cause);
}
export const entriesKey = (from: string, to: string) => ['assign-entries', from, to] as const;
const messagesOf = (people: Iterable<Load>, districtName: (row: Row) => string): Message[] => [...people].filter(({ count }) => count).map(({ name, pending, done }) => ({ name, text: callingMessage({ callerName: name, entries: [...pending, ...done].sort((a, b) => String(a.row.foundDate || '').localeCompare(String(b.row.foundDate || ''))).map(({ row, task }) => ({ roundCode: task.roundCode, district: districtName(row), introducer: row.introducerName, target: row.targetName })) } as never) }));

/** 콜링 배분 관리. 콜링시트에서 고른 대상을 오늘 참여하는 콜링자에게 나누고, 배분 내역을 확인한다. */
export default function Assign() {
  const client = useQueryClient(), opts = useBoot<Row>(BASE + '/options'), { districtName, members } = useCallers(BASE, opts), today: string = opts.today || koreaDay(), canAssign = opts.canWrite === true, sheet = useRef<SheetHandle>(null);
  const [team, setTeam] = useState<Person[]>([]), [busy, setBusy] = useState(true), [picked, setPicked] = useState<ReadonlyMap<string, Row>>(new Map()), condition = useRef(''), dirtySheet = useRef(false), historyBusy = useRef(false);
  const [pendingView, setPendingView] = useState(false), [pendingTotal, setPendingTotal] = useState<number>();
  const [showHistory, setShowHistory] = useViewState('callingAssign','history.open',false), [visited, setVisited] = useState(showHistory), [refreshing, setRefreshing] = useState(false), [adding, setAdding] = useState<HTMLElement|null>(null), [assigning, setAssigning] = useState(false), [progress, setProgress] = useState(false), [messages, setMessages] = useState<Message[] | null>(null);
  const entries = useQuery({ queryKey: entriesKey(today, today), enabled: team.length > 0, queryFn: () => loadEntries(today, today) }), status = useMemo(() => entries.data && !entries.error ? teamStatus(team as never, entries.data as never) as Map<string, Load> : null, [team, entries.data, entries.error]);
  useEffect(() => { if (entries.error) toast('오늘 배분 수를 불러오지 못했습니다. ' + errorMessage(entries.error), 'error'); }, [entries.error]);
  const refreshStatus = useCallback(() => void client.invalidateQueries({ queryKey: ['assign-entries'] }), [client]);
  const saveRounds = useCallback(async (changes: unknown[]) => {
    let done = 0;
    try { for (const part of assignmentBatches(changes as never) as unknown[][]) { await api.post(BASE + '/assignments', { items: part }); markAssignmentsChanged(); done += part.length; } } catch (error) { throw new PartialSaveError(error, done); }
    return done;
  }, []);
  const context: AssignContext = { opts, today, canAssign, districtName, members, saveRounds };

  // 기본 명단은 계정별로 서버에 둔다. 처음에는 예전에 이 기기에 저장한 명단을 이어서 쓴다.
  const defaults = useCallback(async (action: 'init' | 'load' | 'save', people: Person[] = []) => {
    if (action === 'save' && !people.length && !window.confirm('저장한 기본 명단을 비울까요?')) return;
    setBusy(true);
    try {
      const path = BASE + '/assignments/defaults', data = action === 'save' ? await api.write<Row>('PUT', path, { ids: people.map(({ id }) => id) }) : await api.get<Row>(path);
      if (data.configured) {
        setTeam(data.members.map((row: Row) => ({ id: String(row.id), name: row.name })));
        if (data.unavailable) toast(`현재 선택할 수 없는 콜링자 ${data.unavailable}명은 제외했습니다.`, 'warn'); else if (action !== 'init') toast(action === 'save' ? '내 계정의 기본 명단을 저장했습니다.' : '기본 명단을 불러왔습니다.', 'ok');
      } else if (action === 'init') {
        const old = readStore('smoa.calling-assign.v1').team ?? readStore('smoa.calling-distribute.v1').team;
        if (Array.isArray(old) && old.length) { const allowed = new Map((await members('')).map(row => [row.id, row])); setTeam(old.map(row => allowed.get(String(row?.id))).filter(row => !!row).map(({ id, name }) => ({ id, name }))); }
      } else toast('콜링자를 선택한 뒤 기본 명단을 먼저 저장하세요.', 'info');
    } catch (error) { toast('기본 명단을 처리하지 못했습니다. ' + errorMessage(error), 'error'); }
    setBusy(false);
  }, [members]);
  const initialized = useRef(false);
  useEffect(() => { if (!initialized.current) { initialized.current = true; void defaults('init'); } }, [defaults]);

  // 보기·필터·검색 조건이 바뀌면 선택을 비운다. 페이지 이동은 유지하고 다시 조회된 행은 최신 값으로 바꾼다.
  const onWorksheet = useCallback(({ query, items, pendingTotal }: Worksheet) => {
    setPendingTotal(pendingTotal);
    const { page: _page, size: _size, ...rest } = query, key = JSON.stringify(rest), changed = key !== condition.current; condition.current = key;
    setPicked(old => { if (!old.size) return old; if (changed) return new Map(); const next = new Map(old); for (const row of items) if (next.has(row.id)) { if (!canPickForAssignment(row)) next.delete(row.id); else next.set(row.id, row); } return next; });
  }, []);
  const clearPicked = useCallback(() => setPicked(new Map()), []);
  async function changeTab(history: boolean, pending = false) {
    if (historyBusy.current || history === showHistory && pending === pendingView || !await sheet.current?.finishEdits()) return;
    if (pending !== pendingView) { clearPicked(); setPendingView(pending); }
    setShowHistory(history); if (history) setVisited(true);
    if (!history) { if (dirtySheet.current && await sheet.current?.finishEdits()) { dirtySheet.current = false; void sheet.current?.reload(); } refreshStatus(); }
  }
  async function openAssign() { if (!await sheet.current?.finishEdits()) return; if (!team.length) toast('오늘 참여하는 콜링자를 먼저 추가하세요.', 'error'); else setAssigning(true); }
  function finished(got: string[] | null) {
    clearPicked(); setAssigning(false); void sheet.current?.reload(); refreshStatus();
    if (!got) return;
    const people = team.filter(({ id }) => got.includes(id));
    client.fetchQuery({ queryKey: entriesKey(today, today), queryFn: () => loadEntries(today, today), staleTime: 0 }).then(rows => setMessages(messagesOf((teamStatus(people as never, rows as never) as Map<string, Load>).values(), districtName)))
      .catch(error => toast('배분 문자를 만들지 못했습니다. 진행 현황에서 다시 만들 수 있습니다. ' + errorMessage(error), 'error'));
  }
  async function changePending(changes: unknown[], name?: string) {
    try {
      const count = await saveRounds(changes);
      toast(name ? `${count}건을 ${name} 님에게 재배분했습니다.` : `${count}건의 배분을 취소했습니다.`, 'ok');
    } catch (error) {
      const saved = error instanceof PartialSaveError ? error.saved : 0;
      const reason = assignmentError(error, '그 사이 담당자나 결과가 바뀌었습니다. 새 목록을 확인해 주세요.');
      toast((saved ? `${saved}건 저장 후 중단했습니다. ` : '') + reason, 'error');
    } finally { refreshStatus(); }
  }
  const ready = canAssign && picked.size > 0;
  return <Page bodyClass="calling-distribute calling-assign"><nav className="ca-tabs" aria-label="콜링 배분 관리"><Button aria-current={!showHistory && !pendingView ? 'page' : undefined} onClick={() => void changeTab(false)}>배분하기</Button>
      <Button aria-current={pendingView ? 'page' : undefined} onClick={() => void changeTab(false,true)}>미진행{pendingTotal != null && <span className="pending-badge">{pendingTotal}건</span>}</Button><Button aria-current={showHistory ? 'page' : undefined} onClick={() => void changeTab(true)}>배분 내역</Button>
      {!showHistory && <Button className="calling-sheet-refresh" icon="refresh" look="small" disabled={refreshing || busy} onClick={async () => {
        setRefreshing(true);
        try { if (await sheet.current?.refresh() && team.length) await entries.refetch(); }
        finally { setRefreshing(false); }
      }}>새로고침</Button>}</nav>
    {!showHistory && !pendingView && <section className="ca-bar panel" aria-label="배분" inert={busy}><div className="ca-row"><span className="ca-title"><strong>오늘 콜링자</strong><small className="muted">이름 옆 숫자는 오늘 배분한 건수입니다. 기본 명단은 다음에 열 때 자동 적용됩니다.</small></span>
      <span className="ca-actions">{canAssign && <Button look="small" onClick={() => void defaults('save', team)}>기본 명단 저장</Button>}<Button look="small" onClick={() => void defaults('load')}>기본 명단 불러오기</Button><Button look="small" onClick={() => setProgress(true)}>진행 현황</Button><Button look="primary" disabled={!ready} onClick={() => void openAssign()}>{picked.size ? `선택한 ${picked.size}건 배분` : '표에서 대상을 체크하세요'}</Button></span></div>
      <div className="ca-team">{team.map(person => { const info = status?.get(person.id); return <span key={person.id} className="ca-person"><span className="cd-avatar" aria-hidden="true">{person.name.slice(0, 1)}</span><strong>{person.name}</strong><small title="오늘 배분된 건수">{info ? info.count + '건' : '–'}</small><button type="button" className="ca-remove" aria-label={person.name + ' 빼기'} onClick={() => setTeam(team.filter(({ id }) => id !== person.id))}>×</button></span>; })}<Button look="small" onClick={event => setAdding(event.currentTarget)}>+ 콜링자</Button></div>
      {!canAssign && <Notice kind="warn">이 계정은 콜링 배분 관리 쓰기 권한이 없어 조회만 할 수 있습니다.</Notice>}</section>}
    <section className="ca-history panel" aria-label="배분 내역" hidden={!showHistory}>{visited && <AssignmentHistory {...context} active={showHistory} busy={historyBusy} openResult={(row, code, anchor, actions) => sheet.current!.openResult(row, code, anchor, actions)} onChanged={() => { clearPicked(); dirtySheet.current = true; }} />}</section>
    <div className={'ca-sheet' + (showHistory ? ' ca-history-open' : '')}><NotionSheet ref={sheet} pendingView={pendingView} onPendingChange={canAssign ? changePending : undefined} allowCreate={false} allowExport={false} onRoundsSaved={refreshStatus} onWorksheet={onWorksheet} selection={{ has: id => picked.has(id), set: (rows, checked) => setPicked(old => { const next = new Map(old); for (const row of rows) if (checked && canPickForAssignment(row)) next.set(row.id, row); else next.delete(row.id); return next; }) }} /></div>
    <div className="ca-selection" role="region" aria-label="선택한 대상" hidden={showHistory || pendingView || !picked.size}><span className="ca-selection-count"><strong>{picked.size}명</strong> 선택됨</span><button type="button" className="ca-selection-action" disabled={!ready} onClick={() => void openAssign()}>배분 미리보기</button><button type="button" className="ca-selection-clear" onClick={clearPicked}>선택 해제</button></div>
    {adding && <DialogHost value={adding.closest('.program-page')?.querySelector<HTMLElement>('.calling-sheet-notion') ?? null}><MemberPicker compact anchor={adding} title="오늘 참여하는 콜링자 추가" emptyLabel="" queryKey={['calling-members', BASE]} load={members} onClose={() => setAdding(null)} onSelect={({ id, name }) => { if (id && !team.some(person => person.id === id)) setTeam([...team, { id, name }]); }} /></DialogHost>}
    {assigning && <AssignDialog {...context} people={team} picked={[...picked.values()]} onClose={() => setAssigning(false)} onDone={finished} />}
    {progress && <ProgressDialog {...context} team={team} onMessages={setMessages} onClose={() => setProgress(false)} onChanged={() => { void sheet.current?.reload(); refreshStatus(); }} />}{messages && <MessageDialog title="배분 문자" messages={messages} onClose={() => setMessages(null)} />}</Page>;
}

interface Candidate { row: Row; info: Row; priority: number }
function AssignDialog({ people, picked, today, districtName, saveRounds, onClose, onDone }: AssignContext & { people: Person[]; picked: Row[]; onClose: () => void; onDone: (callers: string[] | null) => void }) {
  const query = useQuery({ queryKey: entriesKey(today, today), refetchOnMount: 'always', queryFn: () => loadEntries(today, today) }), ready = query.isFetchedAfterMount && !query.error, counts = useMemo(() => teamStatus(people as never, (query.data ?? []) as never) as Map<string, Load>, [people, query.data]);
  const [rows] = useState(() => picked.map((row): Candidate => { const info = classifyCandidate(row as never) as Row; return { row, info, priority: candidatePriority(row as never, info as never) as number }; }).sort((a, b) => a.priority - b.priority)), usable = rows.filter(({ info }) => info.reason === 'new' || info.reason === 'next');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(usable.map(({ row }) => row.id))), [excluded, setExcluded] = useState(false), [reason, setReason] = useState(''), [plan, setPlan] = useState<{ assignments: Map<string, string>; left: number } | null>(null), [saving, setSaving] = useState(false), [bulk, setBulk] = useState<string | null>(null), bulkSelect = useRef<HTMLDivElement>(null), preview = useRef<HTMLElement>(null);
  const number = (key: string) => rows.filter(({ info }) => info.reason === key).length, visible = rows.filter(({ info }) => (excluded || info.reason !== 'excluded') && (!reason || info.reason === reason || reason === 'callback' && info.callback)), all = visible.filter(item => usable.includes(item)), chosen = usable.filter(({ row }) => selected.has(row.id)), byId = new Map(rows.map(item => [item.row.id, item])), added = countByPerson((plan?.assignments ?? new Map()) as never) as Map<string, number>;
  function toggle(items: Candidate[], on: boolean) { const next = new Set(selected); for (const { row } of items) if (on) next.add(row.id); else next.delete(row.id); setSelected(next); setPlan(null); }
  // 미리보기가 모두 한 사람이면 그 사람을 먼저 보여준다.
  const only = added.size === 1 ? [...added.keys()][0] : '', bulkCaller = bulk ?? only;
  function assignAll() { const assignments = new Map(plan!.assignments); assignPreviewToCaller(assignments as never, people as never, bulkCaller as never); setPlan({ assignments, left: plan!.left }); setBulk(null); bulkSelect.current?.querySelector('select')?.focus({ preventScroll: true }); }
  function build() {
    setBulk(null);
    if (!chosen.length) return toast('배분할 대상을 선택하세요.', 'error');
    const result = distribute(chosen.map(({ row, info, priority }) => ({ id: row.id, priority, previousId: info.previousCallerId || info.currentCallerId })) as never, people.map(({ id }) => ({ id, load: counts.get(id)!.count })) as never) as unknown as { assignments: Map<string, string>; unassigned: string[] };
    setPlan({ assignments: result.assignments, left: result.unassigned.length }); requestAnimationFrame(() => preview.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }
  function choose(id: string, person: string) { setBulk(null); const assignments = new Map(plan!.assignments); if (person) assignments.set(id, person); else assignments.delete(id); setPlan({ assignments, left: plan!.left + (person ? 0 : 1) }); }
  async function confirm() {
    const changes = [...plan!.assignments].map(([id, person]) => { const { row, info } = byId.get(id)!; return assignmentChange(row as never, info.roundCode as never, person as never); });
    if (!changes.length || !window.confirm(changes.length + '건의 차수 담당을 지정할까요?')) return;
    setSaving(true);
    try { toast(await saveRounds(changes) + '건을 배분했습니다.', 'ok'); onDone([...new Set(plan!.assignments.values())]); }
    catch (error) {
      const saved = error instanceof PartialSaveError ? error.saved : 0;
      const text = assignmentError(error, '다른 사람이 그 사이 일부 행을 바꿨습니다. 다시 열어 확인해 주세요.');
      toast(saved ? `${saved}건은 저장됐고 나머지는 저장하지 못했습니다. ${text}` : text, 'error'); setSaving(false); if (saved || isConflict(error)) onDone(null);
    }
  }
  const chips = [['', `전체 ${usable.length}`], ['callback', `재콜링 요청 ${usable.filter(({ info }) => info.callback).length}`], ['pending', `미진행 ${number('pending')}`], ['next', `다음 회차 ${number('next')}`], ['new', `신규 ${number('new')}`]] as const;
  return <Dialog className="panel cd-dialog ca-dialog" label="배분하기" locked={saving} onClose={onClose}><DialogHead title="배분하기" locked={saving} note="표에서 체크한 대상을 나눕니다. 배분 후에는 배분 내역에서 변경하거나 취소할 수 있습니다." onClose={onClose} />
    {query.error ? <><Notice kind="error">{errorMessage(query.error)}</Notice><Button look="small" onClick={() => void query.refetch()}>다시 조회</Button></> : !ready ? <Notice>대상을 불러오는 중입니다.</Notice> : <><div className="cd-chips" inert={saving}>{chips.map(([key, text]) => <button key={key} type="button" className="cd-chip" aria-pressed={reason === key} onClick={() => setReason(key)}>{text}</button>)}<label className="cd-check"><input type="checkbox" checked={excluded} onChange={event => setExcluded(event.target.checked)} /> 제외 {number('excluded')}건 보기</label></div>
      <div className="cd-list" inert={saving}>{!visible.length ? <Notice>이 구분에 해당하는 대상이 없습니다.</Notice> : <><div className="cd-list-head"><label className="cd-check"><input type="checkbox" checked={all.length > 0 && all.every(({ row }) => selected.has(row.id))} onChange={event => toggle(all, event.target.checked)} /> 보이는 대상 {all.length}건 모두 선택</label></div>
        <ul className="cd-rows">{visible.map(item => { const { row, info } = item, disabled = info.reason === 'excluded' || info.reason === 'pending'; return <li key={row.id} className={'cd-row' + (disabled ? ' is-excluded' : '')}><label className="cd-row-main"><input type="checkbox" disabled={disabled} checked={!disabled && selected.has(row.id)} onChange={event => toggle([item], event.target.checked)} />
          <span className="cd-row-text"><strong>{row.targetName || '(이름 없음)'}</strong><small>{[districtName(row), row.introducerName && '인도 ' + row.introducerName, row.foundDate && '찾기 ' + row.foundDate].filter(Boolean).join(' · ')}</small>{(previousNotes(row as never) as Row[]).map((entry, at) => <small key={at} className="ca-previous-note"><b>{entry.label}</b><span>{entry.notes}</span></small>)}{disabled && <small>{info.why}</small>}</span>
          <span className={'cd-tag cd-tag-' + info.reason}>{info.callback && !disabled ? '재콜링' : reasons[info.reason]}</span>{info.roundCode && <span className="cd-round">{info.roundCode}차</span>}</label></li>; })}</ul></>}</div>
      <section ref={preview} className="cd-preview" inert={saving}>{plan && <><h3>미리보기</h3><div className="cd-summary">{people.map(({ id, name }) => <div key={id} className="cd-summary-item"><strong>{name}</strong><span>오늘 {counts.get(id)!.count}건</span><small>이번 배분 +{added.get(id) || 0}건</small></div>)}</div>{plan.left > 0 && <Notice kind="warn">{plan.left}건은 이번 배분에서 뺐습니다.</Notice>}
        {plan.assignments.size > 0 && <div ref={bulkSelect} className="ca-bulk"><strong>콜링자 일괄 지정</strong><Select aria-label="일괄 지정할 콜링자" value={bulkCaller} onValue={setBulk} options={[['', '콜링자 선택'], ...people.map(({ id, name }) => [id, name] as const)]} /><Button look="small primary" disabled={!bulkCaller || bulkCaller === only} onClick={assignAll}>{plan.assignments.size}건 일괄 적용</Button></div>}
        <ul className="cd-rows">{[...plan.assignments].map(([id, person]) => { const { row, info } = byId.get(id)!; return <li key={id} className="cd-row"><span className="cd-row-text"><strong>{row.targetName}</strong><small>{`${info.roundCode}차 · ${districtName(row)}${info.currentCaller ? ' · 기존 담당 ' + info.currentCaller : ''}`}</small></span><Select aria-label={row.targetName + ' 담당'} value={person} onValue={next => choose(id, next)} options={[...people.map(item => [item.id, item.name] as const), ['', '이번에 빼기']]} /></li>; })}</ul></>}</section>
      <div className="cd-sticky"><span className="cd-sticky-count">선택 {plan ? plan.assignments.size : chosen.length}건 · 콜링자 {people.length}명</span>{plan ? <span className="cd-sticky-actions"><Button disabled={saving} onClick={build}>다시 계산</Button><Button look="primary" disabled={saving || !plan.assignments.size} onClick={() => void confirm()}>{saving ? '저장 중…' : plan.assignments.size + '건 확정'}</Button></span> : <Button look="primary" onClick={build}>미리보기</Button>}</div></>}</Dialog>;
}

function ProgressDialog({ today, team, canAssign, districtName, saveRounds, onMessages, onChanged, onClose }: AssignContext & { team: Person[]; onMessages: (messages: Message[]) => void; onChanged: () => void; onClose: () => void }) {
  const [days, setDays] = useState('0'), from = koreaDay(new Date(today), -Number(days)), query = useQuery({ queryKey: entriesKey(from, today), refetchOnMount: 'always', queryFn: () => loadEntries(from, today) }), people = useMemo(() => [...(query.data ? assignmentProgress(query.data as never) as Map<string, Load> : new Map<string, Load>())], [query.data]);
  const total = people.reduce((sum, [, info]) => sum + info.count, 0), done = people.reduce((sum, [, info]) => sum + info.done.length, 0), shown = query.isFetchedAfterMount && !query.error && query.data;
  return <Dialog className="panel cd-dialog ca-dialog" label="진행 현황" onClose={onClose}><DialogHead title="진행 현황" onClose={onClose} /><div className="cd-filters"><Field label="기간"><Select value={days} onValue={setDays} options={[['0', '오늘 배분'], ['2', '최근 3일'], ['6', '최근 7일']]} /></Field><Button onClick={() => void query.refetch()}>새로고침</Button><Button disabled={!shown || query.isFetching || !total} onClick={() => onMessages(messagesOf(people.map(([, info]) => info), districtName))}>배분 문자</Button></div>
    {query.error ? <Notice kind="error">{errorMessage(query.error)}</Notice> : !shown ? <Notice>현황을 불러오는 중입니다.</Notice> : <div aria-busy={query.isFetching}><div className="cd-kpis">{([['배분', total], ['완료', done], ['남음', total - done], ['진행률', (total ? Math.round(done * 100 / total) : 0) + '%']] as const).map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>{!total && <Notice>선택한 기간에 배분된 건이 없습니다.</Notice>}
      {people.map(([key, info]) => <PersonProgress key={key} {...{ info, canAssign, districtName, saveRounds }} recipients={team.filter(({ id }) => id !== info.employeeId)} onSaved={() => { void query.refetch(); onChanged(); }} />)}</div>}</Dialog>;
}
function PersonProgress({ info, recipients, canAssign, districtName, saveRounds, onSaved }: Pick<AssignContext, 'canAssign' | 'districtName' | 'saveRounds'> & { info: Load; recipients: Person[]; onSaved: () => void }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [target, setTarget] = useState(''), [busy, setBusy] = useState(false), keyOf = ({ row, task }: Row) => row.id + '/' + task.roundCode;
  async function apply() {
    const chosen = info.pending.filter(item => picked.has(keyOf(item))), person = recipients.find(({ id }) => id === target);
    if (!chosen.length || !target) return toast('옮길 건과 대상을 고르세요.', 'error');
    if (person && chosen.some(({ row }) => row.assignmentDuplicate)) return toast(DUPLICATE_ASSIGNMENT_MESSAGE, 'error');
    if (!window.confirm(`${chosen.length}건을 ${person ? person.name + '에게 이관' : '회수'}할까요? 완료한 건은 그대로 둡니다.`)) return;
    setBusy(true);
    try { await saveRounds(chosen.map(({ row, task }) => assignmentChange(row, task.roundCode, person?.id as never, !!person))); toast('반영했습니다.', 'ok'); setPicked(new Set()); onSaved(); }
    catch (error) { toast(assignmentError(error, '그 사이 결과가 저장되었거나 행이 바뀌었습니다. 새로고침 후 다시 시도하세요.'), 'error'); if (error instanceof PartialSaveError && error.saved) onSaved(); }
    setBusy(false);
  }
  return <details className="cd-progress panel"><summary><strong>{info.name}</strong><ProgressBar percent={Math.round(info.done.length * 100 / info.count)} /><span className="cd-progress-num">{info.done.length}/{info.count} · 남은 {info.pending.length}</span></summary>
    {info.pending.length > 0 && canAssign && <div className="cd-move"><Select aria-label={info.name + ' 선택한 건 처리'} value={target} onValue={setTarget} options={[['', '선택한 건을…'], ['__remove', '담당 회수(비우기)'], ...recipients.map(({ id, name }) => [id, name + '에게 이관'] as const)]} /><Button look="small" disabled={busy} onClick={() => void apply()}>적용</Button></div>}
    <ul className="cd-rows">{[...info.pending, ...info.done].map(item => { const { row, task } = item, key = keyOf(item); return <li key={key} className={'cd-row' + (task.done ? ' is-done' : '')}><label className="cd-row-main">{task.done ? <span className="cd-tag cd-tag-done">완료</span> : canAssign ? <input type="checkbox" checked={picked.has(key)} onChange={event => { const next = new Set(picked); if (event.target.checked) next.add(key); else next.delete(key); setPicked(next); }} /> : <span className="cd-tag">미완료</span>}
      <span className="cd-row-text"><strong>{row.targetName}</strong>{!task.done && row.assignmentDuplicate && <small>중복 의심 · 담당 회수만 가능</small>}<small>{`${task.roundCode}차 · ${districtName(row)}${task.result ? ' · ' + task.result.result : row.callResult ? ' · 이전 결과 ' + row.callResult : ''}`}</small></span></label></li>; })}</ul></details>;
}
