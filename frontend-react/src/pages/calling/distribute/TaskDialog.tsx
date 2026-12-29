import { isManpikResult, previousResult } from '@legacy/calling-distribute-model.js';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, errorMessage } from '../../../api/client';
import { Button, Field, Notice } from '../../../components/ui/basic';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import { toast } from '../../../components/ui/toast';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useProgram } from '../../../hooks/useSession';
import type { Row } from '../../../types/common';
import { markAssignmentsChanged } from '../assignmentChanges';
import { AttemptHeading, AttemptInputs, changeAttempt, firstAttempt, readAttempt, type AttemptValue } from '../AttemptForm';
import { SheetCtx } from '../sheet/context';
import { ResultTag } from '../sheet/ResultColors';
import { ResultSelect, Tag } from '../sheet/ResultSelect';
import { AssignmentTextDialog, canExtract, type ManpikTarget } from './Manpik';
import './task-dialog.css';

export interface Task { row: Row; task: { roundCode: string; done: boolean; result: Row | null } }
export const roundOf = ({ row, task }: Task): Row => row.rounds.find((round: Row) => String(round.code) === task.roundCode);
export const manpikTitle = (enabled: boolean) => enabled ? '이 차수의 만픽 정보 추출' : '이 차수에 만픽 결과를 저장한 뒤 추출할 수 있습니다.';
export type SaveResult = (fields: ReturnType<typeof readAttempt>, requestId: string, reset: boolean) => Promise<unknown>;

interface Props {
  item: Task; more: boolean; personal?: boolean; canRecord: boolean; canPreview: boolean; editing: boolean;
  resultOptions: string[]; districtName: (row: Row) => string; save: SaveResult;
  onClose: () => void; onSaved: (next: boolean) => void;
}

function TargetInfo({ item, district }: { item: Task; district: string }) {
  const { row, task } = item, prior = previousResult(row as never, task as never) as string;
  const info: [string, ReactNode][] = [
    ['구역', district], ['연락처', row.phone || (row.phoneLast4 ? '끝 ' + row.phoneLast4 : '')],
    ['인도자', row.introducerName], ['찾기일', row.foundDate], ['나이', row.ageText], ['거주지', row.residence],
    ['선호 장소', row.preferredPlace?.trim() ? <Tag text={row.preferredPlace.trim()} /> : '—'],
    ['컨설팅 주제', row.consultTopic?.trim() ? <Tag text={row.consultTopic.trim()} /> : row.topicUnavailable ? '신청 원문 확인 불가' : '—'],
    ['특이사항', row.notes], ['이전 결과', prior && <ResultTag value={prior} />],
  ];
  const history = (Object.values(row.roundResults || {}) as Row[]).filter(call => call !== task.result)
    .sort((a, b) => String(b.date + b.time).localeCompare(String(a.date + a.time)));
  return <>
    <dl className="cd-info">{info.filter(([, text]) => text).map(([label, text]) =>
      [<dt key={label}>{label}</dt>, <dd key={label + '-value'}>{text}</dd>])}</dl>
    {row.applicationRemarks?.trim() && <details className="cd-remarks">
      <summary>비고</summary>
      <div>{row.applicationRemarks}</div>
    </details>}
    {history.length > 0 && <details className="cd-history"><summary>이전 통화 {history.length}건</summary>
      <ul>{history.map((call, at) => {
        const meeting = [call.details?.meetingDate, call.details?.meetingTime].filter(Boolean).join(' ');
        return <li key={at}><span className="cd-history-meta"><Tag text={call.roundLabel} /><ResultTag value={call.result} />
          {[call.date, call.time, call.caller].filter(Boolean).join(' · ')}</span>
          {meeting && <div>만남 {meeting}</div>}{call.notes && <div>{call.notes}</div>}</li>;
      })}</ul>
    </details>}
  </>;
}

