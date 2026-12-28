import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../../api/client';
import { READ_ONLY_CODE, READ_ONLY_MESSAGE } from '../../../api/readonly';
import { Badge, Button, Field, Notice, Select } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import type { Row } from '../../../types/common';
import { AttemptHeading, AttemptInputs, changeAttempt, firstAttempt, readAttempt, type AttemptValue } from '../AttemptForm';
import { stamp, useSheet } from './context';
import { PlainResultSelect, ResultSelect } from './ResultSelect';
import { useRow } from './store';
import { TaskDialog, type SaveResult } from '../distribute/TaskDialog';

export interface AssignmentActions { more: boolean; refresh: (next: boolean) => void }
export interface AttemptTarget { row: Row; code: string; anchor: HTMLElement; assignment?: AssignmentActions }

/** 배분 관리에서는 조회한 차수의 결과만 저장하며 시트의 자동저장 초안과 섞지 않는다. */
export function AttemptDialog({ target, onClose }: { target: AttemptTarget; onClose: () => void }) {
  const { store, base, opts, districtName, results } = useSheet();
  const { row, code, assignment } = target;
  if (!assignment) return <SheetAttemptDialog target={target} onClose={onClose} />;
  const existing: Row | null = row.roundResults?.[code] ?? null;
  const save: SaveResult = (fields, requestId, reset) => {
    const attempt = reset ? { action: 'reset', roundCode: code, revision: row.roundRevisions?.[code] }
      : { action: existing ? 'edit' : 'create', roundCode: code, ...fields,
        ...(existing ? { callingId: existing.id, callingVersion: existing.rowVersion } : { requestId }) };
    return api.post(base + '/items/with-results', { items: [{ id: row.id, rowVersion: row.rowVersion, attempts: [attempt] }] });
  };
  return <TaskDialog item={{ row, task: { roundCode: code, done: !!existing, result: existing } }}
    more={assignment.more} canRecord={opts.canRecordAttempts} canPreview={opts.canRecordAttempts || opts.canExport}
    editing={!!existing} resultOptions={results} {...{ districtName, save, onClose }}
    onSaved={next => {
      onClose();
      void store.load('saved');
      assignment.refresh(next && assignment.more);
    }} />;
}

