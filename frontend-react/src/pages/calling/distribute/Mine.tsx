import '@legacy-css/calling-sheet.css';
import { TaskDialog, manpikTitle, roundOf, type Task, type SaveResult } from './TaskDialog';
import '@legacy-css/calling-sheet-notion.css';
import '@legacy-css/calling-distribute.css';
import { callingMessage, isManpikResult, koreaDay, myTasks, previousResult } from '@legacy/calling-distribute-model.js';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api, errorMessage } from '../../../api/client';
import { Page } from '../../../components/layout/Page';
import { Button, Notice } from '../../../components/ui/basic';
import { DataTable, type Column } from '../../../components/ui/DataTable';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog, DialogHost } from '../../../components/ui/Dialog';
import { MemberPicker } from '../../../components/ui/MemberPicker';
import { TablePagination } from '../../../components/ui/Pagination';
import { toast } from '../../../components/ui/toast';
import { useBoot } from '../../../hooks/useData';
import type { Row } from '../../../types/common';
import { useMe } from '../../../hooks/useSession';
import { useViewState } from '../../../lib/viewState';
import { Icon } from '../../../components/ui/Icon';
import { ColorSettings, ResultColors, ResultTag } from '../sheet/ResultColors';
import { Tag, useResultCodes } from '../sheet/ResultSelect';
import { AssignmentTextDialog, canExtract, type ManpikTarget } from './Manpik';
import { ResultMessageDialog } from './Messages';
import { assignmentRevision } from '../assignmentChanges';
import { ProgressBar, readStore, useCallers } from './shared';

const BASE = '/api/programs/callingDistribute', STORE = 'smoa.calling-distribute.v1', PER_PAGE = 10, SIZE = 200, MAX_PAGES = 10;

const dayAgo = (days: number) => koreaDay(new Date(), -days);
const assignedDay = (item: Task) => { const at = roundOf(item)?.assignedAt, date = at && new Date(at); return date && !Number.isNaN(date.getTime()) ? koreaDay(date) : ''; };