/** 내 콜링과 배분 관리가 같은 결과 창을 사용한다. 저장 요청은 각 메뉴의 권한과 차수 규칙을 따른다. */
export function TaskDialog({ item, more, personal = false, canRecord, canPreview, editing, resultOptions, districtName, save, onClose, onSaved }: Props) {
  const { programId } = useProgram(), store = useContext(SheetCtx)?.store;
  const { row, task } = item, existing = task.result, readOnly = !canRecord || task.done && !editing, code = task.roundCode;
  const label = roundOf(item).label || code + '차', title = `${row.targetName} · ${label} 결과 ${editing ? '수정' : readOnly ? '보기' : '입력'}`;
  const [requestId] = useState(() => crypto.randomUUID()), form = useRef<HTMLFormElement>(null);
  const [initial] = useState(() => firstAttempt(existing, roundOf(item).callerName || ''));
  const [value, setValue] = useState(initial), [busy, setBusy] = useState(''), [message, setMessage] = useState(''), [stale, setStale] = useState(false);
  const [manpik, setManpik] = useState<ManpikTarget | null>(null);
  const mobile = useMediaQuery('(max-width: 760px), (pointer: coarse) and (max-height: 480px)');
  const disabled = readOnly || !!busy, change = (patch: Partial<AttemptValue>) => setValue(old => changeAttempt(old, patch));
  const draft = readAttempt(value, existing), unsaved = useRef(false);
  unsaved.current = !!busy || JSON.stringify(draft) !== JSON.stringify(readAttempt(initial, existing));
  useEffect(() => {
    if (!store) return;
    store.attemptPending = () => unsaved.current;
    return () => { store.attemptPending = () => false; };
  }, [store]);

  async function submit(next: boolean, reset = false) {
    if (disabled || reset && !editing) return;
    if (!reset && !form.current!.reportValidity()) return;
    if (!reset && (!draft.result || !draft.caller || !draft.date)) return setMessage('콜링자와 날짜를 확인하고 결과를 선택해 주세요.');
    if (reset) {
      const count = row.roundAttemptCounts?.[code] || 1;
      const question = personal
        ? `${row.targetName} · ${label} 결과를 초기화할까요?\n이 통화 1건과 함께 입력한 내용이 삭제됩니다. 배분과 다른 통화 기록은 유지됩니다.`
        : `${label} 결과 ${count}건을 초기화할까요?\n연결된 콜링 관리 기록도 ${count}건 삭제하고 저장합니다. 다른 차수의 결과와 담당 배정은 유지됩니다.`;
      if (!window.confirm(question)) return;
    }
    setBusy(reset ? '초기화 중입니다…' : '저장 중입니다…'); setMessage(''); setStale(false);
    try {
      await save(draft, requestId, reset);
    } catch (error) {
      setBusy('');
      if (error instanceof ApiError && error.status === 409) { setStale(true); setMessage('그 사이 배분이나 결과가 바뀌었습니다. '); }
      else setMessage(errorMessage(error));
      return;
    }
    markAssignmentsChanged();
    toast(row.targetName + (reset ? ' 결과를 초기화했습니다. 배분은 유지됩니다.' : editing ? ' 결과를 수정했습니다.' : ' 결과를 저장했습니다.'), 'ok');
    onSaved(next);
  }

  const target: ManpikTarget = { row, round: roundOf(item), draft }, extract = isManpikResult(existing?.result) && canExtract(target);
  const tools = <>
    {canPreview && <Button look="small" className="cd-manpik" disabled={!extract || !!busy} title={manpikTitle(extract)} onClick={() => setManpik(target)}>만픽 추출</Button>}
    {editing && <Button look="small danger" disabled={!!busy} onClick={() => void submit(false, true)}>결과 초기화</Button>}
  </>;
  const info = <div className="calling-sheet-attempt-prior">
    {!mobile && <h4 className="cd-section-title"><Icon name="people" />대상자 정보</h4>}
    <TargetInfo item={item} district={districtName(row)} />
    {readOnly && canRecord && <Notice>{existing?.migrated ? '이관한 결과에는 연결된 통화 기록이 없습니다.' : '이 차수에 수정할 통화 기록이 없습니다.'}</Notice>}
    {mobile && tools}
  </div>;
  const inputs = <AttemptInputs {...{ personal, value, disabled, label }} onChange={change} result={
    <Field className="cd-result-field" label={<>{!mobile && <Icon name="edit" />}콜링 결과</>}>
      <ResultSelect options={resultOptions} label="콜링 결과" value={value.result} required={!readOnly} disabled={disabled}
        placeholder={mobile ? undefined : '결과를 선택하세요'} autoFocus={!mobile && !disabled} onChange={result => change({ result })} />
    </Field>
  } />;
  const status = <div role="status" tabIndex={-1}>{busy || message}{stale && <Button look="small" onClick={() => onSaved(false)}>목록 새로고침</Button>}</div>;
  const submitButton = !readOnly && <button type="submit" className="btn primary" disabled={!!busy}>결과 저장</button>;
  const nextButton = !editing && !readOnly && <Button disabled={!!busy} onClick={() => void submit(true)}>{more ? '저장 후 다음' : '저장 후 마치기'}</Button>;
  const closeButton = <Button className="cd-close" disabled={!!busy} onClick={onClose}>닫기</Button>;
  return <>
    <Dialog className={`panel calling-sheet-dialog calling-sheet-attempt-dialog cd-personal-attempt${mobile ? '' : ' cd-attempt-wide'}`} label={`${row.targetName} · ${label} 결과`} locked={!!busy} onClose={onClose}>
      <form ref={form} aria-busy={!!busy} onSubmit={event => { event.preventDefault(); event.stopPropagation(); void submit(false); }}>
        {mobile ? <>
          <AttemptHeading {...{ title, readOnly }} />
          {info}{status}{inputs}
          <div className="row calling-sheet-attempt-actions">{submitButton}{nextButton}{closeButton}</div>
        </> : <>
          <header className="cd-attempt-head">
            <h3>{title}</h3>
            {(canPreview || editing) && <div className="cd-attempt-tools">{tools}</div>}
          </header>
          <div className="cd-attempt-body">
            {info}
            <div className="cd-attempt-entry">{inputs}</div>
          </div>
          <div className="row calling-sheet-attempt-actions">
            {status}
            {!readOnly && !busy && !message && <small className="muted">저장하지 않고 닫으면 입력한 내용이 사라집니다.</small>}
            {closeButton}{nextButton}{submitButton}
          </div>
        </>}
      </form>
    </Dialog>
    {manpik && <AssignmentTextDialog programId={programId} target={manpik} onClose={() => setManpik(null)} />}
  </>;
}
