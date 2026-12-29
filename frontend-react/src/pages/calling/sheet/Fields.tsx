import { DUPLICATE_ASSIGNMENT_MESSAGE, ROUND_CODES, roundDone } from '@legacy/calling-distribute-model.js';
import { notionColor } from '@legacy/calling-notion-views.js';
import { flattenNoteInput, inlineSheetNotes, notionCallingStatus } from '@legacy/calling-sheet-state.js';
import { useLayoutEffect, useRef, useState, type ChangeEvent, type CompositionEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Button, Field, Select } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import { MemberPicker } from '../../../components/ui/MemberPicker';
import type { Row } from '../../../types/common';
import { displayPhone, districtPair, stamp, useSheet, type SheetContext } from './context';
import { optionColor, ResultSelect, Tag } from './ResultSelect';
import { useRow } from './store';

export const notionFields: readonly (readonly [string, string, number?])[] = [['targetName', '대상자', 100], ['phone', '연락처', 40], ['introducerName', '인도자', 100], ['district', '구역'], ['sexCode', '성별', 20], ['ageText', '나이', 60], ['residence', '거주지', 200], ['preferredPlace', '선호 장소', 200], ['consultTopic', '컨설팅 주제', 200], ['callResult', '콜링 결과', 100], ['manpikConfirmedAt', '만픽 확정 날짜'], ['manpikInfo', '만픽 정보', 1000], ['notes', '특이사항', 2000]];
const labels = new Map(notionFields.map(([key, label]) => [key, label])), limits = new Map(notionFields.map(([key, , max]) => [key, max]));
const picked = new Set(['callResult', 'sexCode', 'preferredPlace', 'consultTopic']), own = (value: object | undefined, key: string) => Object.hasOwn(value ?? {}, key), text = (value: unknown) => value == null ? '' : String(value);

/** 저장된 값에 미저장 입력을 겹친 값. */
export function fieldValue({ store }: SheetContext, row: Row, key: string): string {
  const fields = store.draft(row)?.fields, raw = own(fields, key) ? fields![key] : row[key];
  if (key === 'callStatus') return notionCallingStatus(row, store.draft(row) as never);
  if (key === 'district') return districtPair({ ...row, ...fields });
  return key === 'notes' ? inlineSheetNotes(raw) : key === 'manpikConfirmedAt' ? text(raw).slice(0, 10) : text(raw);
}
export function fieldText(ctx: SheetContext, row: Row, key: string): string {
  const value = fieldValue(ctx, row, key);
  return key === 'district' ? ctx.districts.find(([id]) => id === value)?.[1] || value.replace('\u001f', ' · ') : key === 'phone' && !own(ctx.store.draft(row)?.fields, 'phone') && !row.phone && row.phoneLast4 ? displayPhone(row) : value;
}
export const displayRow = (ctx: SheetContext, row: Row): Row => ({ ...row, ...ctx.store.draft(row)?.fields });
const canEdit = ({ opts }: SheetContext, row: Row, key: string) => opts.canWrite && !row.deleted && (key !== 'phone' || opts.contactKeyAvailable !== false);

