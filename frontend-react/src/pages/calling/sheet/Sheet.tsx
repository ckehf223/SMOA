import '@legacy-css/calling-sheet.css';
import '@legacy-css/calling-sheet-notion.css';
import { ColorSettings, ResultColors } from './ResultColors';
import { duplicateValues } from '@legacy/calling-row-menu.js';
import { loadNotionViewLibrary } from '@legacy/calling-notion-preferences.js';
import { notionColumnsFor, notionViews, withSheetManagement } from '@legacy/calling-notion-views.js';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useContext } from 'react';
import { useLeaveGuard, TabContext } from '../../../hooks/useWorkspace';
import { api, errorMessage } from '../../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../../components/ui/basic';
import { DataTable, type Column, type ColumnMover, type PinLayout } from '../../../components/ui/DataTable';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog, DialogHost } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import { MemberPicker, type MemberOption } from '../../../components/ui/MemberPicker';
import { PageActions } from '../../../components/ui/PageActions';
import { PageSize, TablePagination, usePageSize } from '../../../components/ui/Pagination';
import { toast } from '../../../components/ui/toast';
import { useBoot, useCalendar } from '../../../hooks/useData';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useProgram } from '../../../hooks/useSession';
import { calendarPeriod, todayInSeoul } from '../../../lib/dates';
import { useListPage } from '../../../hooks/useListPage';
import { useViewState } from '../../../lib/viewState';
import type { Row } from '../../../types/common';
import { AttemptDialog, History, HistoryButton, HistoryDialog, ResultCell, type AttemptTarget } from './Attempts';
import { roundHeading, SheetCtx, statuses, statusLabel, useSheet, type SheetContext } from './context';
import { DetailDialog, NewDialog, NotionDetails } from './Details';
import { notionFields, NotionField, PhoneCell, RoundCell, SheetInput } from './Fields';
import { FilterButton, FilterMenu, FilterSummary, type FilterTarget } from './Filters';
import { WorkList, Workspace } from './Mobile';
import { useResultCodes } from './ResultSelect';
import { canFilter, readFilters, toParams, useSheetQuery, type SheetValues, type SheetView } from './query';
import { pendingRound } from '@legacy/calling-distribute-model.js';
import { markAssignmentsChanged } from '../assignmentChanges';
import { PendingAssignments } from './PendingAssignments';
import { SaveStatus } from './SaveStatus';
import { SheetStore, statusValue, useStore } from './store';
import { sortLabels, useNotionToolbar, type ViewLibrary } from './Toolbar';

const notionKeys = ['callStatus', 'foundDate', 'callResult', 'history', 'targetName', 'phone', 'introducerName', 'district', 'sexCode', 'ageText', 'residence', 'preferredPlace', 'notes', 'consultTopic', 'manpikConfirmedAt', 'manpikInfo', 'round-1', 'round-2', 'round-3', 'round-4', 'round-5'];
const readLocal = (key: string, fallback: string, allowed?: string[]) => { try { const saved = localStorage.getItem(key); return saved !== null && (!allowed || allowed.includes(saved)) ? saved : fallback; } catch { return fallback; } };
const writeLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 이번 화면에만 적용 */ } };
const putApi = { get: api.get, put: (url: string, body: unknown) => api.write('PUT', url, body) };

export interface Worksheet { query: Row; total: number; items: Row[]; pendingTotal?: number }
export interface SheetHandle { refresh: () => Promise<boolean>; finishEdits: () => Promise<boolean>; reload: () => Promise<boolean>; openResult: (row: Row, code: string, anchor: HTMLElement, onSaved?: () => void) => Promise<void> }
export interface Selection { has: (id: string) => boolean; set: (rows: Row[], checked: boolean) => void }
interface Props { pendingView?: boolean; notion?: boolean; allowCreate?: boolean; allowExport?: boolean; selection?: Selection; onWorksheet?: (sheet: Worksheet) => void; onRoundsSaved?: () => void; ref?: Ref<SheetHandle> }

export function PlainSheet(props: Omit<Props, 'notion'>) {
  const { programId } = useProgram(), base = `/api/programs/${programId}`, opts = useBoot<Row>(base + '/options'), results = useResultCodes(base + '/notion/result-options', opts.resultCodes);
  return <SheetView {...props} {...{ opts, results }} />;
}
export function NotionSheet(props: Omit<Props, 'notion'>) {
  const { programId } = useProgram(), base = `/api/programs/${programId}`, opts = useBoot<Row>(base + '/options'), results = useResultCodes(base + '/notion/result-options', opts.resultCodes);
  const { data: library } = useSuspenseQuery({ queryKey: ['notion-views', base], staleTime: Infinity, structuralSharing: false, queryFn: () => loadNotionViewLibrary({ api: putApi, columnKeys: notionKeys, endpoint: base + '/notion/views' } as never) as unknown as Promise<ViewLibrary> });
  return <ResultColors url={base+'/notion/result-options'} initial={opts.resultColors} options={results}><SheetView {...props} notion {...{ opts, results, library }} /></ResultColors>;
}

