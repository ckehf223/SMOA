import { flattenNoteInput, inlineSheetNotes } from '@legacy/calling-sheet-state.js';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog } from '../../../components/ui/Dialog';
import { toast } from '../../../components/ui/toast';
import type { Row } from '../../../types/common';
import { displayPhone, roundHeading, statuses, statusLabel, useSheet } from './context';
import { notionFields, NotionField, RoundCell } from './Fields';
import { PlainResultSelect, ResultSelect, Tag } from './ResultSelect';
import { newSheetPayload } from './newSheet';
import { SaveStatus } from './SaveStatus';

interface Opened { row: Row; anchor: HTMLElement; onClose: () => void; deletion?: ReactNode }
export function DetailDialog({ row, onClose, deletion }: Omit<Opened, 'anchor'>) {
  const { base, rounds, opts, store, districtName, openHistory } = useSheet(), [editing, setEditing] = useState(false);
  const query = useQuery({ queryKey: ['calling-sheet-item', base, row.id, String(row.rowVersion)], gcTime: 0, queryFn: async ({ signal }) => { const item = await api.get<Row>(`${base}/items/${row.id}${row.deleted ? '?includeDeleted=true' : ''}`, { signal }); return { ...item, roundResults: row.roundResults, roundRevisions: row.roundRevisions, roundMigrated: row.roundMigrated, roundAttemptCounts: row.roundAttemptCounts, latestAttempt: row.latestAttempt, attemptCount: row.attemptCount, consultTopic: item.consultTopic || row.consultTopic } as Row; } });
  const item = query.data;
  if (editing && item) return <EditDialog item={item} onClose={onClose} />;
  const details: [string, unknown][] = item ? [...opts.fields.filter(({ key }: Row) => key !== 'regionCode' && key !== 'districtCode').map(({ key, label }: Row): [string, unknown] => [label, key === 'callStatus' ? statusLabel(item[key]) : item[key]]), ['비고', item.applicationRemarks ?? row.applicationRemarks], ['구역', districtName(item)], ['연락처', displayPhone(row)], ['등록일', item.createdAt], ['수정일', item.updatedAt]] : [], old = item?.rounds.filter((round: Row) => !rounds.some(option => option.code === round.code)) ?? [];
  return <Dialog className="panel calling-sheet-dialog calling-sheet-editor" label={row.targetName + ' 상세'} onClose={onClose}><h3>{row.targetName} 상세</h3>{query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : !item ? <Notice>상세 정보를 불러오는 중입니다.</Notice> : <><dl className="grid2">{details.map(([label, value]) => <div key={label}><dt className="field-label">{label}</dt><dd>{value == null || value === '' ? '—' : String(value)}</dd></div>)}</dl>
    <div className="calling-sheet-card-rounds">{rounds.map(round => <div key={round.code}><span className="field-label">{roundHeading(round)}</span><RoundCell row={row} round={round} /></div>)}</div>{old.length > 0 && <table className="data"><thead><tr><th>이전 회차</th><th>콜링자</th></tr></thead><tbody>{old.map((round: Row) => <tr key={round.code}><td>{round.label || round.code}</td><td>{round.callerName}</td></tr>)}</tbody></table>}<Button onClick={event => openHistory(row, event.currentTarget)}>전체 콜링 이력 보기</Button></>}
    <div className="row">{item && opts.canWrite && !item.deleted && <Button look="primary" onClick={() => { if (store.draft(row)) toast('이 행의 표 변경을 먼저 저장하세요.', 'warn'); else setEditing(true); }}>상세 수정</Button>}{item && deletion}<Button onClick={onClose}>닫기</Button></div></Dialog>;
}
/** 서버 저장이 끝난 뒤에만 닫는다. 실패하면 입력을 그대로 둔다. */
function SheetForm({ title, anchor, send, onClose, children }: { title: string; anchor?: HTMLElement | null; send: () => Promise<unknown>; onClose: () => void; children: ReactNode }) {
  const { store } = useSheet(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError('');
    try { await send(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); return; }
    toast('콜링시트를 저장했습니다.', 'success'); onClose(); void store.load('saved');
  }
  return <Dialog anchor={anchor} preferSide className="panel calling-sheet-dialog calling-sheet-editor" label={title} locked={busy} onClose={onClose}><h3 tabIndex={-1} data-autofocus>{title}</h3><form aria-busy={busy} onSubmit={event => void save(event)}><div role="status" tabIndex={-1}>{error && <Notice kind="error">{error}</Notice>}</div><fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}><div className="grid2">{children}</div></fieldset><div className="row"><button type="submit" className="btn primary" disabled={busy}>{busy ? '저장 중…' : '저장'}</button><Button disabled={busy} onClick={onClose}>취소</Button></div></form></Dialog>;
}
const NotesInput = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => <textarea className="calling-sheet-notes-input" rows={2} maxLength={2000} value={value} onChange={event => { if (!(event.nativeEvent as InputEvent).isComposing) flattenNoteInput({ isComposing: false, currentTarget: event.currentTarget } as never); onChange(event.currentTarget.value); }} />;
function EditDialog({ item, onClose }: { item: Row; onClose: () => void }) {
  const { base } = useSheet(), [first] = useState(() => ({ callResult: item.callResult || '', notes: inlineSheetNotes(item.notes), manpikConfirmedAt: String(item.manpikConfirmedAt || '').slice(0, 10), manpikInfo: item.manpikInfo || '' })), [value, setValue] = useState(first), set = (patch: Partial<typeof first>) => setValue({ ...value, ...patch });
  async function send() {
    const patch: Row = { rowVersion: item.rowVersion };
    for (const key of Object.keys(first) as (keyof typeof first)[]) if (value[key] !== first[key]) patch[key] = key === 'manpikConfirmedAt' ? value[key] ? value[key] + 'T00:00:00' : null : value[key];
    await api.write('PATCH', `${base}/items/${item.id}`, patch);
  }
  return <SheetForm title={item.targetName + ' 상세 수정'} send={send} onClose={onClose}><Field label="콜링 결과 직접 입력" hint="구역자체콜링 등 일반 결과를 선택합니다."><PlainResultSelect label="콜링 결과 직접 입력" value={value.callResult} onChange={callResult => set({ callResult })} /></Field>
    <div className="field calling-sheet-remarks"><span className="field-label">비고</span><div>{item.applicationRemarks || '—'}</div></div><Field label="콜링 특이사항"><NotesInput value={value.notes} onChange={notes => set({ notes })} /></Field><Field label="만픽 확정 날짜"><DateInput label="만픽 확정 날짜" value={value.manpikConfirmedAt} onChange={manpikConfirmedAt => set({ manpikConfirmedAt })} /></Field><Field label="만픽 정보"><input type="text" maxLength={1000} value={value.manpikInfo} onChange={event => set({ manpikInfo: event.target.value })} /></Field></SheetForm>;
}
export function NotionDetails({ row, anchor, onClose, deletion }: Opened) {
  const { rounds } = useSheet(), field = (key: string, label: string) => <div key={key} className="field"><span className="field-label">{label}</span><NotionField row={row} field={key} /></div>;
  return <Dialog anchor={anchor} preferSide className="panel calling-sheet-dialog calling-sheet-editor" label={row.targetName + ' · 모든 속성'} onClose={onClose}><h3>{row.targetName} · 모든 속성</h3><form className="notion-all-fields" onSubmit={event => { event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}><div className="notion-all-fields-grid">{field('foundDate', '찾기일')}{field('callStatus', '콜링 상태')}{notionFields.map(([key, label]) => field(key, label))}{rounds.map(round => <div key={round.code} className="field"><span className="field-label">{roundHeading(round)}</span><RoundCell row={row} round={round} /></div>)}</div>
    <div className="notion-cell-footer"><SaveStatus />{deletion}<Button onClick={onClose}>닫기</Button></div></form></Dialog>;
}
export function NewDialog({ anchor, copy, onClose }: { anchor: HTMLElement; copy: Row | null; onClose: () => void }) {
  const { base, notion, opts, districts } = useSheet(), [value, setValue] = useState({ targetName: '', district: '', callStatus: 'NEW', callResult: '', phone: '', introducerName: '', foundDate: '', ageText: '', residence: '', sexCode: '', preferredPlace: '', consultTopic: '', manpikConfirmedAt: '', manpikInfo: '', notes: '', ...(copy && { ...copy, district: copy.regionCode && copy.districtCode ? [copy.regionCode,copy.districtCode].join('\u001f') : '', manpikConfirmedAt: String(copy.manpikConfirmedAt ?? '').slice(0,10) }) });
  type Key = keyof typeof value;
  const set = (key: Key) => (next: string) => setValue(previous => ({ ...previous, [key]: next })), text = (key: Key, label: string, maxLength: number, rest: Row = {}) => <Field label={label}><input type="text" maxLength={maxLength} value={value[key]} {...rest} onChange={event => set(key)(event.target.value)} /></Field>, day = (key: Key, label: string) => <Field label={label}><DateInput label={label} value={value[key]} onChange={set(key)} /></Field>, option = (key: Key, label: string) => <Field label={label}><ResultSelect field={key} label={label} value={value[key]} onChange={set(key)} /></Field>;
  function send() {
    return api.write('POST', base + '/items', newSheetPayload(value, notion));
  }
  return <SheetForm title={copy ? '콜링시트 복제' : '콜링시트 신규 등록'} anchor={notion ? anchor : null} send={send} onClose={onClose}>
    {copy && <Notice>저장하면 새 시트가 생성됩니다. 신청 연결과 배정, 통화 이력은 복제하지 않습니다.</Notice>}
    {text('targetName', '대상자명', 100, { required: true })}<Field label="구역"><Select required={!opts.unassignedAllowed} value={value.district} onValue={set('district')} options={[['', opts.unassignedAllowed ? '미지정' : '구역 선택'], ...districts]} /></Field>
    {notion ? <><Field label="콜링 상태"><span title="담당자 배정과 통화 결과에 따라 자동으로 변경됩니다."><Tag text="0차" /></span></Field>{option('callResult', '콜링 결과')}</> : <Field label="콜링 상태"><Select value={value.callStatus} onValue={set('callStatus')} options={statuses} /></Field>}<Field label="연락처" hint={opts.contactKeyAvailable ? undefined : '암호화 키를 사용할 수 없습니다.'}><input type="tel" maxLength={40} autoComplete="off" disabled={!opts.contactKeyAvailable} value={value.phone} onChange={event => set('phone')(event.target.value)} /></Field>
    {text('introducerName', '인도자', 100)}{day('foundDate', '찾기일')}{text('ageText', '나이', 60, { placeholder: '예: 21' })}{text('residence', '거주지', 200, { placeholder: '예: 잠실' })}{notion && <>{option('sexCode', '성별')}{option('preferredPlace', '선호 장소')}</>}{notion ? option('consultTopic', '컨설팅 주제') : text('consultTopic', '컨설팅 주제', 200)}{day('manpikConfirmedAt', '만픽 확정 날짜')}
    {notion ? <Field label="만픽 정보"><textarea rows={3} maxLength={1000} className="notion-cell-textarea" value={value.manpikInfo} onChange={event => set('manpikInfo')(event.target.value)} /></Field> : text('manpikInfo', '만픽 정보', 1000)}<Field label="콜링 특이사항"><NotesInput value={value.notes} onChange={set('notes')} /></Field></SheetForm>;
}
