import { useCallback, useRef, useState } from 'react';
import { readViewState, writeViewState } from '../../../lib/viewState';
import type { Row } from '../../../types/common';
import { statusValue } from './store';

export interface SheetValues { q: string; targetName: string; introducerName: string; district: string; callStatus: string; callResult: string; foundFrom: string; foundTo: string; createdFrom: string; manpik: string; roundCode: string; roundState: string; phoneLast4: string; sort: string; dir: string; trash: boolean; rules: string; sortBy: string }
export type ColumnFilters = Record<string, { exclude: boolean; values: string[] }>;
export interface Member { id: string; name: string }
export interface Snapshot { query: SheetValues; columns: ColumnFilters; member: Member | null }
export interface SheetView { key: string; label: string; columns?: ColumnFilters; saved?: Partial<Snapshot>; custom?: boolean; shared?: boolean; sharedRevision?: string; columnLayout?: string[]; columnLayoutVersion?: number }

export const emptyValues: SheetValues = { q: '', targetName: '', introducerName: '', district: '', callStatus: '', callResult: '', foundFrom: '', foundTo: '', createdFrom: '', manpik: '', roundCode: '', roundState: 'has', phoneLast4: '', sort: 'foundDate', dir: 'desc', trash: false, rules: '', sortBy: '' };
const sheetColumns = new Set(['targetName', 'phone', 'callStatus', 'callResult', 'district', 'introducerName', 'foundDate', 'manpikConfirmedAt', 'sexCode', 'ageText', 'residence', 'preferredPlace']);
export const canFilter = (key: string, notion: boolean) => sheetColumns.has(key) || notion && key === 'consultTopic' || /^round-.{1,90}$/.test(key);

function cleanColumns(input: unknown, notion: boolean): ColumnFilters {
  const result: ColumnFilters = {};
  if (input && typeof input === 'object') for (const [key, item] of Object.entries(input as ColumnFilters)) {
    if (!canFilter(key, notion) || typeof item?.exclude !== 'boolean' || !Array.isArray(item.values) || item.values.some(value => typeof value !== 'string' || value.length > 1000)) continue;
    const values = [...new Set(item.values)];
    if (!item.exclude || values.length) result[key] = { exclude: item.exclude, values };
  }
  return result;
}
function cleanValues(saved: Partial<SheetValues> | undefined, fallback: SheetValues, sortKeys: string[]): SheetValues {
  const values = { ...fallback } as Row;
  for (const [key, value] of Object.entries(saved ?? {})) if (key in values && typeof value === typeof values[key]) values[key] = value;
  if (!sortKeys.includes(values.sort)) values.sort = 'foundDate';
  if (values.dir !== 'asc') values.dir = 'desc';
  return values as SheetValues;
}
export function toParams(values: Row): URLSearchParams { return new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '' && value !== false && value != null).map(([key, value]) => [key, String(value)])); }

/** 서버로 보내는 조회 조건. 조건 추가·엑셀·열 필터가 모두 같은 값을 쓴다. */
export function readFilters({ query, columns, member }: Snapshot, notion: boolean, view: string): Row {
  const { district, roundState, ...rest } = query, [regionCode, districtCode] = district.split('\u001f'), text = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]));
  return { ...text, callStatus: statusValue(query.callStatus), ...(districtCode ? { regionCode, districtCode } : {}), ...(query.roundCode ? { roundState } : {}), callerEmployeeId: notion || view === 'mine' ? member?.id ?? '' : '', ...(Object.keys(columns).length ? { columns: JSON.stringify(columns) } : {}), ...(notion ? { notion: true } : { q: '', rules: '', sortBy: '' }) };
}

