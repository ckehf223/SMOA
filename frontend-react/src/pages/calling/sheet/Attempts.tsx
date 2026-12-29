import { ROUND_CODES } from '@legacy/calling-distribute-model.js';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../../api/client';
import { READ_ONLY_CODE, READ_ONLY_MESSAGE } from '../../../api/readonly';
import { Button, Field, Notice } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import type { Row } from '../../../types/common';
import { AttemptHeading, AttemptInputs, changeAttempt, firstAttempt, readAttempt, type AttemptValue } from '../AttemptForm';
import { stamp, useSheet } from './context';
import { ResultTag } from './ResultColors';
import { PlainResultSelect, ResultSelect } from './ResultSelect';
import { useRow } from './store';
import { TaskDialog, type SaveResult } from '../distribute/TaskDialog';
import { HistoryPopup } from '../HistoryPopup';
import './attempt-history.css';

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
      {(previous || historyCount(row) > 0) && <Button look="small" disabled={disabled} aria-expanded={narrow ? showPrior : undefined} onClick={event => narrow ? setShowPrior(!showPrior) : openHistory(row, event.currentTarget)}>전체 이력 보기</Button>}{notion && resetButton}{showPrior && <div className="calling-sheet-history-inline"><History row={row} /></div>}</div>
    <div className="row calling-sheet-attempt-actions">{!notion && resetButton}{pending && <Button disabled={disabled} onClick={() => { if (store.setAttempt(row, code, null)) onClose(); }}>미저장 입력 되돌리기</Button>}
      {(!problem || problem === 'uncertain') && <button type="submit" className="btn primary" disabled={!!busy}>{busy === 'save' ? '저장 중…' : problem ? '다시 시도' : '결과 저장'}</button>}<Button disabled={!!busy} onClick={onClose}>닫기</Button></div>
  </form></Dialog>;
}

const migratedCodes = (row: Row) => ROUND_CODES.filter(code => row.roundMigrated?.[code]?.trim());
// 이력 버튼의 표시 건수만 합산한다. 실제 통화 횟수와 버전은 그대로 둔다.
function historyCount(row: Row) {
  return Number(row.attemptCount || 0) + migratedCodes(row).filter(code =>
    !row.roundResults?.[code] && !row.roundRevisions?.[code] && !row.roundAttemptCounts?.[code]).length;
}

/** 시트에 숨긴 차수도 포함한다. 차수 안에서는 서버가 보낸 최신순을 유지한다. */
function byRound(attempts: Row[], row: Row) {
  const groups = new Map<string, Row[]>();
  for (const item of attempts) {
    const code = String(item.roundCode ?? item.roundLabel ?? '');
    const group = groups.get(code);
    if (group) group.push(item);
    else groups.set(code, [item]);
  }
  for (const code of migratedCodes(row)) if (!groups.has(code)) groups.set(code, []);
  const order = (code: string) => code === '001' ? -1 : /^\d+$/.test(code) ? Number(code) : Number.MAX_SAFE_INTEGER;
  return [...groups].sort(([a], [b]) => order(a) - order(b));
}

function AttemptRecord({ item, latest }: { item: Row; latest: boolean }) {
  const more = item.details, meeting = [more?.meetingDate, more?.meetingTime].filter(Boolean).join(' ');
  const extra = [meeting && '만남 ' + meeting, more?.preferredPlace, more?.schoolWork, more?.mbti].filter(Boolean).join(' · ');
  return <article className="calling-history-record">
    <header>
      <ResultTag value={item.result} />
      {latest && <span className="calling-history-latest">최신</span>}
      <span>{item.caller}</span>
      <small>{[item.date, item.time].filter(Boolean).join(' ')}</small>
    </header>
    {extra && <div>{extra}</div>}
    {item.notes && <p>{item.notes}</p>}
  </article>;
}