type Control = HTMLInputElement | HTMLTextAreaElement;
const nativeGrow = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
/** 글자 입력. 한글 조합 중에는 보내지 않고, 저장이 끝나도 입력 중인 글자를 바꾸지 않는다. */
function useTyping(row: Row, key: string) {
  const { store } = useSheet(), [typed, setTyped] = useState<string | null>(null), run = useRef({ dirty: false, composing: false, late: false }).current;
  const put = (value: string, mode: string) => { run.dirty = true; if (store.setField(row, key, value, mode)) setTyped(value); };
  const flush = () => {
    if (run.composing) { run.late = true; return; }
    setTyped(null);
    if (!run.dirty) return;
    run.dirty = false;
    const draft = store.draft(row);
    if (own(draft?.fields, key)) store.changed(row, draft!, { mode: 'now', keys: [key] });
  };
  return { typed, setTyped, flush, props: {
    onChange: (event: ChangeEvent<Control>) => {
      const composing = run.composing || (event.nativeEvent as InputEvent).isComposing;
      if (key === 'notes' && !composing) flattenNoteInput({ isComposing: false, currentTarget: event.currentTarget } as never);
      put(event.currentTarget.value, composing ? 'hold' : 'debounce');
    },
    onCompositionStart: () => { run.composing = true; },
    onCompositionEnd: (event: CompositionEvent<Control>) => { run.composing = false; put(event.currentTarget.value, 'debounce'); if (run.late) { run.late = false; flush(); } },
  } };
}
function NotionText({ row, field, area }: { row: Row; field: string; area?: boolean }) {
  const ctx = useSheet(), typing = useTyping(row, field), node = useRef<HTMLTextAreaElement>(null), value = typing.typed ?? fieldValue(ctx, row, field), note = field === 'notes';
  useLayoutEffect(() => { if (nativeGrow || !node.current) return; node.current.style.height = 'auto'; node.current.style.height = node.current.scrollHeight + 'px'; }, [value]);
  const keys = (event: KeyboardEvent<Control>) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey || !area)) { event.preventDefault(); typing.flush(); } };
  const shared = { value, 'aria-label': `${fieldValue(ctx, row, 'targetName')} ${labels.get(field)}`, maxLength: note ? inlineSheetNotes(row.notes).length + limits.get(field)! : limits.get(field), autoComplete: 'off', onBlur: typing.flush, onKeyDown: keys, ...typing.props };
  return area ? <textarea ref={node} rows={1} title={note ? undefined : value} placeholder={note ? '특이사항 입력' : undefined} className={'notion-cell-textarea' + (note ? ' notion-note-edit' : '')} {...shared} /> : <input type={field === 'phone' ? 'tel' : 'text'} required={field === 'targetName'} {...shared} />;
}
function Notes({ row }: { row: Row }) {
  const ctx = useSheet(), source = inlineSheetNotes(row.applicationRemarks).trim(), memo = fieldValue(ctx, row, 'notes'), remarks = source === memo.trim() ? '' : source, editable = canEdit(ctx, row, 'notes'), shown = editable ? remarks : [remarks, memo].filter(Boolean).join('  ');
  return <div className="notion-notes">{shown && <div className="notion-original-notes" title={shown}>{shown}</div>}{editable && <NotionText row={row} field="notes" area />}</div>;
}