function SheetView({ pendingView, notion = false, opts: source, results, library, allowCreate = true, allowExport = true, selection, onWorksheet, onRoundsSaved, ref }: Props & { opts: Row; results: string[]; library?: ViewLibrary }) {
  const { programId: program } = useProgram(), base = `/api/programs/${program}`, { weekStart } = useCalendar(), narrow = useMediaQuery('(max-width: 760px)'), [host, setHost] = useState<HTMLElement | null>(null);
  const setup = useMemo(() => {
    const first = (rounds: Row[]) => [...rounds].sort((a, b) => Number(b.code === '001') - Number(a.code === '001')), names = new Map<string, number>();
    for (const { name } of source.districts) names.set(name, (names.get(name) || 0) + 1);
    const opts: Row = { ...source, today: source.today || todayInSeoul(), sortKeys: source.sortKeys.filter((key: string) => key !== 'assignedUserName'), fields: source.fields.filter(({ key }: Row) => key !== 'assignedUserId' && key !== 'assignedUserName'), defaultRounds: first(source.defaultRounds) };
    const districts = source.districts.map((row: Row): [string, string] => [row.regionCode + '\u001f' + row.districtCode, names.get(row.name)! > 1 ? `${row.name} (${row.regionCode})` : row.name]), labels = new Map(districts as [string, string][]);
    return { opts, rounds: source.rounds ? first(source.rounds) : opts.defaultRounds as Row[], districts, districtName: (row: Row): string => row.districtCode ? labels.get(row.regionCode + '\u001f' + row.districtCode) ?? row.districtCode : '미지정' };
  }, [source]);
  const { opts, rounds, districts, districtName } = setup, canDelete = opts.canDelete === true || opts.canDelete == null && opts.canWrite && !opts.assignmentOnly, sheetTrash = notion && canDelete, prefix = notion ? 'smoa.calling-sheet-notion' : 'smoa.calling-sheet';

  // 보기: 기본 제공 보기 뒤에 공용 저장 보기를 둔다.
  const [layouts, setLayouts] = useViewState<Record<string, string[]>>(program, 'notion-column-layouts', {}), [libraryVersion, setLibraryVersion] = useState(0);
  const views = useMemo((): SheetView[] => !notion ? [{ key: 'all', label: '전체 콜링' }, { key: 'mine', label: '내 콜링' }] : [...notionViews(districts) as SheetView[], ...library!.list()].map(view => layouts[view.key]?.length ? { ...view, columnLayout: layouts[view.key], columnLayoutVersion: 2 } : view),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notion, districts, library, layouts, libraryVersion]);
  const query = useSheetQuery({ program, notion, today: opts.today, views, sortKeys: opts.sortKeys }), view = views.find(item => item.key === query.viewKey) ?? views[0];
  const [recent, setRecent] = useViewState<string[]>(program, 'sheet-recent-callers', []);
  const [showPending, setShowPending] = useState(false), [pendingSearch, setPendingSearch] = useState('');
  const pending = pendingView ?? showPending;
  useEffect(() => { if (!pending) setPendingSearch(''); }, [pending]);
  const applied = useMemo<Row>(() => {
    if (pending) return { pending: 'only', q: pendingSearch, sort: 'updatedAt', dir: 'asc', notion };
    const filters = readFilters(query.applied, notion, query.viewKey);
    const roundView = /^(new|round-[1-5])$/.test(query.viewKey) || /^[1-5]차$/.test(filters.callStatus)
      || query.applied.columns.callStatus?.values.some(value => /^[1-5]차$/.test(value));
    if (!filters.trash && (program === 'callingAssign' || roundView)) filters.pending = 'exclude';
    return filters;
  }, [pending, pendingSearch, notion, query.applied, query.viewKey, program]);
  const params = toParams(applied).toString();
  const live = useRef({ applied, onRoundsSaved, recent, selection }); live.current = { applied, onRoundsSaved, recent, selection };
  const [store] = useState(() => new SheetStore({ base, notion, opts, onRoundsSaved: () => live.current.onRoundsSaved?.(),
    remember: changes => { const ids = changes.filter(change => change.callerEmployeeId && !change.remove).map(change => String(change.callerEmployeeId)); if (ids.length) setRecent([...new Set([...ids.reverse(), ...live.current.recent])].slice(0, 5)); },
    // 저장한 속성이 지금 조건·정렬에 쓰이면 손을 뗀 뒤 목록을 다시 맞춘다.
    affected: body => {
      const keys = new Set([...Object.keys(body.fields), 'updatedAt']), now = live.current.applied, conditions = [now.sortBy, now.rules, now.columns].join(' ');
      for (const [field, key] of [['districtCode', 'district'], ['phone', 'phoneLast4'], ['manpikConfirmedAt', 'manpik']]) if (keys.has(field)) keys.add(key);
      if (body.rounds.length || body.attempts.length) return true;
      return !!now.q || keys.has(now.sort) || [...keys].some(key => now[key] || conditions.includes('"' + key + '"'));
    } }));
  useStore(store);
  useEffect(() => store.start(), [store]);

  const [size, setSize] = usePageSize(notion ? 'callingSheetNotion.items' : 'callingSheet.items', narrow ? 10 : 25), [page, setPage] = useListPage('sheet', params), needsMember = !pending && !notion && query.viewKey === 'mine' && !query.applied.member?.id;
  store.setPage = setPage;
  useEffect(() => { if (!needsMember) store.query({ params, page, size }, query.applied); }, [store, params, page, size, query.applied, needsMember]);
  const sheet = needsMember ? null : store.result, rows = useMemo(() => sheet?.items ?? [], [sheet]), report = useRef(onWorksheet); report.current = onWorksheet;
  useEffect(() => { if (sheet) report.current?.({ query: live.current.applied, total: sheet.total, items: sheet.items, pendingTotal: sheet.pendingTotal }); }, [sheet]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (store.pending) event.preventDefault(); };
    let hidden = 0;
    const seen = () => { if (document.hidden) { hidden = Date.now(); return; } if (notion && hidden && Date.now() - hidden >= 30_000 && !store.pending && !document.querySelector('.calling-sheet-module :is(dialog[open],input:focus,textarea:focus,select:focus)')) void store.load('background'); hidden = 0; };
    window.addEventListener('beforeunload', warn); document.addEventListener('visibilitychange', seen);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('visibilitychange', seen); };
  }, [store, notion]);
  const session = useContext(TabContext);
  useLeaveGuard(async () => {
    if (store.saving) return false;
    if (!store.pending || (notion && !store.attemptPending() && await store.finishEdits())) return true;
    if (!window.confirm('저장하지 못한 입력이 있습니다. 입력을 버리고 이동할까요?')) return false;
    if (session) session.discard = true;
    return true;
  });

  // 팝업은 표 밖에 한 번만 둔다. 표가 다시 그려져도 열려 있는 입력이 사라지지 않는다.
  const [attempt, setAttempt] = useState<AttemptTarget | null>(null), [history, setHistory] = useState<{ row: Row; anchor: HTMLElement; code?: string } | null>(null), [detail, setDetail] = useState<{ row: Row; anchor: HTMLElement } | null>(null), [filter, setFilter] = useState<FilterTarget | null>(null), [picker, setPicker] = useState<HTMLElement | null>(null), [creating, setCreating] = useState<HTMLElement | null>(null), [work, setWork] = useState<{ id: string; anchor: HTMLElement } | null>(null), [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set()), checking = useRef<string | null>(null);
  const members = useCallback(async (q: string): Promise<MemberOption[]> => (await api.get<Row[]>(`${base}/members?${toParams({ q, limit: 500 })}`)).map(row => ({ id: String(row.id), name: row.name, group: districtName(row), detail: [districtName(row), row.code && '명부 코드 ' + row.code].filter(Boolean).join(' · ') })), [base, districtName]);
  const openHistory = useCallback((row: Row, anchor: HTMLElement, code?: string) => {
    if (narrow && anchor.closest('.calling-sheet-grid tbody > tr')) setExpanded(open => { const next = new Set(open); if (!next.delete(row.id)) next.add(row.id); return next; });
    else setHistory({ row, anchor, code });
  }, [narrow]);
  const openAttempt = useCallback(async (row: Row, code: string, anchor: HTMLElement, manualSave?: AttemptTarget['manualSave']) => {
    if (!opts.canRecordAttempts || row.deleted) return openHistory(row, anchor, code);
    if (store.autosave || manualSave) {
      if (checking.current === row.id) return;
      checking.current = row.id;
      const ready = await store.beforeResult(row, !!manualSave);
      checking.current = null;
      if (!ready || !anchor.isConnected) return;
    }
    if (!store.callerName(row, code).trim()) return toast('이 차수의 담당자를 먼저 선택해 주세요.', 'warn');
    setAttempt({ row, code, anchor, manualSave });
  }, [openHistory, opts, store]);
  const deleting = useRef(new Set<string>()), remove = useCallback(async (row: Row): Promise<boolean> => {
    if (deleting.current.has(row.id) || notion && !await store.finishEdits()) return false;
    if (store.draft(row)) { toast('이 행의 수정 내용을 먼저 저장하거나 되돌린 뒤 삭제해 주세요.', 'warn'); return false; }
    const restore = !!row.deleted, target = [row.targetName, districtName(row), row.introducerName && '인도자 ' + row.introducerName, row.foundDate && '찾기일 ' + row.foundDate].filter(Boolean).join(' · ');
    if (!window.confirm(target + '\n\n' + (restore ? '이 콜링시트를 복구할까요?' : '이 콜링시트를 휴지통으로 이동할까요? 원신청서·대상자·콜링 이력은 보관되며, 휴지통에서 복구할 수 있습니다.'))) return false;
    deleting.current.add(row.id);
    const url = `${base}/items/${encodeURIComponent(row.id)}`, version = '?rowVersion=' + encodeURIComponent(row.rowVersion);
    try { await (restore ? api.write('POST', url + '/undelete' + version) : api.write('DELETE', url + version)); toast(restore ? '콜링시트를 복구했습니다.' : '콜링시트를 휴지통으로 이동했습니다.', 'success'); markAssignmentsChanged(); setDetail(null); live.current.selection?.set([row], false); live.current.onRoundsSaved?.(); void store.load('saved'); return true; }
    catch (error) { toast(errorMessage(error), 'error'); if ((error as { status?: number }).status === 409) { live.current.selection?.set([row], false); void store.load('saved'); } return false; }
    finally { deleting.current.delete(row.id); }
  }, [base, districtName, notion, store]);
  const openDetails = useCallback((row: Row, anchor: HTMLElement) => setDetail({ row, anchor }), []);
  const ctx = useMemo((): SheetContext => ({ store, opts, base, notion, narrow, rounds, districts, results, recent, members, districtName, openAttempt, openHistory, openDetails, remove }), [store, opts, base, notion, narrow, rounds, districts, results, recent, members, districtName, openAttempt, openHistory, openDetails, remove]);
  async function refresh() {
    if (store.saving || store.loading) return false;
    if (needsMember) { toast('콜링자를 먼저 선택해 주세요.', 'info'); return false; }
    if ((!notion && store.drafts.size) || store.attemptPending()) { toast('입력 중인 변경을 저장하거나 취소한 뒤 새로고침해 주세요.', 'warn'); return false; }
    if (!await store.finishEdits()) return false;
    return store.load();
  }
  const refreshButton = !selection && <Button className="calling-sheet-refresh" icon="refresh" look="small" disabled={store.loading || store.saving} onClick={() => void refresh()}>새로고침</Button>;
  const openResult: SheetHandle['openResult'] = async (row, code, anchor, onSaved) => {
    if (!await store.finishEdits()) return;
    await openAttempt({ ...row }, code, anchor, async value => {
      await api.post(base + '/items/with-results', { items: [{ id: row.id, rowVersion: row.rowVersion, attempts: [value] }] });
      markAssignmentsChanged();
      onSaved?.();
      return store.load('saved');
    });
  };
  useImperativeHandle(ref, () => ({ refresh, finishEdits: () => store.finishEdits(), reload: () => store.load('saved'), openResult }));
  async function switchPending() {
    if (store.loading || store.saving || !await store.finishEdits()) return;
    if (store.pending) return toast('먼저 입력 중인 내용을 저장하거나 취소해 주세요.', 'warn');
    setShowPending(!pending);
  }

  // 표시 방식
  const [layout, setLayout] = useState(() => readLocal(prefix + '.layout.v1', notion ? 'table' : 'auto', ['auto', 'summary', 'table'])), [density, setDensity] = useState(() => readLocal(prefix + '.density.v1', notion || narrow ? 'compact' : 'normal', ['normal', 'compact'])), summary = layout === 'summary' || layout === 'auto' && narrow;
  const pinKey = prefix + '.pin-through.v1' + (notion && view.key !== 'all' ? '.' + encodeURIComponent(view.key) : ''), [pins, setPins] = useState<Record<string, string>>({}), storedPin = pins[pinKey] ?? readLocal(pinKey, notion ? '' : 'callResult').replace('round-6', 'round-001'), [choosing, setChoosing] = useState(false), [pinned, setPinned] = useState<PinLayout | null>(null), [moving, setMoving] = useState(false), mover = useRef<ColumnMover>(null);
  const [copy, setCopy] = useState<Row | null>(null);
  const [menu, setMenu] = useState<{row: Row; anchor: HTMLElement} | null>(null);
  const rowMenu = useCallback((row: Row) => <button type="button" className="notion-row-menu-trigger" title="행 관리" aria-label={row.targetName+' 행 관리'} aria-haspopup="dialog" aria-expanded={menu?.row === row} onClick={event => setMenu({row, anchor:event.currentTarget})}><span className="notion-six-dots" aria-hidden="true" /></button>, [menu]);
  async function duplicate(row: Row, anchor: HTMLElement) {
    if (!await store.finishEdits()) return;
    if (!anchor.isConnected || store.drafts.has(row.id)) { toast('수정 내용을 저장한 뒤 복제해 주세요.', 'warn'); return; }
    setCopy(duplicateValues(row, opts, results)); setCreating(anchor);
  }
  const deletion = useCallback((row: Row): ReactNode => <Button look={row.deleted ? 'small' : 'small danger'} className="sheet-row-trash" aria-label={`${row.targetName} 콜링시트 ${row.deleted ? '복구' : '삭제'}`} onClick={() => void remove(row)}>{row.deleted ? '복구' : '삭제'}</Button>, [remove]);
  const baseColumns = useMemo((): Column<Row>[] => {
    const make = (key: string, label: string, width: string, render?: (row: Row) => ReactNode, extra: Partial<Column<Row>> = {}): Column<Row> => ({ key, label, headProps: { 'data-width': width }, cellProps: () => ({ 'data-width': width }), ...extra, render: row => { const value = render ? render(row) : row[key]; return value == null || value === '' ? <span className="muted">—</span> : <div className="calling-sheet-cell">{value}</div>; } });
    const manage = make('management', '관리', 'manage', deletion, { sort: false, width: 76 }), round = (item: Row, label: string) => make('round-' + item.code, label, 'round', row => <RoundCell row={row} round={item} />);
    if (!notion) return [make('targetName', '대상자', 'name', row => <button type="button" className="calling-sheet-target-button" onClick={event => openDetails(row, event.currentTarget)}>{row.targetName}</button>, { rowHeader: true }), make('phone', '연락처', 'phone', row => PhoneCell({ row })), make('callStatus', '콜링 상태', 'status', row => statusLabel(row.callStatus)), make('callResult', '콜링 결과', 'text', row => <ResultCell row={row} />), make('district', '구역', 'district', districtName), make('introducerName', '인도자', 'name'), make('foundDate', '찾기일', 'date'), make('sexCode', '성별', 'number'), make('ageText', '나이', 'number'), make('residence', '거주지', 'text'), make('preferredPlace', '선호 장소', 'text'),
      make('consultTopic', '컨설팅 주제', 'long', row => row.consultTopic || (row.topicUnavailable ? '신청 원문 확인 불가' : '')), make('applicationRemarks', '비고', 'long'), make('manpikConfirmedAt', '만픽 확정 날짜', 'date', row => <SheetInput row={row} field="manpikConfirmedAt" label="만픽 확정 날짜" />), make('manpikInfo', '만픽 정보', 'long', row => <SheetInput row={row} field="manpikInfo" label="만픽 정보" max={1000} />), make('notes', '콜링 특이사항', 'long', row => <SheetInput row={row} field="notes" label="콜링 특이사항" max={2000} />), ...opts.defaultRounds.map((item: Row) => round(item, roundHeading(item))), ...(canDelete ? [manage] : [])];
    const widths: Record<string, string> = { targetName: 'name', phone: 'phone', introducerName: 'name', district: 'district', sexCode: 'number', ageText: 'number', callResult: 'text', manpikConfirmedAt: 'date', manpikInfo: 'long', notes: 'long', consultTopic: 'long' }, cell = (key: string, label: string, width: string) => make(key, label, width, row => <NotionField row={row} field={key} gridCell />, key === 'targetName' ? { rowHeader: true } : {});
    return [cell('callStatus', '콜링 상태', 'status'), cell('foundDate', '찾기일', 'date'), make('history', '이력', 'history', row => <HistoryButton row={row} />, { sort: false }), ...notionFields.map(([key, label]) => cell(key, label, widths[key] ?? 'text')), ...[1, 2, 3, 4, 5].map(code => round({ ...(rounds.find(item => item.code === String(code)) ?? { code: String(code) }), label: code + '차' }, code + '차 콜링자')), make('rowMenu', '', 'row-menu', rowMenu, {sort:false, width:44, headProps:{'aria-label':'행 메뉴','data-width':'row-menu'}})];
  }, [notion, rowMenu, deletion, openDetails, districtName, opts, rounds, canDelete]);
  const pickable = applied.trash || pending ? undefined : selection;
  const shownColumns = useMemo(() => {
    if (!notion) return baseColumns;
    const ordered = notionKeys.map(key => baseColumns.find(column => column.key === key)!), found = notionColumnsFor(view as never, ordered as never[]) as unknown as (Column<Row> & { pixels: number })[];
    const sized = found.map(column => ({ ...column, width: Math.max(column.key.startsWith('round-') ? 260 : column.key === 'callResult' ? 200 : 0, density === 'compact' ? column.pixels : Math.round(column.pixels * 1.2)) }));
    return sheetTrash ? withSheetManagement(view as never, sized as never[], [baseColumns.find(column => column.key === 'rowMenu')] as never[], narrow && !pickable) as unknown as Column<Row>[] : sized;
  }, [notion, baseColumns, view, density, narrow, sheetTrash, pickable]);
  const labels = useMemo(() => new Map([['pick', '선택'], ...baseColumns.map(column => [column.key, column.label] as const)]), [baseColumns]), activeColumns = query.applied.columns;
  const eligible = rows.filter(row => !pendingRound(row));
  const box = (row: Row) => pendingRound(row) ? <span className="pending-badge">미진행</span> : <input type="checkbox" className="calling-sheet-pick" aria-label={(row.targetName || '대상') + ' 선택'} checked={selection!.has(row.id)} onChange={event => selection!.set([row], event.target.checked)} />;
  const all = <input type="checkbox" className="calling-sheet-pick" aria-label="이 페이지 모두 선택" disabled={!eligible.length} checked={eligible.length > 0 && !!selection && eligible.every(row => selection.has(row.id))} onChange={event => selection!.set(eligible, event.target.checked)} />;
  const columns: Column<Row>[] = [...(pickable ? [{ key: 'pick', label: '선택', head: all, sort: false as const, className: 'calling-sheet-pick-cell', headClass: 'calling-sheet-pick-cell', render: box }] : []), ...shownColumns.map(column => ({ ...column, sort: column.sort === false ? false as const : opts.sortKeys.includes(column.key) ? undefined : canFilter(column.key, notion) ? false as const : 'page' as const, headAction: column.key === 'history' || column.key === 'rowMenu' ? undefined : <FilterButton field={column.key} label={column.label} notion={notion} active={!!activeColumns[column.key]} onOpen={setFilter} /> }))];
  const hasMenu = shownColumns[0]?.key === 'rowMenu';
  if (hasMenu && pickable) [columns[0], columns[1]] = [columns[1], columns[0]];
  const pin = columns.some(column => column.key === storedPin) ? storedPin : notion ? '' : 'callResult', applyPin = (key: string) => { setPins({ ...pins, [pinKey]: key }); writeLocal(pinKey, key); setChoosing(false); };

  const pinStatus = choosing ? '고정할 마지막 열 제목을 누르세요. · Esc로 취소' : !pin ? '고정된 열 없음' : pinned?.count === 0 ? `${labels.get(pin)}까지 선택 · 화면이 좁아 고정을 잠시 해제했습니다. 열을 줄이거나 화면을 넓히면 복원됩니다.` : pinned && pinned.count < pinned.requested ? `${labels.get(pin)}까지 선택 · 현재 ${pinned.count}개 열(${labels.get(pinned.order[pinned.count - 1])})까지 고정` : `${labels.get(pin)}까지 고정`;
  const cancelPin = (event: React.KeyboardEvent) => { if (choosing && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setChoosing(false); } };
  const pinControl = summary ? null : <div className="calling-sheet-pin-settings" onKeyDown={cancelPin}><div className="row"><Select aria-label="고정할 마지막 열" value={pin} onValue={applyPin} options={[['', '고정 없음'], ...columns.map(column => [column.key, column.label + '까지'] as const)]} /><Button look="small" aria-pressed={choosing} onClick={() => setChoosing(!choosing)}>{choosing ? '선택 취소' : '열 고정'}</Button><Button look="small" disabled={!pin} onClick={() => applyPin('')}>고정 해제</Button><Button look="small" onClick={() => setMoving(true)}>열 이동</Button></div><small className="muted" role="status">{pinStatus}</small></div>;
  const layoutControl = <div className="calling-sheet-layout-settings" role="group" aria-label="목록 표시 방식">{[['summary', '목록'], ['table', '전체 표']].map(([value, label]) => <Button key={value} look="small" aria-pressed={summary === (value === 'summary')} onClick={() => { setLayout(value); writeLocal(prefix + '.layout.v1', value); }}>{label}</Button>)}</div>;
  const densityControl = summary ? null : <Field label="표 크기"><Select aria-label="표 표시 크기" value={density} onValue={value => { setDensity(value); writeLocal(prefix + '.density.v1', value); }} options={[['normal', '기본 크기'], ['compact', '작게 보기']]} /></Field>, sizeControl = <PageSize value={size} onChange={next => { setSize(next); setPage(1); }} />;
  const [exporting, setExporting] = useState(false), exportControl = opts.canExport && allowExport ? <div className="row calling-sheet-exports"><Button icon="download" disabled={exporting || !store.current} onClick={async () => { if (!await store.finishEdits()) return; setExporting(true); try { await api.download(`${base}/export/items.xlsx?${params}`, '콜링시트.xlsx'); } catch (error) { toast(errorMessage(error), 'error'); } setExporting(false); }}>엑셀 내보내기</Button></div> : null;
  const register = opts.canWrite && allowCreate && !query.applied.query.trash ? <Button look={notion ? 'primary' : ''} icon="plus" onClick={async event => { const anchor = event.currentTarget; if (await store.finishEdits()) setCreating(anchor); }}>{notion ? '새로 만들기' : '대상자 등록'}</Button> : null;
  const discard = store.drafts.size > 0 && !notion && <Button disabled={store.saving} onClick={() => { if (window.confirm('저장하지 않은 변경을 취소하시겠습니까?')) store.discard(); }}>변경 취소</Button>;

  const toolbar = <NotionTools when={notion} make={{ query, view, views, library: library!, columns: notionKeys.map(key => ({ key, label: labels.get(key) ?? key })), shownColumns: shownColumns.filter(column => column.key !== 'rowMenu').map(column => column.key), sortKeys: opts.sortKeys, calendar: { weekStart, today: opts.today }, total: sheet?.total ?? null, canDelete, sheetTrash, openFilter: setFilter, chooseMember: setPicker,
    saveView: async (name, asNew) => { if (params.length > 6000) throw new Error('필터 조건이 너무 깁니다. 조건이나 선택한 값을 줄여 주세요.'); const saved = await library!.save(name, { ...query.applied, columnLayout: shownColumns.filter(column => column.key !== 'rowMenu').map(column => column.key) }, !asNew && view.custom ? view.key : undefined); setLibraryVersion(value => value + 1); setTimeout(() => query.activate(saved.key, true)); toast('공용 보기를 저장했습니다. 같은 자료실에서 함께 사용할 수 있습니다.', 'success'); },
    changedViews: key => { setLibraryVersion(value => value + 1); if (key) query.activate(key); }, setColumns: keys => setLayouts({ ...layouts, [view.key]: keys }), settings: <>{layoutControl}{sizeControl}{densityControl}{pinControl}<ColorSettings />{narrow && exportControl}</>, extra: <>{refreshButton}{register && <SaveStatus />}{register}</> }}>
    {(tools, bar) => <><nav className="panel calling-sheet-views" aria-label="콜링시트 보기"><div className="notion-view-host"><ViewTabs {...{ views, view }} panel={program + '-sheet-panel'} onPick={query.activate} /></div>{tools}</nav>{bar}</>}</NotionTools>;
  const narrowed = Object.entries(applied).some(([key, value]) => !['sort', 'dir', 'notion'].includes(key) && !!value), empty = applied.trash ? '휴지통에서 조회 조건에 맞는 항목이 없습니다.' : narrowed ? '조회 조건에 맞는 콜링시트가 없습니다.' : '콜링시트에 등록된 항목이 없습니다.';
  const pages = sheet ? Math.max(1, Math.ceil(sheet.total / sheet.size)) : 1, tableId = [program, notion ? view.key + (view.columnLayout ? '-' + view.columnLayout.join() : '') : 'sheet', density, selection && (pickable ? 'pick' : 'pick-trash'), sheetTrash && 'manage'].filter(Boolean).join('.'), workRow = work && rows.find(row => row.id === work.id);
  const title = [query.viewKey === 'mine' ? '내 콜링' : '', applied.callStatus ? statusLabel(applied.callStatus) : '', applied.districtCode ? districtName(applied) : ''].filter(Boolean).join(' · ') || '전체 콜링';
  const saveButton = (label: string) => <Button look="primary" disabled={!store.drafts.size || store.saving} onClick={() => void store.persist()}>{store.saving ? '저장 중…' : store.drafts.size ? `${label} (${store.drafts.size}건)` : label}</Button>;

  const results_ = <section className="panel calling-sheet-results" aria-label="콜링시트 결과">{!notion && <div className="list-summary calling-sheet-list-summary table-view-heading-row"><div className="table-section-title"><h3>{title}</h3><span className="table-title-count" role="status">{sheet ? sheet.total.toLocaleString('ko-KR') + '건' : ''}{store.loading ? ' · 조회 중…' : ''}</span></div><div className="row calling-sheet-list-actions">{narrow ? <details className="calling-sheet-tools"><summary aria-label="표 보기와 목록 도구"><Icon name="settings" />보기</summary><div className="calling-sheet-tools-body">{layoutControl}{sizeControl}{densityControl}{pinControl}<div className="row">{register}{exportControl}{discard}</div></div></details> : sizeControl}</div></div>}
    {!notion && <FilterSummary columns={activeColumns} labels={labels} onChange={query.setColumns} />}{!notion && !narrow && <div className="calling-sheet-toolbar"><div className="calling-sheet-view-settings">{layoutControl}{densityControl}</div>{pinControl}{opts.canWrite && !applied.trash && <div className="row calling-sheet-grid-actions">{register}{saveButton('저장')}{discard}</div>}</div>}
    <div inert={store.saving || !store.fresh}>{summary ? <WorkList rows={rows} empty={empty} onOpen={(row, anchor) => setWork({ id: row.id, anchor })} action={sheetTrash ? rowMenu : undefined} pick={pickable && { all, box }} />
      : <DataTable key={tableId} id={tableId} label="콜링시트 조회 결과" paging={false} className="calling-sheet-scroll" tableClass={'calling-sheet-grid' + (choosing ? ' calling-sheet-select-pin' : '')} columns={columns} rows={rows} rowKey={row => row.id} empty={empty} fill mover={mover} pin={hasMenu ? 1 : 0} pinThrough={pin} onPinLayout={setPinned} onChoosePin={choosing ? applyPin : undefined}
        server={{ sort: applied.sort, dir: applied.dir, onSort: key => query.sortBy(key, applied.sort === key && applied.dir === 'asc' ? 'desc' : 'asc') }} rowProps={row => ({ 'data-sheet-row-id': row.id, className: store.problem(row) ? 'notion-save-error' : undefined })}
        expand={row => expanded.has(row.id) ? <section className="calling-sheet-history-panel"><header className="calling-sheet-inline-history-head"><strong>{row.targetName} · 전체 콜링 이력</strong><Button look="small" onClick={() => setExpanded(new Set([...expanded].filter(id => id !== row.id)))}>접기</Button></header><History row={row} /></section> : undefined} />}</div>
    <TablePagination page={page} pages={pages} label="콜링시트 목록 페이지" busy={store.loading} onPage={setPage} />{narrowed && sheet && !rows.length && <div className="calling-sheet-retry"><Button onClick={query.reset}>조회 조건 초기화</Button></div>}</section>;
  return <SheetCtx value={ctx}><DialogHost value={host}><div ref={setHost} className={['calling-sheet-module calling-sheet-round-preview', notion && 'calling-sheet-notion', opts.assignmentOnly && 'calling-sheet-assignment-mode', !notion && store.drafts.size && 'calling-sheet-has-drafts'].filter(Boolean).join(' ')} data-calling-density={density}>
    {!selection && <div className="pending-switch">
      <Button look="small" icon="clock" aria-pressed={pending} disabled={store.loading || store.saving} onClick={() => void switchPending()}>미진행{store.result?.pendingTotal != null && <span className="pending-badge">{store.result.pendingTotal}건</span>}</Button>
      {pending ? <><Button look="small" onClick={() => void switchPending()}>목록으로</Button>{refreshButton}</> : <small className="muted">배분일 전체</small>}
    </div>}
    {!pending && !narrow && exportControl && <PageActions>{exportControl}</PageActions>}
    {pending ? null : notion ? toolbar : <><nav className="panel calling-sheet-views" aria-label="콜링시트 보기"><div className="calling-sheet-view-group"><div className="calling-sheet-view-tabs" role="group" aria-label="빠른 조회"><Button look="small" aria-pressed={query.viewKey === 'all'} onClick={() => query.activate('all')}>전체 콜링</Button><Button look="small" aria-pressed={query.viewKey === 'mine'} onClick={event => query.draft.member ? query.activate('mine') : setPicker(event.currentTarget)}>내 콜링</Button></div></div>{refreshButton}</nav><PlainFilters {...{ query, canDelete, weekStart }} onMember={setPicker} /></>}
    <div id={program + '-sheet-panel'} role={notion ? 'tabpanel' : undefined} aria-label={notion ? '콜링시트 보기 결과' : undefined} aria-busy={store.loading}>{needsMember ? <Notice>콜링자를 선택하면 해당 콜링 내역을 조회합니다.</Notice> : <>{store.error ? <>{store.savedButStale && <Notice kind="warn">저장은 완료되었습니다. 최신 목록을 다시 조회한 뒤 계속 기록해 주세요.</Notice>}<LoadError error={store.error} previous={!!sheet} retry={() => void store.load()} /></> : null}{pending ? <PendingAssignments rows={store.current && sheet?.pendingView ? rows : []} total={store.current && sheet?.pendingView ? sheet.total : 0} {...{ page, pages, setPage }} search={pendingSearch} onSearch={setPendingSearch} onResult={(row, code, anchor) => void openResult(row, code, anchor, onRoundsSaved)} />
        : sheet && !sheet.pendingView ? results_ : !store.error && <Notice>콜링시트를 조회하고 있습니다.</Notice>}</>}</div>
    {!notion && store.drafts.size > 0 && <div className="calling-sheet-mobile-savebar"><small role="status">{store.saving ? '변경 내용을 저장하고 있습니다.' : `${store.drafts.size}명 미저장`}</small>{saveButton('변경 저장')}</div>}
    {workRow && <Workspace rows={rows} id={workRow.id} anchor={work!.anchor} query={applied} onMove={row => setWork({ ...work!, id: row.id })} onClose={() => setWork(null)} onRemove={canDelete ? remove : undefined} />}
    {detail && (notion ? <NotionDetails {...detail} deletion={sheetTrash && deletion(detail.row)} onClose={() => setDetail(null)} /> : <DetailDialog row={detail.row} deletion={canDelete && deletion(detail.row)} onClose={() => setDetail(null)} />)}
    {moving && pinned && <MoveColumnDialog order={pinned.order.filter(key => key !== 'rowMenu')} labels={labels} onMove={(key, position) => { setMoving(false); mover.current?.(key, position + (hasMenu ? 1 : 0)); }} onClose={() => setMoving(false)} />}
    {menu && <Dialog anchor={menu.anchor} preferSide backdropClose label={menu.row.targetName+' 행 관리'} className="notion-popup notion-row-menu" onClose={() => setMenu(null)}>
      {!menu.row.deleted && <><button type="button" className="notion-action" onClick={() => { setMenu(null); openDetails(menu.row,menu.anchor); }}>속성 편집</button>
        {register && <button type="button" className="notion-action" onClick={() => { setMenu(null); void duplicate(menu.row,menu.anchor); }}>복제</button>}</>}
      <button type="button" className={'notion-action'+(menu.row.deleted?'':' danger')} onClick={() => { setMenu(null); void remove(menu.row); }}>{menu.row.deleted?'복구':'휴지통 이동'}</button>
    </Dialog>}
    {creating && <NewDialog anchor={creating} copy={copy} onClose={() => { setCreating(null); setCopy(null); }} />}{attempt && <AttemptDialog key={attempt.row.id + attempt.code} target={attempt} onClose={() => setAttempt(null)} />}{history && <HistoryDialog {...history} onClose={() => setHistory(null)} />}
    {filter && <FilterMenu key={filter.key} target={filter} columns={activeColumns} query={applied} firstSearch={view.key === 'unassigned' && filter.key === 'district' ? '미지정' : ''} onChange={query.setColumns} onClose={() => setFilter(null)} />}
    {picker && <MemberPicker compact anchor={notion ? picker : null} title="콜링자 선택" emptyLabel="전체 콜링자" selected={notion || query.viewKey === 'mine' ? query.draft.member?.id ?? '' : ''} queryKey={['calling-members', base]} load={members} onSelect={member => query.setMember(member.id ? { id: member.id, name: member.name } : null)} onClose={() => setPicker(null)} />}
  </div></DialogHost></SheetCtx>;
}

