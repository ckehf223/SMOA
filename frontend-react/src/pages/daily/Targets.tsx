import { DailyQualification } from './Qualification';
import { useState } from 'react';
import { api } from '../../api/client';
import { Editor, formValues } from '../../components/form/Editor';
import { TargetEditor } from '../../components/form/TargetEditor';
import { Badge, Button, Field, Notice, Select } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { DateInput } from '../../components/ui/DateInput';
import { toast } from '../../components/ui/toast';
import { useRetrySave } from '../../hooks/useRetrySave';
import { anyText } from '../../lib/text';
import { shiftDay, todayInSeoul } from '../../lib/dates';
import { markTargetsChanged } from '../../lib/targetChanges';
import { useViewState } from '../../lib/viewState';
import type { Row } from '../../types/common';
import { count, data as url, submissionOnly, teacherStage, type Scope } from './shared';

const kinds = [['NEW', '신규'], ['KEEP', '유지'], ['DROP', '탈락']] as const;
type Correction = { source: 'DRAFT' | 'STAGE'; canMove: boolean; previousStage?: string };
type Open = { kind: 'edit' | 'stage' | 'drop' | 'hold' | 'delete'; target?: Row }
  | { kind: 'undo' | 'move'; target: Row; correction: Correction };
interface Props { scope: Scope; context: Row; canWrite: boolean; focused: string; draftHelp: string; onAll: () => void; onSaved: () => void }

export function Targets({ scope, context, canWrite, focused, draftHelp, onAll, onSaved }: Props) {
  const [saved, setSearch] = useViewState('dailyEvangelism', 'daily.targets.search', ''), search = focused ? '' : saved, [open, setOpen] = useState<Open | null>(null), stages: Row[] = context.stages, outside = (target: Row) => submissionOnly(target.stageCode, target.stageName) || stages.some(stage => stage.code === target.stageCode && submissionOnly(stage.code, stage.name));
  const targets = (context.targets as Row[]).filter(target => !focused || target.personId === focused), submitted = canWrite ? targets.filter(target => outside(target) && target.status !== 'DROPPED') : [], rows = targets.filter(target => !outside(target) && anyText(target, search, ['name', 'introducer', 'stageName', 'dropReason'])), text = search.trim(), matches = submitted.filter(target => focused || (text && target.name === text));
  const groups = new Map<string, { label: string; rows: Row[] }>(stages.filter(stage => !submissionOnly(stage.code, stage.name)).map(stage => [stage.code, { label: stage.name, rows: [] }]));
  for (const target of rows) { if (!groups.has(target.stageCode)) groups.set(target.stageCode, { label: target.stageName || '단계 미지정', rows: [] }); groups.get(target.stageCode)!.rows.push(target); }
  const kindOf = (target: Row) => target.reportGroup || (target.status === 'DROPPED' ? 'DROP' : 'KEEP'), close = () => setOpen(null), act = (kind: Exclude<Open['kind'], 'undo' | 'move'>, target: Row, label: string, look = 'small') => <Button look={look} onClick={() => setOpen({ kind, target })}>{label}</Button>;
  const corrections = (target: Row) => {
    const correction: Correction | undefined = context.stageCorrections?.[target.personId];
    if (!canWrite || !correction) return null;
    return <>{correction.canMove && <Button look="small" onClick={() => setOpen({ kind: 'move', target, correction })}>날짜 변경</Button>}
      <Button look="small" onClick={() => setOpen({ kind: 'undo', target, correction })}>되돌리기</Button></>;
  };
  const item = (target: Row) => {
    const dropped = target.status === 'DROPPED', fresh = target.stageCode === 'CB' && target.reportGroup === 'NEW' && !dropped;
    return <li key={target.personId}><div><strong>{target.name}</strong>{target.stageName && <Badge kind={'workflow-stage stage-tone-' + Math.max(0, stages.findIndex(stage => stage.code === target.stageCode)) % 5}>{target.stageName}</Badge>}{fresh && context.qualificationDecisions?.[target.personId] && <DailyQualification scope={scope} target={target} decision={context.qualificationDecisions[target.personId]} />}{context.changedTargets?.includes(target.personId) && <Badge kind="warn">변경됨</Badge>}{target.introducer && <span className="muted">인도자 {target.introducer}</span>}{target.findDate && <span className="muted">{target.findDate}</span>}{dropped && target.dropReason && <span className="muted">{target.dropReason}</span>}</div>
      {canWrite && <div className="actions daily-report-target-actions">{act('edit', target, '정보 수정')}{!dropped && stages.some(stage => stage.code !== target.stageCode) && act('stage', target, '단계 변경')}{corrections(target)}{!dropped && !fresh && act('drop', target, '탈락', 'small danger')}{fresh && <>{act('hold', target, '보류')}{act('delete', target, '삭제', 'small danger')}</>}</div>}</li>;
  };
  const hasIntroducers = context.members.length > 0 || context.excludedMemberCount > 0;
  return <section className="panel"><div className="daily-report-heading"><div className="table-section-title"><h3>{focused ? '선택한 대상자' : '대상자'}</h3>{(rows.length > 0 || !matches.length) && <span className="table-title-count" role="status">{count(rows.length)}명</span>}</div>{focused ? <Button look="small" onClick={onAll}>전체 대상자 보기</Button> : canWrite && <Button look="primary" icon="plus" disabled={!stages.length || !hasIntroducers} onClick={() => setOpen({ kind: 'edit' })}>대상자 등록</Button>}</div>
    {canWrite && !stages.length && <Notice>사용할 전도 단계가 등록되면 대상자를 등록하거나 단계를 변경할 수 있습니다.</Notice>}{canWrite && !hasIntroducers && <Notice>선택한 일자의 구역 명부가 있어야 대상자의 인도자를 지정할 수 있습니다.</Notice>}{canWrite && <p className="muted daily-draft-help">{draftHelp}</p>}
    {!focused && <div className="daily-report-target-search"><Field label="대상자 검색"><input type="search" placeholder="이름 또는 단계 검색" maxLength={100} value={saved} onChange={event => setSearch(event.target.value)} /></Field></div>}{submitted.length > 0 && !focused && <p className="muted">이미 상신한 대상자의 단계를 변경하려면 이름 전체를 검색하세요.</p>}
    <div>{matches.map(target => <div className="actions" key={target.personId}><Button look="small" onClick={() => setOpen({ kind: 'stage', target })}>{[target.name, target.introducer, target.findDate, target.stageName].filter(Boolean).join(' · ')} 단계 변경</Button>{corrections(target)}</div>)}
      {[...groups].filter(([, group]) => group.rows.length || !(text || focused)).map(([key, group]) => <details key={key + !!group.rows.length} className="daily-stage-results" open={group.rows.length > 0}><summary><span className="daily-stage-title"><strong>{group.label}</strong><span className="daily-stage-total">전체 {count(group.rows.length)}명</span><span className="daily-stage-counts">{kinds.map(([kind, label]) => <span key={kind} className={'daily-stage-count daily-stage-count-' + kind.toLowerCase()}>{label} {count(group.rows.filter(target => kindOf(target) === kind).length)}명</span>)}</span></span></summary>
        {kinds.map(([kind, label]) => { const entries = group.rows.filter(target => kindOf(target) === kind); return entries.length > 0 && <section key={kind} className="daily-stage-group"><h4>{label} {count(entries.length)}명</h4><ul className="daily-report-list">{entries.map(item)}</ul></section>; })}</details>)}
      {!rows.length && !matches.length && <Notice>{focused ? '선택한 대상자를 현재 구역에서 찾을 수 없습니다.' : text ? '검색 조건에 맞는 대상자가 없습니다.' : '선택한 구역의 대상자가 없습니다.'}</Notice>}</div>
    {open?.kind === 'edit' && <TargetEditor date={scope.date} initial={scope} id={open.target?.personId} onClose={close} onSaved={onSaved} />}{(open?.kind === 'stage' || open?.kind === 'drop') && <StageEditor {...{ scope, stages, draftHelp, onSaved }} dropping={open.kind === 'drop'} target={open.target!} onClose={close} />}
    {(open?.kind === 'undo' || open?.kind === 'move') && <CorrectionDialog scope={scope} target={open.target} correction={open.correction} move={open.kind === 'move'} latest={context.latestConfirmedDate} onClose={close} onSaved={onSaved} />}
    {open?.kind === 'hold' && <HoldDialog scope={scope} target={open.target!} onClose={close} onSaved={onSaved} />}{open?.kind === 'delete' && <DeleteDialog scope={scope} target={open.target!} onClose={close} onSaved={onSaved} />}</section>;
}