/** 노션 시트의 속성 하나. 표에서는 눌러서 고치고, 모든 속성 창과 모바일에서는 바로 입력한다. */
export function NotionField({ row, field, gridCell }: { row: Row; field: string; gridCell?: boolean }) {
  const ctx = useSheet(), { store, opts, districts } = ctx, [anchor, setAnchor] = useState<HTMLElement | null>(null); useRow(store, row);
  if (field === 'foundDate') return row.foundDate ? <time dateTime={row.foundDate} title={row.foundDate}>{gridCell && row.foundDate.startsWith(String(opts.today).slice(0, 4)) ? `${Number(row.foundDate.slice(5, 7))}월 ${Number(row.foundDate.slice(8, 10))}` : row.foundDate}</time> : null;
  const value = fieldValue(ctx, row, field), shown = fieldText(ctx, row, field), label = labels.get(field) ?? '콜링 상태';
  if (field === 'callStatus') return <span className={'notion-cell-readonly calling-notion-tag ' + notionColor(value)} title="담당자가 배정됐거나 통화 결과가 있는 가장 높은 차수입니다.">{value}</span>;
  if (field === 'notes') return <Notes row={row} />;
  if (!canEdit(ctx, row, field)) return picked.has(field) && shown ? <Tag text={shown} color={optionColor(opts, field, shown)} /> : <span className="notion-cell-readonly" title={field === 'phone' && opts.contactKeyAvailable === false ? '연락처 암호화 설정을 확인한 뒤 수정할 수 있습니다.' : shown}>{shown}</span>;
  if (picked.has(field)) return <ResultSelect {...{ field, value, gridCell }} label={`${fieldValue(ctx, row, 'targetName')} ${label}`} onChange={next => store.setField(row, field, next)} />;
  if (field === 'manpikInfo') return <NotionText row={row} field={field} area />;
  if (!gridCell) return field === 'district' ? <Select aria-label={row.targetName + ' 구역'} required={!opts.unassignedAllowed} value={value} options={districtOptions(ctx, value, shown)} onValue={next => { if (next || opts.unassignedAllowed) store.setField(row, field, next); }} />
    : field === 'manpikConfirmedAt' ? <DateInput label={row.targetName + ' ' + label} value={value} onChange={next => store.setField(row, field, next)} /> : <NotionText row={row} field={field} />;
  return <><button type="button" className="notion-cell-edit" title={shown} aria-label={`${fieldValue(ctx, row, 'targetName')} ${label} 수정`} onClick={event => setAnchor(event.currentTarget)}>{field === 'targetName' && <Icon name="file" />}<span className="notion-cell-value">{shown || '비어 있음'}</span></button>
    {anchor && <CellEditor {...{ row, field, anchor, districts }} onClose={() => setAnchor(null)} />}</>;
}
const districtOptions = ({ opts, districts }: SheetContext, value: string, shown: string) => [['', opts.unassignedAllowed ? '미지정' : '구역 선택'] as const, ...districts, ...(value && !districts.some(([id]) => id === value) ? [[value, shown] as const] : [])];
function CellEditor({ row, field, anchor, onClose }: { row: Row; field: string; anchor: HTMLElement; onClose: () => void }) {
  const ctx = useSheet(), { store, openDetails } = ctx, typing = useTyping(row, field), [initial] = useState(() => fieldValue(ctx, row, field)), [clean] = useState(() => !own(store.draft(row)?.fields, field)), choice = field === 'district' || field === 'manpikConfirmedAt', label = labels.get(field)!;
  const cancelable = !choice && clean && !store.autosave?.pendingField(row, field) && text(row[field]) === initial;
  const finish = () => { if (!choice) typing.flush(); onClose(); }, commit = (next: string) => { if (next === initial || store.setField(row, field, next)) onClose(); };
  const submit = (event: FormEvent) => { event.preventDefault(); event.stopPropagation(); finish(); };
  return <Dialog anchor={anchor} backdropClose className="notion-popup notion-cell-popup" label={label + ' 수정'} onClose={finish}><form className="notion-cell-form" onSubmit={submit}><Field label={label} hint={field === 'phone' ? '수정할 연락처 한 개를 입력하세요.' : undefined}>
    {field === 'district' ? <Select data-autofocus="" aria-label={row.targetName + ' 구역'} value={initial} options={districtOptions(ctx, initial, fieldText(ctx, row, field))} onValue={next => { if (next || ctx.opts.unassignedAllowed) commit(next); }} />
      : field === 'manpikConfirmedAt' ? <DateInput label={row.targetName + ' ' + label} value={initial} onChange={commit} />
        : <input data-autofocus="" type={field === 'phone' ? 'tel' : 'text'} maxLength={limits.get(field)} autoComplete="off" required={field === 'targetName'} aria-label={row.targetName + ' ' + label} value={typing.typed ?? fieldValue(ctx, row, field)} {...typing.props} />}</Field>
    <div className="notion-cell-footer"><Button look="small" onClick={() => { finish(); openDetails(row, anchor); }}>모든 속성</Button>{field === 'phone' && <Button look="small" onClick={() => { if (store.setField(row, field, '')) onClose(); }}>연락처 지우기</Button>}
      <Button look="small" onClick={() => { if (!cancelable) return finish(); if (typing.typed !== null && typing.typed !== initial) store.setField(row, field, initial); onClose(); }}>{cancelable ? '취소' : '닫기'}</Button></div></form></Dialog>;
}

/** 기본 시트의 바로 입력 칸. 상단 저장을 누를 때까지 초안으로 둔다. */
export function SheetInput({ row, field, label, max }: { row: Row; field: 'notes' | 'manpikInfo' | 'manpikConfirmedAt'; label: string; max?: number }) {
  const ctx = useSheet(), { store, opts } = ctx; useRow(store, row);
  const value = fieldValue(ctx, row, field), name = `${row.targetName} ${label}`;
  if (!opts.canWrite || row.deleted) return value || <span className="muted">—</span>;
  if (field === 'manpikConfirmedAt') return <DateInput label={name} value={value} disabled={store.saving} onChange={next => store.setField(row, field, next)} />;
  if (field === 'manpikInfo') return <input type="text" className="calling-sheet-inline-input" maxLength={max} autoComplete="off" aria-label={name} value={value} onChange={event => store.setField(row, field, event.target.value)} />;
  return <textarea rows={2} className="calling-sheet-notes-input calling-sheet-inline-input" maxLength={max} aria-label={name} value={value} onChange={event => { if (!(event.nativeEvent as InputEvent).isComposing) flattenNoteInput({ isComposing: false, currentTarget: event.currentTarget } as never); store.setField(row, field, event.currentTarget.value); }} />;
}
export function PhoneCell({ row }: { row: Row }) {
  return row.phone ? <span className="calling-sheet-phone-list">{String(row.phone).split(' / ').map(phone => <span key={phone} className="calling-sheet-phone">{phone}</span>)}</span> : displayPhone(row) ? <span className="calling-sheet-phone-unavailable">{displayPhone(row)}</span> : null;
}