/** 끌기 어려운 화면에서도 열 순서를 바꾼다. */
function MoveColumnDialog({ order, labels, onMove, onClose }: { order: string[]; labels: Map<string, string>; onMove: ColumnMover; onClose: () => void }) {
  const [from, setFrom] = useState(0), [to, setTo] = useState(0), rest = order.filter((_, index) => index !== from);
  const places = order.map((_, index) => [String(index), `${index + 1}번째 · ${index === 0 ? '맨 앞' : index === rest.length ? '맨 뒤' : labels.get(rest[index]) + ' 앞'}`] as const);
  return <Dialog className="panel calling-sheet-dialog calling-sheet-editor" label="열 이동" onClose={onClose}><h3 tabIndex={-1} data-autofocus>열 이동</h3><div className="grid2"><Field label="이동할 열"><Select value={String(from)} onValue={value => { setFrom(Number(value)); setTo(Number(value)); }} options={order.map((key, index) => [String(index), labels.get(key) ?? key] as const)} /></Field><Field label="이동할 위치"><Select value={String(to)} onValue={value => setTo(Number(value))} options={places} /></Field></div>
    <div className="row"><Button look="primary" disabled={from === to} onClick={() => onMove(order[from], to)}>이동</Button><Button onClick={onClose}>취소</Button></div></Dialog>;
}
/** 노션 도구는 노션 시트에서만 그린다. */
function NotionTools({ when, make, children }: { when: boolean; make: Parameters<typeof useNotionToolbar>[0]; children: (tools: ReactNode, bar: ReactNode) => ReactNode }) {
  return when ? <ToolsBody make={make}>{children}</ToolsBody> : null;
}
function ToolsBody({ make, children }: { make: Parameters<typeof useNotionToolbar>[0]; children: (tools: ReactNode, bar: ReactNode) => ReactNode }) {
  const { tools, bar, dialog } = useNotionToolbar(make);
  return <>{children(tools, bar)}{dialog}</>;
}
function ViewTabs({ views, view, panel, onPick }: { views: SheetView[]; view: SheetView; panel: string; onPick: (key: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [view.key]);
  return <div className="calling-sheet-view-group"><div ref={list} className="calling-sheet-view-tabs" role="tablist" aria-label="빠른 조회" onKeyDown={event => {
    const index = views.indexOf(view), next = event.key === 'ArrowRight' ? (index + 1) % views.length : event.key === 'ArrowLeft' ? (index + views.length - 1) % views.length : event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); onPick(views[next].key); list.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  }}>{views.map(item => <button key={item.key} type="button" role="tab" className="btn small" aria-controls={panel} aria-selected={item === view} aria-pressed={item === view} tabIndex={item === view ? 0 : -1} onClick={() => onPick(item.key)}><Icon name="databaseTable" />{item.label}</button>)}</div></div>;
}