/** 결과 입력 창. 차수는 누른 위치로 고정한다. 결과 저장을 누르면 이 대상자의 담당과 결과를 함께 저장한다. */
function SheetAttemptDialog({ target: { row, code }, onClose }: { target: AttemptTarget; onClose: () => void }) {
  const { store, notion, narrow, rounds, openHistory } = useSheet(), label = rounds.find(round => round.code === code)?.label || code;
  const [start] = useState(() => {
    const stored: Row | undefined = row.roundResults?.[code], pending = store.draft(row)?.attempts.get(code), previous = pending ? pending.action === 'reset' ? null : pending : stored, fields = firstAttempt(previous, store.callerName(row, code));
    return { stored, pending, previous, fields, first: JSON.stringify(readAttempt(fields, previous)), requestId: pending?.requestId || crypto.randomUUID(), title: `${row.targetName} · ${label} 결과 ${previous ? '수정' : '입력'}` };
  });
  const { stored, pending, previous, title } = start, [value, setValue] = useState(start.fields), [busy, setBusy] = useState<'' | 'save' | 'reset'>(''), [message, setMessage] = useState<ReactNode>(null), [problem, setProblem] = useState(''), [showPrior, setShowPrior] = useState(false);
  const form = useRef<HTMLFormElement>(null), status = useRef<HTMLDivElement>(null), unsaved = useRef(false), change = (patch: Partial<AttemptValue>) => setValue(old => changeAttempt(old, patch));
  unsaved.current = !!busy || JSON.stringify(readAttempt(value, previous)) !== start.first;
  useEffect(() => { store.attemptPending = () => unsaved.current; return () => { store.attemptPending = () => false; }; }, [store]);

  async function persist(reset = false) {
    if (busy) return;
    const attempt: Row = reset ? { action: 'reset', roundCode: code, revision: row.roundRevisions?.[code] }
      : { action: stored ? 'edit' : 'create', roundCode: code, ...readAttempt(value, previous), ...(stored ? { callingId: stored.id, callingVersion: stored.rowVersion } : { requestId: start.requestId }) };
    // 응답을 받지 못한 등록은 보관해 둔 같은 요청 번호와 내용으로만 다시 보낸다.
    if (store.problem(row)?.kind !== 'uncertain' && !store.setAttempt(row, code, attempt)) return;
    setBusy(reset ? 'reset' : 'save'); setMessage(reset ? '이 차수의 결과를 초기화하고 있습니다.' : '콜링 결과를 저장하고 있습니다.');
    let saved = false, reason = '저장하지 못했습니다. 입력 내용은 유지됩니다. 다시 저장해 주세요.';
    try { saved = await store.persist(row); } catch (error) { reason = errorMessage(error); }
    setBusy('');
    if (saved) return onClose();
    const failed = store.problem(row), kind = failed?.kind;
    if (kind && kind !== 'invalid') { setProblem(kind); setMessage(kind === 'uncertain' ? '저장 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도해 주세요.' : (failed?.error as { code?: string } | undefined)?.code === READ_ONLY_CODE ? READ_ONLY_MESSAGE : '저장하지 못했습니다. 창을 닫고 시트에서 최신 상태를 확인해 주세요.'); }
    else setMessage(<Notice kind="error">{reason}</Notice>);
    status.current?.focus({ preventScroll: true });
  }
  function reset() {
    const count = row.roundAttemptCounts?.[code] || 1;
    if (window.confirm(`${label} 결과 ${count}건을 초기화할까요?\n연결된 콜링 관리 기록도 ${count}건 삭제하고 저장합니다. 다른 차수의 결과와 담당 배정은 유지됩니다.`)) void persist(true);
  }
  function submit(event: FormEvent) {
    event.preventDefault(); event.stopPropagation();
    if (busy || problem !== 'uncertain' && !form.current!.reportValidity()) return;
    const { result, caller, date } = readAttempt(value, previous);
    if (!result || !caller || !date) return setMessage('콜링자와 날짜를 확인하고 결과를 선택해 주세요.');
    void persist();
  }
  const disabled = !!busy || !!problem, picker = { autoFocus: true, required: true, label: '콜링 결과', value: value.result, disabled, onChange: (result: string) => change({ result }) };
  const resetButton = stored && <Button look="danger" disabled={disabled} onClick={reset}>{busy === 'reset' ? '초기화 저장 중…' : '이 차수 초기화 저장'}</Button>;
  return <Dialog className="panel calling-sheet-dialog calling-sheet-attempt-dialog" label={title} locked={!!busy} onClose={onClose}><form ref={form} onSubmit={submit} aria-busy={!!busy}><AttemptHeading title={title} />
    <div ref={status} role="status" tabIndex={-1}>{message}</div>
    <AttemptInputs {...{ value, label, disabled }} onChange={change} result={notion ? <Field label="콜링 결과"><ResultSelect {...picker} /></Field> : <Field label="콜링 결과"><PlainResultSelect {...picker} /></Field>} />
    <div className="calling-sheet-attempt-prior">{previous ? <p><strong>이 차수 최근 결과: {previous.result}</strong><small>{stamp(previous)} · {previous.caller}</small></p> : <p className="muted">이 차수에 저장된 결과가 없습니다.</p>}
      {previous && <Button look="small" disabled={disabled} aria-expanded={narrow ? showPrior : undefined} onClick={event => narrow ? setShowPrior(!showPrior) : openHistory(row, event.currentTarget, code)}>{narrow ? '전체 이력 보기' : '이 차수 이력 보기'}</Button>}{notion && resetButton}{showPrior && <div className="calling-sheet-history-inline"><History row={row} /></div>}</div>
    <div className="row calling-sheet-attempt-actions">{!notion && resetButton}{pending && <Button disabled={disabled} onClick={() => { if (store.setAttempt(row, code, null)) onClose(); }}>미저장 입력 되돌리기</Button>}
      {(!problem || problem === 'uncertain') && <button type="submit" className="btn primary" disabled={!!busy}>{busy === 'save' ? '저장 중…' : problem ? '다시 시도' : '결과 저장'}</button>}<Button disabled={!!busy} onClick={onClose}>닫기</Button></div>
  </form></Dialog>;
}