export function callerLock(row: Row, code: string) {
  if (!ROUND_CODES.includes(code)) return '';
  if (row.assignmentDuplicate) return DUPLICATE_ASSIGNMENT_MESSAGE;
  return roundDone(row, code) ? '완료한 차수의 담당자는 변경할 수 없습니다.' : '';
}

export function AssignButton({ row, round, className = '' }: { row: Row; round: Row; className?: string }) {
  const { store, opts, members, recent, base, notion, districtName } = useSheet(), [anchor, setAnchor] = useState<HTMLElement | null>(null); useRow(store, row);
  const { code, label } = round, name = store.callerName(row, code), current = store.round(row, code), selected = current?.callerEmployeeId || (name ? 'existing' : '');
  if (!opts.canWrite || row.deleted) return <span className={name ? className : 'muted ' + className}>{name || '미배정'}</span>;
  const reason = callerLock(row, code);
  if (reason) return <span className={name ? className : 'muted ' + className} title={reason}>{name || (row.assignmentDuplicate ? '—' : '미배정')}</span>;
  return <><Button look="small" className={className} data-calling-round={code} title={name || '담당자 선택'} aria-label={`${row.targetName} ${label} 콜링자${!notion && name ? ' · ' + name : ''}`} disabled={store.saving} onClick={event => setAnchor(event.currentTarget)}>{name || '담당'}</Button>
    {anchor && <MemberPicker compact anchor={notion ? anchor : null} title={`${row.targetName} · ${label} 콜링자 선택`} selected={selected} recentIds={recent} emptyLabel="미배정" queryKey={['calling-members', base]} load={members}
      current={selected ? { id: selected, name, group: districtName(row), detail: '현재 담당자' } : undefined} onSelect={member => store.assign(row, code, member)} onClose={() => setAnchor(null)} />}</>;
}
export function RoundCell({ row, round }: { row: Row; round: Row }) {
  const { store, opts, openAttempt, openHistory } = useSheet(), { code, label } = round; useRow(store, row);
  const pending = store.draft(row)?.attempts.get(code), saved = row.roundResults?.[code], previous = row.roundBeforeMerge?.[code];
  const moved = !saved && row.roundMigrated?.[code] ? row.roundMigrated[code] + (previous ? ' (확정)' : ' (노션)') : '';
  const movedTitle = previous ? '통합 전 ' + previous : '노션에서 옮긴 결과(통화 기록 없음)';
  const canRecord = opts.canRecordAttempts && !row.deleted
    && (!!store.callerName(row, code).trim() || !callerLock(row, code));
  const title = pending ? store.autosave ? '미저장 · 결과 입력 창에서 다시 저장해 주세요.' : '미저장 · 저장을 누르면 반영됩니다.' : saved ? `${saved.result} · ${stamp(saved)} · ${saved.caller}` : moved ? movedTitle : '이 차수 결과 입력';
  return <div className="calling-sheet-round-result"><AssignButton row={row} round={round} className="calling-sheet-round-owner" />{canRecord || saved ? <Button look="small" className={'calling-sheet-round-outcome' + (pending ? ' calling-sheet-outcome-pending' : '')} title={title} aria-label={`${row.targetName} ${label} ${canRecord ? '결과 입력' : '결과 이력'}${pending ? ' · 미저장' : saved ? ': ' + saved.result : ''}`}
    onClick={event => canRecord ? openAttempt(row, code, event.currentTarget) : openHistory(row, event.currentTarget)}>{pending ? pending.action === 'reset' ? '초기화 예정' : pending.result + ' · 미저장' : saved?.result || moved || '결과 입력'}</Button> : <span className="muted" title={moved ? movedTitle : undefined}>{moved || '결과 미입력'}</span>}</div>;
}