interface Edit { scope: Scope; target: Row; onClose: () => void; onSaved: () => void }
const targetUrl = (target: Row) => url + '/targets/' + encodeURIComponent(target.personId);
function CorrectionDialog({ scope, target, correction, move, latest, onClose, onSaved }: Edit & { correction: Correction; move: boolean; latest?: string }) {
  const draft = correction.source === 'DRAFT', title = move ? '단계 날짜 변경' : draft ? '임시 변경 되돌리기' : '단계 상신 되돌리기';
  const min = [latest, target.findDate].filter(Boolean).sort().pop() || '', yesterday = shiftDay(scope.date, -1);
  const [day, setDay] = useState(yesterday >= min ? yesterday : '');
  const success = move ? draft ? day + ' 일보로 옮겼습니다. 해당 일보에서 반영해 주세요.' : day + '로 상신일을 변경했습니다.' : draft ? '임시 변경을 취소했습니다.' : '상신 이력을 삭제하고 직전 단계로 되돌렸습니다.';
  return <Editor framed title={title} className="daily-correction" submitText={move ? '날짜 변경' : '되돌리기'} successText={success} onClose={onClose} onSaved={() => { if (!draft) markTargetsChanged(); onSaved(); }}
    onSave={() => api.write('POST', targetUrl(target) + '/stage-correction', { ...scope, revision: target.revision, source: correction.source, action: move ? 'MOVE' : 'UNDO', newDate: move ? day : null })}>
    <div className="target-editor-full"><strong>{target.name} · {scope.date} 일보</strong>
      <p>{correction.previousStage && correction.previousStage !== target.stageName ? correction.previousStage + ' → ' : ''}{target.stageName}{target.status === 'DROPPED' && ' · 탈락'} · {draft ? '임시 저장' : '반영 완료'}</p></div>
    {move && <Field label="변경할 날짜" className="target-editor-full"><DateInput label="변경할 날짜" required value={day} onChange={setDay} min={min} max={todayInSeoul()} /></Field>}
    <div className="target-editor-full"><Notice kind={move ? 'info' : 'warn'}>{move
      ? draft ? '선택한 날짜의 일보로 옮깁니다. 그 날짜의 일보에서 확정하거나 수정 반영을 눌러 주세요.' : '이 상신의 날짜만 변경합니다. 이력은 한 건으로 유지됩니다.'
      : draft ? '이 날짜에 이 대상자에게 임시 저장한 변경을 모두 취소합니다. 대상자 관리의 원본은 그대로 유지됩니다.' : '이 상신 이력 한 건을 삭제하고 ' + correction.previousStage + ' 단계로 되돌립니다. 나머지 정보는 유지됩니다.'}</Notice>
      {move && latest && yesterday < latest && <p className="muted">이전 날짜로 옮기려면 먼저 {latest} 일보의 확정을 취소해 주세요.</p>}</div>
  </Editor>;
}
function StageEditor({ scope, target, stages, dropping, draftHelp, onClose, onSaved }: Edit & { stages: Row[]; dropping: boolean; draftHelp: string }) {
  const [stage, setStage] = useState('');
  return <Editor title={dropping ? '대상자 탈락' : '전도 단계 변경'} submitText="일보에 임시 저장" onClose={onClose} onSaved={onSaved} onSave={form => api.write('PUT', targetUrl(target), { ...scope, ...formValues(form), revision: target.revision })}><div><strong>{scope.date} 일보</strong><p className="muted">{[target.name, target.stageName].filter(Boolean).join(' · ')}</p></div>
    {dropping ? <Field label="탈락 사유"><input name="dropReason" required maxLength={255} /></Field> : <Field label="전도 단계"><Select name="stageCode" required value={stage} options={[['', '단계 선택'], ...stages.filter(row => row.code !== target.stageCode).map(row => [row.code, row.name] as const)]} onValue={setStage} /></Field>}
    {!dropping && teacherStage(stages.find(row => row.code === stage)) && <Field label="교사명"><input name="teacher" maxLength={100} autoComplete="off" defaultValue={target.teacher || ''} /></Field>}<p className="muted">{draftHelp}</p></Editor>;
}
function HoldDialog({ scope, target, onClose, onSaved }: Edit) {
  const [reason, setReason] = useState(''), save = useRetrySave<Row>(request => api.write('POST', targetUrl(target) + '/hold', request), () => { toast('보류건으로 이동했습니다. 원본과 이력은 보관합니다.', 'ok'); onClose(); onSaved(); });
  return <Dialog className="panel daily-resubmission-dialog" label="신규 찾B 보류" onClose={onClose} locked={save.busy}><h3>신규 찾B 보류</h3><form className="resubmission-form" onSubmit={event => { event.preventDefault(); void save.submit(() => ({ ...scope, revision: target.revision, reason: reason.trim(), requestId: crypto.randomUUID() })); }}>
    <fieldset className="resubmission-fields" disabled={save.locked}><p>{scope.date} · {target.name}</p><p className="muted">현재 신규 찾B를 구역 보류함으로 옮깁니다. 보류함에서 복귀하면 복귀 당일의 찾B로 등록됩니다.</p><Field label="보류 사유 (선택)"><textarea maxLength={500} rows={3} placeholder="보류 사유 (선택)" value={reason} onChange={event => setReason(event.target.value)} /></Field></fieldset>
    <div role="status">{save.error && <Notice kind="error">{save.error}</Notice>}{save.uncertain && <p className="muted">완료 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도하면 중복 처리를 방지합니다.</p>}</div><div className="actions"><Button disabled={save.busy} onClick={onClose}>닫기</Button><Button look="primary" type="submit" disabled={save.busy}>{save.uncertain ? '같은 요청으로 재시도' : '보류'}</Button></div></form></Dialog>;
}
function DeleteDialog({ scope, target, onClose, onSaved }: Edit) {
  return <Editor framed title="신규 찾B 삭제" submitText="삭제" onClose={onClose} onSaved={onSaved} onSave={form => api.write('POST', targetUrl(target) + '/delete', { ...scope, ...formValues(form), revision: target.revision })}><div className="target-editor-full"><p>{scope.date} · {target.name} · 인도자 {target.introducer || '미지정'}</p><Notice kind="warn">삭제하면 전도일보·대상자 관리·콜링시트와 연결 콜링 기록에서 제거됩니다. 신청서 원본과 동의 기록은 보관합니다.</Notice></div>
    <Field label="삭제 사유 (선택)" className="target-editor-full"><textarea name="reason" className="daily-deletion-reason" maxLength={500} rows={4} /></Field></Editor>;
}