const never = () => false;
/** 내 콜링. 공용 계정에서 자기 이름을 고르고 배분된 건을 차례로 처리한다. */
export default function Mine() {
  const opts = useBoot<Row>(BASE + '/options'), { districtName, members } = useCallers(BASE, opts), today: string = opts.today || koreaDay(), canRecord = opts.canRecordAttempts === true;
  const accountKey = STORE + '.' + encodeURIComponent(useMe().accountId);
  const [me, setMe] = useState<{id:string;name:string}|null>(() => readStore(accountKey).me || null);
  const [period,setPeriod] = useViewState('callingDistribute','mine.period',{from:dayAgo(6),to:today});
  const [name,setName] = useViewState('callingDistribute','mine.name',''), [view,setView] = useViewState('callingDistribute','mine.view','all'), [page,setPage] = useViewState('callingDistribute','mine.page',1);
  const [picking, setPicking] = useState<HTMLElement|null>(null), [messaging, setMessaging] = useState(false), [opened, setOpened] = useState<number | null>(null), [manpik, setManpik] = useState<ManpikTarget | null>(null), [finished, setFinished] = useState(false);
  const resultOptions = useResultCodes(BASE + '/result-options', opts.resultCodes), [host, setHost] = useState<HTMLElement | null>(null);
  const query = useQuery({ queryKey: ['calling-mine', me?.id, period.from, period.to], enabled: !!me, staleTime: 0, queryFn: async ({ signal }) => {
    const revision = assignmentRevision;
    const items: Row[] = [];
    for (let number = 1; number <= MAX_PAGES; number++) {
      const params = new URLSearchParams(Object.entries({ callerEmployeeId: me!.id, assignedFrom: period.from, assignedTo: period.to, sort: 'foundDate', dir: 'asc', size: String(SIZE), page: String(number) }).filter(([, value]) => value));
      const result = await api.get<Row>(`${BASE}/worksheet?${params}`, { signal });
      items.push(...result.items || []);
      if (items.length >= Number(result.total || 0) || !result.items?.length) return { items, truncated: false, revision };
    }
    return { items, truncated: true, revision };
  },
    // 다른 탭에서 배분·결과를 바꾼 경우에만 복귀 시 갱신한다. 작성 중인 결과 창은 유지한다.
    refetchOnMount: cached => opened === null && cached.state.data?.revision !== assignmentRevision,
  });
  const tasks = useMemo(() => (query.data?.items ?? []).flatMap(row => (myTasks(row as never, me?.id as never, me?.name as never, period.from as never, period.to as never) as Task['task'][]).map((task): Task => ({ row, task }))).sort((a, b) => Number(a.task.done) - Number(b.task.done) || assignedDay(b).localeCompare(assignedDay(a))), [query.data, me, period]);
  const term = name.trim(), named = term ? tasks.filter(({ row }) => String(row.targetName || '').includes(term)) : tasks, done = named.filter(({ task }) => task.done).length, percent = named.length ? Math.round(done * 100 / named.length) : 0;
  const shown = named.filter(({ task }) => view === 'all' || view === 'done' === task.done), pages = Math.max(1, Math.ceil(shown.length / PER_PAGE)), current = Math.min(page, pages), start = (current - 1) * PER_PAGE;
  const canCorrect = ({ row, task }: Task) => canRecord && !!task.result?.id && !!row.correctableRounds?.includes(task.roundCode), canPreview = canRecord || opts.canExport;
  function search(from: string, to: string) {
    const next = from && to && from > to ? { from: to, to: from } : { from, to };
    if (next.from !== period.from || next.to !== period.to) setPeriod(next);
    else if (me) void query.refetch();
    setPage(1);
  }
  function selectCaller(next: { id: string; name: string }) {
    if (!next.id) return;
    if (next.id === me?.id) void query.refetch();
    setMe(next);
    try { localStorage.setItem(accountKey, JSON.stringify({ me: next })); } catch { /* 이번 방문 */ }
    setPage(1);
  }
  const quick = [['오늘', dayAgo(0), 0], ['어제', dayAgo(1), 1], ['최근 3일', dayAgo(2), 0], ['최근 7일', dayAgo(6), 0], ['이번 달', today.slice(0, 8) + '01', 0], ['최근 30일', dayAgo(29), 0]] as const;
  // 저장 뒤 새 목록이 도착하면 남은 첫 건을 이어서 연다.
  async function saved(next: boolean) {
    setOpened(null);
    const { data, error } = await query.refetch();
    if (!next || error || !data) return;
    setFollow(value => value + 1);
  }
  const [follow, setFollow] = useState(0), rest = useRef(shown);
  rest.current = shown;
  useEffect(() => { if (!follow) return; setFollow(0); const index = rest.current.findIndex(({ task }) => !task.done); if (index >= 0) setOpened(index); else setFinished(true); }, [follow]);

  // 감춘 열도 자리를 지켜 세 탭이 열 너비와 순서를 함께 쓴다.
  const columns = useMemo((): Column<Task>[] => {
    const make = (key: string, label: string, width: number, render: (item: Task) => ReactNode, extra: Partial<Column<Task>> = {}): Column<Task> => ({ key, label, sort: false, headClass: 'cd-c-' + key, className: 'cd-c-' + key, headProps: { style: { '--cd-column-width': width } as CSSProperties }, render, ...extra }), title = (text?: string) => ({ title: text || '' });
    return [make('status', '상태', 74, ({ task }) => <Tag text={task.done?'완료':'미진행'} color={task.done?'green':'blue'}/>), make('round', '차수', 60, ({ task }) => <Tag text={task.roundCode+'차'} />),
      make('name', '대상자', 138, item => <button type="button" className="cd-name" aria-label={`${item.row.targetName} ${item.task.roundCode}차 ${canCorrect(item) ? '결과 수정' : item.task.done ? '결과 보기' : '결과 입력'}`} onClick={event => { event.stopPropagation(); openItem.current(item); }}>{item.row.targetName || '(이름 없음)'}</button>, { rowHeader: true }),
      make('result', '이번 결과', 132, ({ task }) => <ResultTag value={task.result?.result} />, { hidden: view === 'pending' }), make('previous', '이전 결과', 128, ({ row, task }) => <ResultTag value={previousResult(row as never, task as never) as string} />, { hidden: view === 'done' }), make('result-notes', '결과 특이사항', 188, ({ task }) => task.result?.notes, { cellProps: ({ task }) => title(task.result?.notes) }),
      make('age', '나이', 58, ({ row }) => row.ageText), make('residence', '거주지', 124, ({ row }) => row.residence), make('notes', '콜링 특이사항', 182, ({ row }) => row.notes, { cellProps: ({ row }) => title(row.notes) }), make('district', '구역', 86, ({ row }) => districtName(row)), make('introducer', '인도자', 106, ({ row }) => row.introducerName),
      ...(canPreview ? [make('manpik', '만픽 추출', 108, item => { const target = { row: item.row, round: roundOf(item) }, enabled = canExtract(target) && isManpikResult(item.task.result?.result); return <Button look="small" className="cd-manpik" disabled={!enabled} title={manpikTitle(enabled)} onClick={() => setManpik(target)}>만픽 추출</Button>; }, { cellProps: () => ({ onClick: event => event.stopPropagation() }) })] : [])];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, canPreview, canRecord, districtName]);
  const openItem = useRef((_item: Task) => {}); openItem.current = item => setOpened(shown.indexOf(item));

  const open = opened === null ? undefined : shown[opened], loaded = !!me && !!query.data;
  return <ResultColors url={BASE+'/result-options'} initial={opts.resultColors} options={resultOptions}><Page bodyClass="calling-distribute"><div className="cd-body">{!canRecord && <Notice kind="warn">이 계정은 내 콜링 쓰기 권한이 없어 조회만 할 수 있습니다.</Notice>}
    <header className="cd-head"><button type="button" className="cd-me-name" aria-label={me ? me.name + ' · 콜링자 바꾸기' : '콜링자 선택'} onClick={event => setPicking(event.currentTarget)}><span className="cd-avatar" aria-hidden="true">{me ? me.name.slice(0, 1) : '?'}</span><span className="cd-me-label">{me ? me.name : '콜링자 선택'}</span><Icon name="down"/></button>
      {loaded && <div className="cd-rate"><span className="cd-rate-text"><small>완료 {done} / {named.length}</small><strong>{percent}%</strong></span><ProgressBar wide percent={percent} /></div>}</header>
    <div className="cd-kpis" role="tablist" aria-label="처리 현황">{loaded && ([['all', '전체', named.length], ['pending', '미진행', named.length - done], ['done', '완료', done]] as const).map(([key, text, value]) => <button key={key} type="button" role="tab" className="cd-kpi" aria-pressed={view === key} aria-selected={view === key} onClick={() => { setView(key); setPage(1); }}><Icon name={key === 'all'?'databaseTable':key === 'pending'?'clock':'check'} /><span>{text}</span><strong className={'calling-notion-tag '+(key === 'all'?'gray':key === 'pending'?'blue':'green')}>{value}</strong></button>)}</div>
    <div className="cd-tools"><div className="cd-range" role="group" aria-label="배분일"><span className="cd-tool-label">배분일</span><DateInput label="배분일 시작" value={period.from} onChange={from => search(from, period.to)} /><span className="cd-range-dash">–</span><DateInput label="배분일 끝" value={period.to} onChange={to => search(period.from, to)} /></div>
      <label className="cd-name-search"><Icon name="search"/><input type="search" maxLength={100} placeholder="대상자 이름 검색" autoComplete="off" aria-label="대상자 이름 검색" value={name} onChange={event => { setName(event.target.value); setPage(1); }} /></label>
      <div className="cd-quick" role="group" aria-label="조회 기간 빠른 선택">{quick.map(([text, from, end]) => <button key={text} type="button" className="cd-quick-btn" aria-pressed={period.from === from && period.to === dayAgo(end)} onClick={() => search(from, dayAgo(end))}>{text}</button>)}</div>
      <div className="cd-result-tools"><ColorSettings /><Button look="small" className="cd-message-btn" onClick={() => me ? setMessaging(true) : toast('콜링자를 먼저 골라 주세요.', 'error')}>문자 복사</Button></div></div>
    <div className="cd-list-area" aria-busy={query.isFetching} inert={query.isFetching}>{!me ? <div className="cd-empty"><strong>콜링자를 먼저 골라 주세요</strong><span>선택한 콜링자의 배분 내역이 보입니다. 선택한 이름은 이 기기에 저장됩니다.</span></div> : query.error ? <><Notice kind="error">{errorMessage(query.error)}</Notice><Button onClick={() => void query.refetch()}>다시 조회</Button></> : !query.data ? <div className="cd-empty">내 콜링을 불러오는 중입니다.</div> : <>
      {query.data.truncated && <Notice kind="warn">자료가 많아 {SIZE * MAX_PAGES}건까지만 표시합니다. 배분일을 줄여 주세요.</Notice>}
      <DataTable id={'callingDistribute.mine.v2' + (canPreview ? '.preview' : '')} label="내 콜링 목록" paging={false} bare fill className="cd-table-wrap" tableClass="cd-table" columns={columns} rows={shown.slice(start, start + PER_PAGE)} rowKey={item => item.row.id + '/' + item.task.roundCode} pinnedRow={never} empty={null}
        rowProps={item => ({ tabIndex: 0, onClick: () => openItem.current(item), onKeyDown: event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openItem.current(item); } } })} />
      {!shown.length && <div className="cd-empty">{term ? '이름이 맞는 대상이 없습니다.' : view === 'all' ? '이 기간에 선택한 콜링자에게 배분된 건이 없습니다.' : '해당하는 건이 없습니다.'}</div>}
      {shown.length > 0 && <div className="cd-pager"><small className="cd-pager-count">{shown.length}건 중 {start + 1}–{Math.min(start + PER_PAGE, shown.length)}</small><TablePagination page={current} pages={pages} label="내 콜링 페이지" onPage={setPage} /></div>}</>}</div></div>
    {picking && <DialogHost value={host}><MemberPicker compact anchor={picking} title="콜링자 선택" emptyLabel="" selected={me?.id ?? ''} queryKey={['calling-members', BASE]} load={members} onSelect={({ id, name }) => selectCaller({ id, name })} onClose={() => setPicking(null)} /></DialogHost>}
    {messaging && me && <ResultMessageDialog callerName={me.name} queryKey={['calling-mine-message', me.id]} onClose={() => setMessaging(false)} load={async (from, to) => { const entries = (await api.get<Row[]>(`${BASE}/result-message?${new URLSearchParams({ callerEmployeeId: me.id, from, to })}`)).map(row => ({ ...row, district: districtName(row) })); return entries.length ? callingMessage({ callerName: me.name, withResults: true, entries } as never) : ''; }} />}
    <div ref={setHost} className="calling-sheet-module calling-sheet-notion cd-editor-host" /><DialogHost value={host}>{open && me && <TaskDialog key={open.row.id + open.task.roundCode + open.row.rowVersion} item={open} personal save={saveResult(open, me.name)} more={shown.some((other, at) => at !== opened && !other.task.done)} {...{ canRecord, canPreview, resultOptions, districtName }} editing={canCorrect(open)} onClose={() => setOpened(null)} onSaved={next => void saved(next)} />}</DialogHost>
    {finished && <SummaryDialog items={shown.filter(({ task }) => task.done)} onClose={() => setFinished(false)} />}{manpik && <AssignmentTextDialog programId="callingDistribute" target={manpik} onClose={() => setManpik(null)} />}</Page></ResultColors>;
}
function SummaryDialog({ items, onClose }: { items: Task[]; onClose: () => void }) {
  const counts = Map.groupBy(items, ({ row, task }) => String(task.result?.result || row.callResult || '기타'));
  return <Dialog className="panel cd-dialog" label="배분된 콜링을 모두 마쳤습니다" onClose={onClose}><h3>배분된 콜링을 모두 마쳤습니다</h3><p>완료 {items.length}건</p><ul>{[...counts].map(([result, rows]) => <li key={result}>{result} {rows.length}건</li>)}</ul><div className="cd-dialog-actions"><Button look="primary" onClick={onClose}>닫기</Button></div></Dialog>;
}

function saveResult(item: Task, caller: string): SaveResult {
  return ({ time, result, details, notes }, requestId, reset) => {
    const { row, task } = item, existing = task.result, roundCode = task.roundCode;
    const change = { id: row.id, rowVersion: row.rowVersion }, fields = { time, result, details, notes };
    if (existing) return api.post(BASE + '/results/change', {
      ...change, roundCode, callerEmployeeId: roundOf(item).callerEmployeeId, callingId: existing.id,
      callingVersion: existing.rowVersion, action: reset ? 'reset' : 'edit', ...(!reset && fields)
    });
    return api.post(BASE + '/results', { items: [{ ...change, attempts: [
      { action: 'create', roundCode, requestId, date: koreaDay(), caller, ...fields }
    ] }] });
  };
}