export function History({ row }: { row: Row }) {
  const { store, base } = useSheet(); useRow(store, row);
  const query = useQuery({ queryKey: ['calling-attempts', base, row.id, JSON.stringify([row.attemptCount, row.roundRevisions])], gcTime: 0, refetchOnMount: 'always', queryFn: ({ signal }) => api.get<Row[]>(`${base}/items/${row.id}/attempts`, { signal }) });
  if (query.error) return <div className="calling-sheet-attempt-history"><Notice kind="error">{errorMessage(query.error)}</Notice><Button look="small" onClick={() => void query.refetch()}>다시 불러오기</Button></div>;
  if (!query.data) return <div className="calling-sheet-attempt-history" aria-busy="true"><Notice>콜링 이력을 불러오는 중입니다.</Notice></div>;
  const attempts = query.data, groups = byRound(attempts, row);
  return <div className="calling-sheet-attempt-history calling-history-list" role="region" aria-label={row.targetName + ' 콜링 이력'}>
    {groups.length ? groups.map(([code, calls]) => <section className="calling-history-round" key={code}>
      <h4>{calls[0]?.roundLabel || (ROUND_CODES.includes(code) ? code + '차' : code || '기타')}</h4>
      <div>{calls.length ? calls.map(item => <AttemptRecord key={item.id} item={item} latest={item === attempts[0]} />) :
        <article className="calling-history-record"><header><ResultTag value={row.roundMigrated[code]} />
          <small>{row.roundBeforeMerge?.[code] ? '통합 전 ' + row.roundBeforeMerge[code] : '노션 이관'}</small>
        </header></article>}</div>
    </section>) : <p className="muted">저장된 콜링 기록이 없습니다.</p>}
  </div>;
}
export function HistoryDialog({ row, anchor, onClose }: { row: Row; anchor: HTMLElement; onClose: () => void }) {
  return <HistoryPopup anchor={anchor} title={row.targetName + ' · 콜링 이력'} onClose={onClose}>
    <History row={row} />
  </HistoryPopup>;
}
export function HistoryToggle({ row }: { row: Row }) {
  const { store } = useSheet(), [open, setOpen] = useState(false); useRow(store, row);
  return <details className="calling-sheet-history-inline" onToggle={event => setOpen(event.currentTarget.open)}><summary>전체 콜링 이력 {historyCount(row)}건</summary>{open && <History row={row} />}</details>;
}
export function HistoryButton({ row }: { row: Row }) {
  const { store, openHistory } = useSheet(), count = historyCount(row); useRow(store, row);
  return <button type="button" className="notion-result-history" title={`전체 콜링 이력 ${count}건`} aria-label={`${row.targetName} 콜링 이력 ${count}건`} onClick={event => openHistory(row, event.currentTarget)}><Icon name="clock" /><span>이력</span><span className="notion-history-count">{count}</span></button>;
}
export function ResultCell({ row }: { row: Row }) {
  const { store, narrow, notion, opts, openHistory } = useSheet(), [choice, setChoice] = useState<string | null>(null); useRow(store, row);
  // 고른 값은 저장이 끝날 때까지만 겹쳐 보이고, 실패하면 저장된 값으로 돌아간다.
  const pick = async (next: string) => { if (next === (row.callResult || '')) return; setChoice(next); await store.saveResult(row, next); setChoice(null); };
  const latest = row.latestAttempt, manual = latest && (row.callResult || '') !== (latest.result || ''), detail = manual ? '직접 입력 결과' : latest ? `${latest.roundLabel} · ${stamp(latest)}` : migratedCodes(row).length ? '노션 이관' : row.callResult ? '기존 결과 · 차수 이력 없음' : '';
  return <div className="calling-sheet-latest-result" title={[row.callResult || '결과 미입력', detail].filter(Boolean).join(' · ')}>{notion || !opts.canWrite || row.deleted ? <strong>{row.callResult || '결과 미입력'}</strong> : <PlainResultSelect className="calling-sheet-inline-input" label={row.targetName + ' 콜링 결과'} value={choice ?? (row.callResult || '')} disabled={store.saving} onChange={next => void pick(next)} />}{detail && <small className="muted">{detail}</small>}<Button look="small" className="calling-sheet-history-button" onClick={event => openHistory(row, event.currentTarget)}>{narrow ? '전체 이력' : '이력'} {historyCount(row)}건</Button></div>;
}