function PlainFilters({ query, canDelete, weekStart, onMember }: { query: ReturnType<typeof useSheetQuery>; canDelete: boolean; weekStart: number; onMember: (anchor: HTMLElement) => void }) {
  const { programId } = useProgram(), { opts, districts, rounds } = useSheet(), [open, setOpen] = useViewState(programId, 'sheet-filters-expanded', false), [warning, setWarning] = useState(''), values = query.draft.query, set = query.set;
  const others = [...new Set<string>((opts.statuses ?? []).map(statusValue))].filter(value => value && !statuses.some(([key]) => key === value)).map(value => [value, value] as const);
  function submit() {
    const bad = values.foundFrom && values.foundTo && values.foundFrom > values.foundTo ? '찾기일 종료는 시작과 같거나 이후여야 합니다.' : values.phoneLast4 && !/^\d{4}$/.test(values.phoneLast4) ? '연락처 끝 4자리를 숫자로 입력해 주세요.' : '';
    setWarning(bad); if (bad) setOpen(true); else query.submit();
  }
  const text = (key: 'targetName' | 'introducerName' | 'callResult' | 'phoneLast4', label: string, placeholder?: string) => <Field label={label}><input type={key === 'targetName' || key === 'introducerName' ? 'search' : 'text'} maxLength={key === 'phoneLast4' ? 4 : 100} inputMode={key === 'phoneLast4' ? 'numeric' : undefined} autoComplete="off" placeholder={placeholder} value={values[key]} onChange={event => set({ [key]: event.target.value }, false)} /></Field>;
  const day = (key: 'foundFrom' | 'foundTo' | 'createdFrom', label: string) => <Field label={label}><DateInput label={label} value={values[key]} onChange={value => set({ [key]: value }, false)} /></Field>, choice = (key: keyof SheetValues, label: string, options: readonly (readonly [string, string])[], now = false) => <Field label={label}><Select value={String(values[key])} options={options} onValue={value => set({ [key]: value }, now)} /></Field>;
  const member = query.draft.member && query.viewKey === 'mine' ? query.draft.member.name : '', { foundFrom: from, foundTo: to } = query.applied.query, short = (value: string) => value ? value.slice(5).replace('-', '.') : '전체', lead = query.viewKey === 'mine' ? (member || '콜링자 선택 필요') + ' · ' : '';
  return <form className={'panel calling-sheet-filters' + (open ? ' calling-sheet-filters-expanded' : '')} noValidate onSubmit={event => { event.preventDefault(); submit(); }}><div className="calling-sheet-basic-fields">{text('targetName', '대상자명', '대상자 이름')}{choice('district', '구역', [['', '전체'], ...districts])}{choice('callStatus', '콜링 상태', [['', '전체'], ...statuses, ...others], true)}
    <div className="field calling-sheet-assignee-filter" role="group" aria-label="콜링자"><span className="field-label">콜링자</span><button type="button" className="btn member-picker-control" aria-haspopup="dialog" aria-label={'콜링자 선택 · ' + (member || '전체 콜링자')} onClick={event => onMember(event.currentTarget)}><span>{member || '전체 콜링자'}</span><Icon name="search" /></button></div></div>
    <div className="calling-sheet-mobile-filter-bar"><small className="muted" role="status">{lead}{!from && !to ? '찾기일 전체' : from === to ? short(from) + ' 찾기' : `${short(from)} ~ ${short(to)} 찾기`}</small><Button look="small primary" onClick={submit}>조회</Button><Button look="small" aria-expanded={open} aria-label={open ? '조회 조건 닫기' : '조회 조건 열기'} onClick={() => setOpen(!open)}>{open ? '닫기' : '조건'}</Button></div>
    <div className="calling-sheet-filter-options"><fieldset className="calling-sheet-assigned-period"><legend>찾기일</legend><div className="calling-sheet-date-pair">{day('foundFrom', '시작일')}{day('foundTo', '종료일')}</div><div className="calling-sheet-periods" role="group" aria-label="찾기일 빠른 선택">{([['yesterday', '어제'], ['today', '오늘'], ['week', '금주'], ['all', '전체 기간']] as const).map(([kind, label]) => <Button key={kind} look="small" onClick={() => { const [foundFrom, foundTo] = calendarPeriod(kind, weekStart, opts.today); setWarning(''); set({ foundFrom, foundTo }, true); }}>{label}</Button>)}</div><small className="muted">대상자를 찾은 날짜 기준으로 조회합니다.</small></fieldset>
      <details className="calling-sheet-more-filters"><summary>상세 조회조건</summary><div className="calling-sheet-advanced-fields">{text('introducerName', '인도자명', '인도자 이름')}{text('callResult', '콜링 결과', '결과 내용 일부로 검색')}{day('createdFrom', '등록일 시작')}{choice('manpik', '만픽 확정', [['', '전체'], ['any', '있음'], ['none', '없음']])}{choice('roundCode', '회차', [['', '전체'], ...rounds.map(round => [round.code, roundHeading(round)] as const)])}{choice('roundState', '회차 담당', [['has', '담당 있음'], ['none', '담당 없음']])}{text('phoneLast4', '연락처 끝 4자리')}{choice('sort', '정렬 기준', opts.sortKeys.map((key: string) => [key, sortLabels[key] || key]))}{choice('dir', '정렬 방향', [['desc', '내림차순'], ['asc', '오름차순']])}</div></details>{warning && <Notice kind="error">{warning}</Notice>}
      <div className="row calling-sheet-filter-actions"><button type="submit" className="btn primary"><Icon name="search" />조회</button><Button onClick={() => { setWarning(''); query.reset(); }}>초기화</Button><small className="muted calling-sheet-query-summary" role="status">{lead}찾기일 · {from && from === to ? from : `${from || '전체'} ~ ${to || '전체'}`}</small>{canDelete && <label className="calling-sheet-trash"><input type="checkbox" checked={values.trash} onChange={event => set({ trash: event.target.checked }, true)} /> 휴지통만 조회</label>}</div></div></form>;
}
