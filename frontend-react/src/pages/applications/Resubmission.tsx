import { useState } from 'react';
import { api } from '../../api/client';
import { AssignmentFields } from '../../components/form/AssignmentFields';
import { formValues } from '../../components/form/Editor';
import { FormDate } from '../../components/form/FormDate';
import { Milestones, TargetInformation } from '../../components/form/TargetFields';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { ProgramLink } from '../../components/ui/ProgramLink';
import { useAssignment } from '../../hooks/useAssignment';
import { useCurrentItem } from '../../hooks/useData';
import { useRetrySave } from '../../hooks/useRetrySave';
import { todayInSeoul } from '../../lib/dates';
import { splitDistrict } from '../../lib/districts';
import type { Row } from '../../types/common';
import type { Changed } from './shared';

const root = '/api/programs/applicationReview';
export function Resubmission({ application, onChanged }: { application: Row; onChanged: Changed }) {
  const endpoint = root + '/items/' + encodeURIComponent(application.applicationId), query = useCurrentItem<Row>(endpoint + '/resubmission'), data = query.data;
  return <section className="ya-detail-group application-resubmission"><h4>대상자 정보 입력 · 재상신</h4>{query.error ? <LoadError error={query.error} retry={query.reload} /> : !data ? <Notice>재상신 가능 여부를 확인하고 있습니다.</Notice> : <>
    <p className="muted">{data.reason || '신청 취소·배정·대상자 단계와 관계없이 기존 신청 내용으로 새 대상자를 상신할 수 있습니다. 이전 대상자와 이력은 보존됩니다.'}</p>
    {data.canResubmit && <ResubmissionForm key={data.revision} endpoint={endpoint + '/resubmit'} applicationId={application.applicationId} data={data} onRefresh={query.reload} onSaved={() => onChanged({ resubmitted: true })} />}
    {data.history?.length > 0 && <details><summary>재상신 이력 {data.history.length}건</summary><ul>{data.history.map((item: Row, index: number) => <li key={index}>{[item.date, item.reason].filter(Boolean).join(' · ')}</li>)}</ul></details>}</>}</section>;
}

/** 고친 업무 항목은 새 대상자에만 저장하고 신청 원문은 그대로 둔다. */
function ResubmissionForm({ endpoint, applicationId, data, onRefresh, onSaved }: { endpoint: string; applicationId: string; data: Row; onRefresh: () => void; onSaved: () => void }) {
  const today = todayInSeoul(), person: Row = data.form ?? {}, options: Row = data.options ?? {}, [dropped, setDropped] = useState(false), [found, setFound] = useState(today), [reason, setReason] = useState(''), [result, setResult] = useState<Row | null>(null);
  const assignment = useAssignment(root + '/assignment-options', { date: today, applicationId, texts: { empty: '재상신일을 선택해 주세요.', loading: '선택한 일자의 배정 명부를 확인하고 있습니다.', applied: '구역·인도자를 기본 선택했습니다. 변경할 수 있습니다.', ready: '선택한 일자의 권한 범위 내 명부를 사용합니다.' } }), { date } = assignment;
  const save = useRetrySave<Row>(request => api.write('POST', endpoint, request), saved => { setResult(saved as Row); onSaved(); });
  if (result) return <><Notice>입력한 정보와 단계로 재상신했습니다.</Notice><ProgramLink to="dailyEvangelism" className="btn primary" query={{ tab: 'targets', date: result.date, regionCode: result.regionCode, districtCode: result.districtCode, targetId: result.personId }}>전도일보에서 새 대상자 보기</ProgramLink></>;
  return <form className="resubmission-form" aria-busy={save.busy} onSubmit={event => { event.preventDefault(); const form = event.currentTarget; void save.submit(() => {
    if (!assignment.ready || !assignment.district || !assignment.employee) throw new Error('선택한 일자의 구역과 인도자를 확인해 주세요.');
    return { requestId: crypto.randomUUID(), revision: data.revision, date, ...splitDistrict(assignment.district), employeeId: assignment.employee, reason: reason.trim(), form: formValues(form) }; }); }}>
    <p className="resubmission-note muted">입력한 정보와 단계로 새 대상자·콜링시트·전도일보를 만듭니다.</p><fieldset className="resubmission-fields" disabled={save.locked}>
      <AssignmentFields className="qualification-grid resubmission-grid" value={assignment} max={today} dateLabel="재상신일" districtLabel="배정 구역" employeeLabel="인도자 *" onDate={setFound} /><p className="muted" role="status">{assignment.message}</p>
      <div className="target-entry-grid"><Field label="찾은 날짜 *"><DateInput name="findDate" label="찾은 날짜" value={found} max={date} required onChange={setFound} /></Field><TargetInformation person={person} options={options} />
        <Field label="단계 *"><Select name="stageCode" required defaultValue={person.stageCode || 'CB'} options={(options.stages ?? []).map((stage: Row) => [stage.code, stage.name] as const)} /></Field><Milestones key={date} limits={() => ({ min: date, max: date })} />
        <Field label="탈락 사유"><input name="dropReason" maxLength={255} /></Field><Field label="교사"><input name="teacher" maxLength={100} defaultValue={person.teacher || ''} /></Field>
        <Field label="탈락 여부 *"><Select value={dropped ? 'dropped' : 'active'} options={[['active', '아니오 · 진행'], ['dropped', '예 · 탈락']]} onValue={value => setDropped(value === 'dropped')} /></Field>{dropped && <Field label="탈락일자"><FormDate key={date} name="failDate" label="탈락일자" initial={date} min={date} max={date} required /></Field>}
        <div className="target-editor-full"><Field label="메모"><textarea name="notes" maxLength={250} rows={2} defaultValue={person.notes || ''} /></Field></div></div>
      <Button className="resubmission-roster-retry" onClick={assignment.reload}>명부 다시 확인</Button><Field label="재상신 사유"><textarea required maxLength={1000} rows={2} placeholder="다시 상신하는 사유" value={reason} onChange={event => setReason(event.target.value)} /></Field></fieldset>
    <div role="status">{save.error && <><Notice kind="error">{save.error}</Notice><p className="muted">{save.uncertain ? '완료 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도하면 중복 상신을 방지합니다.' : '입력 내용을 확인해 주세요. 상태가 변경되었다면 다시 조회한 뒤 진행해 주세요.'}</p>{!save.uncertain && <Button onClick={onRefresh}>상태 다시 확인</Button>}</>}</div>
    <div className="actions"><Button look="primary" type="submit" disabled={save.busy || (!save.uncertain && !assignment.ready)}>{save.busy ? '재상신 중…' : save.uncertain ? '같은 요청으로 재시도' : '재상신'}</Button></div></form>;
}