/** 전체 콜링 이력. 저장으로 이력이 바뀌면 다시 읽는다. */
export function History({ row, code = '' }: { row: Row; code?: string }) {
  const { store, base } = useSheet(); useRow(store, row);
  const query = useQuery({ queryKey: ['calling-attempts', base, row.id, JSON.stringify([row.attemptCount, row.roundRevisions])], queryFn: ({ signal }) => api.get<Row[]>(`${base}/items/${row.id}/attempts`, { signal }) });
  if (query.error) return <div className="calling-sheet-attempt-history"><Notice kind="error">{errorMessage(query.error)}</Notice><Button look="small" onClick={() => void query.refetch()}>다시 불러오기</Button></div>;
  if (!query.data) return <div className="calling-sheet-attempt-history" aria-busy="true"><Notice>콜링 이력을 불러오는 중입니다.</Notice></div>;
  const visible = query.data.filter(item => !code || item.roundCode === code);
  return <div className="calling-sheet-attempt-history" role="region" aria-label={row.targetName + ' 콜링 이력'}>{visible.length ? visible.map(item => { const more = item.details, meeting = [more?.meetingDate, more?.meetingTime].filter(Boolean).join(' '), extra = [more?.preferredPlace, more?.schoolWork, more?.mbti].filter(Boolean).join(' · ');
    return <article key={item.id} className="calling-sheet-attempt-entry"><header><Badge>{item.roundLabel}</Badge><strong>{item.result}</strong>{query.data[0].id === item.id && <span className="calling-sheet-attempt-latest">최신</span>}</header><small className="muted">{stamp(item)} · {item.caller}</small>{meeting && <small>만남 {meeting}</small>}{extra && <small>{extra}</small>}{item.notes && <p>{item.notes}</p>}</article>; }) : <p className="muted">저장된 콜링 기록이 없습니다.</p>}</div>;
}
export function HistoryDialog({ row, code: first = '', anchor, onClose }: { row: Row; code?: string; anchor: HTMLElement; onClose: () => void }) {
  const { rounds, notion } = useSheet(), [code, setCode] = useState(first);
  return <Dialog anchor={notion ? anchor : null} preferSide backdropClose={notion} className="panel calling-sheet-dialog calling-sheet-attempt-dialog calling-history-dialog" label={row.targetName + ' · 콜링 이력'} onClose={onClose}><h3>{row.targetName} · 콜링 이력</h3><p className="muted">최근 날짜·시간 순입니다. 같은 차수의 여러 기록도 함께 보관합니다.</p>
    <Field label="차수별 보기"><Select aria-label="이력 차수" value={code} onValue={setCode} options={[['', '전체 차수'], ...rounds.map(round => [round.code, round.label] as const)]} /></Field><History row={row} code={code} /><Button onClick={onClose}>닫기</Button></Dialog>;
}
export function HistoryToggle({ row }: { row: Row }) {
  const { store } = useSheet(), [open, setOpen] = useState(false); useRow(store, row);
  return <details className="calling-sheet-history-inline" onToggle={event => setOpen(event.currentTarget.open)}><summary>전체 콜링 이력 {row.attemptCount || 0}건</summary>{open && <History row={row} />}</details>;
}
export function HistoryButton({ row }: { row: Row }) {
  const { store, openHistory } = useSheet(), count = row.attemptCount || 0; useRow(store, row);
  return <button type="button" className="notion-result-history" title={`전체 콜링 이력 ${count}건`} aria-label={`${row.targetName} 콜링 이력 ${count}건`} onClick={event => openHistory(row, event.currentTarget)}><Icon name="clock" /><span>이력</span><span className="notion-history-count">{count}</span></button>;
}
export function ResultCell({ row }: { row: Row }) {
  const { store, narrow, notion, opts, openHistory } = useSheet(), [choice, setChoice] = useState<string | null>(null); useRow(store, row);
  // 고른 값은 저장이 끝날 때까지만 겹쳐 보이고, 실패하면 저장된 값으로 돌아간다.
  const pick = async (next: string) => { if (next === (row.callResult || '')) return; setChoice(next); await store.saveResult(row, next); setChoice(null); };
  const latest = row.latestAttempt, manual = latest && (row.callResult || '') !== (latest.result || ''), detail = manual ? '직접 입력 결과' : latest ? `${latest.roundLabel} · ${stamp(latest)}` : row.callResult ? '기존 결과 · 차수 이력 없음' : '';
  return <div className="calling-sheet-latest-result" title={[row.callResult || '결과 미입력', detail].filter(Boolean).join(' · ')}>{notion || !opts.canWrite || row.deleted ? <strong>{row.callResult || '결과 미입력'}</strong> : <PlainResultSelect className="calling-sheet-inline-input" label={row.targetName + ' 콜링 결과'} value={choice ?? (row.callResult || '')} disabled={store.saving} onChange={next => void pick(next)} />}{detail && <small className="muted">{detail}</small>}<Button look="small" className="calling-sheet-history-button" onClick={event => openHistory(row, event.currentTarget)}>{narrow ? '전체 이력' : '이력'} {row.attemptCount || 0}건</Button></div>;
}