interface Options { program: string; notion: boolean; today: string; views: SheetView[]; sortKeys: string[] }
/** 노션 화면은 보기마다 조건을 따로 기억하고 바로 조회한다. 기본 화면은 조회를 눌러야 적용한다. */
export function useSheetQuery({ program, notion, today, views, sortKeys }: Options) {
  const base = notion ? emptyValues : { ...emptyValues, foundFrom: today, foundTo: today };
  const restore = (view: SheetView, reset = false): Snapshot => {
    const all = readViewState<Record<string, Partial<Snapshot> & { sharedRevision?: string | null }>>(program, 'notion-queries-v1', {}), kept = reset ? undefined : all[view.key], saved = view.shared && kept?.sharedRevision !== view.sharedRevision ? view.saved : kept ?? view.saved;
    return { query: cleanValues(saved?.query, emptyValues, sortKeys), columns: cleanColumns(saved?.columns ?? view.columns, notion), member: saved?.member?.id ? saved.member : null };
  };
  const [viewKey, setViewKey] = useState<string>(() => { const saved: string = readViewState<string>(program, 'sheet-active', 'all'); return views.some(view => view.key === saved) || saved === 'mine' && !notion ? saved : 'all'; });
  const [state, setState] = useState(() => {
    if (notion) { const first = restore(views.find(view => view.key === viewKey) ?? views[0]); return { draft: first, applied: first }; }
    const saved = readViewState<Partial<Snapshot>>(program, 'sheet-query', {}), first = { query: cleanValues(saved.query, base, sortKeys), columns: cleanColumns(saved.columns, false), member: saved.member?.id ? saved.member : null };
    return { draft: first, applied: first };
  });
  const latest = useRef({ ...state, viewKey, views });
  latest.current.views = views;
  const remember = useCallback((next: Snapshot, key: string) => {
    if (!notion) return writeViewState(program, 'sheet-query', next);
    writeViewState(program, 'notion-queries-v1', { ...readViewState<Row>(program, 'notion-queries-v1', {}), [key]: { ...next, sharedRevision: latest.current.views.find(view => view.key === key)?.sharedRevision ?? null } });
  }, [program, notion]);
  const put = useCallback((draft: Snapshot, submit: boolean) => {
    const applied = submit ? draft : latest.current.applied;
    latest.current = { ...latest.current, draft, applied };
    remember(draft, latest.current.viewKey);
    setState({ draft, applied });
  }, [remember]);
  const activate = (key: string, reset = false) => {
    latest.current.viewKey = key;
    setViewKey(key); writeViewState(program, 'sheet-active', key);
    if (notion) put(restore(latest.current.views.find(view => view.key === key) ?? latest.current.views[0], reset), true);
  };
  return {
    ...state, viewKey, activate,
    set: (patch: Partial<SheetValues>, submit = notion) => put({ ...latest.current.draft, query: { ...latest.current.draft.query, ...patch } }, submit),
    submit: () => put({ ...latest.current.draft }, true),
    /** 열 필터는 조회 버튼 없이 적용하되, 아직 조회하지 않은 입력까지 함께 보내지 않는다. */
    setColumns: (columns: ColumnFilters) => {
      const { draft, applied } = latest.current, next = { draft: { ...draft, columns }, applied: notion ? { ...draft, columns } : { ...applied, columns } };
      latest.current = { ...latest.current, ...next }; remember(next.draft, latest.current.viewKey); setState(next);
    },
    sortBy: (sort: string, dir: string) => {
      const { draft, applied } = latest.current, patch = { sort, dir, sortBy: '' }, next = { draft: { ...draft, query: { ...draft.query, ...patch } }, applied: { ...applied, query: { ...applied.query, ...patch } } };
      latest.current = { ...latest.current, ...next }; remember(next.draft, latest.current.viewKey); setState(next);
    },
    setMember: (member: Member | null) => { if (!notion) { latest.current.viewKey = member ? 'mine' : 'all'; setViewKey(latest.current.viewKey); writeViewState(program, 'sheet-active', latest.current.viewKey); } put({ ...latest.current.draft, member }, true); },
    reset: () => { if (notion) activate(latest.current.viewKey, true); else { latest.current.viewKey = 'all'; setViewKey('all'); writeViewState(program, 'sheet-active', 'all'); put({ query: base, columns: {}, member: null }, true); } },
  };
}
export type SheetQuery = ReturnType<typeof useSheetQuery>;
