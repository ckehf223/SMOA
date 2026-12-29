import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import { AssignmentFields } from '../../components/form/AssignmentFields';
import { formValues } from '../../components/form/Editor';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { QualificationBadge } from '../../components/ui/QualificationBadge';
import { toast } from '../../components/ui/toast';
import { useAssignment } from '../../hooks/useAssignment';
import { useCurrentItem } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import type { Row } from '../../types/common';
import type { Changed } from './shared';

const statuses: Record<string, string> = { PENDING: '검토·배정 대기', HELD: '구역 보류함', RESUBMITTED: '재상신됨', ASSIGNED: '배정 완료', CANCELLED: '신청 취소 · 원본 보관', UNASSESSED: '판별 전', LEGACY_ASSIGNED: '기존 배정 자료', LEGACY_CANCELLED: '기존 취소 · 원본 보관' };
const events: Record<string, string> = { AUTO_ASSIGN: '자동 배정', AUTO_EVALUATE: '접수 시 판별', EVALUATE: '다시 판별', HOLD: '구역 보류 배치', ASSIGN: '관리자 배정', CANCEL: '신청 취소', RESTORE: '검토 복원' }, checkNames: Record<string, string> = { AGE: '나이', TRAVEL: '거주지', TRAVEL_SOURCE: '거주지' };
type Run = (path: 'review' | 'evaluate', body: Row, refreshDetail?: boolean) => Promise<void>;

export function QualificationReview({ base, application, onChanged }: { base: string; application: Row; onChanged: Changed }) {
  const { programId, permission } = useProgram(), endpoint = base + '/items/' + encodeURIComponent(application.applicationId), query = useCurrentItem<Row>(endpoint + '/qualification'), current = query.data, [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run: Run = async (path, body, refreshDetail = true) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await api.write('PUT', endpoint + '/' + path, { ...body, revision: current!.revision }); toast('저장했습니다.', 'ok'); if (!refreshDetail) query.reload(); onChanged({ refreshDetail }); } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  };
  if (!current) return query.error ? <LoadError error={query.error} retry={query.reload} /> : <Notice>합자 판별을 불러오는 중입니다.</Notice>;
  const status = ['HELD', 'RESUBMITTED'].includes(application.qualificationStatus) ? application.qualificationStatus : current.status, writable = programId === 'applicationReview' && permission.write && current.writable, pending = ['PENDING', 'UNASSESSED'].includes(status);
  const assessment: Row | null = current.currentAssessment || current.automatic, checks = ((assessment?.checks ?? []) as Row[]), shown = checks.filter(check => ['AGE', 'TRAVEL', 'TRAVEL_SOURCE', 'CONFIG', 'DISABLED'].includes(check.code)), advice = checks.find(check => check.code === 'FIELD');
  const preview = !!current.currentAssessment && JSON.stringify(current.currentAssessment) !== JSON.stringify(current.automatic);
  return <section className="qualification-review ya-detail-group" aria-busy={busy}><header className="qualification-heading"><div className="qualification-title"><h4>{current.currentAssessment ? '합자 참고 판별' : '저장된 합자 참고 판별'}</h4><QualificationBadge value={assessment?.decision} /></div>
    <span className="muted">{status === 'PENDING' && application.regionCode && application.districtCode ? '관리자승인 대기중' : statuses[status] || status}</span>{current.finalDecision && <div className="qualification-final"><span>최종 판정</span><QualificationBadge value={current.finalDecision} /></div>}</header>
    <p className="muted">합자 판별은 확인용이며 신규 신청의 자동 배정 여부에 영향을 주지 않습니다. 추천인이 배정 가능한 명부 한 명과 일치하면 바로 배정하고, 매칭되지 않는 신청은 검토 대상으로 보관합니다. 확정된 일보에 해당하는 신청도 검토 후 처리합니다.</p>
    {assessment ? <p className="qualification-reference muted">신청일 {assessment.referenceDate} 기준 · {current.currentAssessment ? '참고 판별: 나이·거주지 두 항목' : '저장 당시 결과 · 현재 참고 기준은 나이·거주지 두 항목'}</p> : <Notice>자동 판별 기록이 없는 기존 신청입니다. 원본을 확인한 뒤 판별할 수 있습니다.</Notice>}
    {preview && <div className="qualification-preview"><strong>현재 기준 미리보기</strong><span>저장된 판별</span><QualificationBadge value={current.automatic?.decision} /><span>다시 판별하면 결과를 저장합니다. 배정은 별도로 처리합니다.</span></div>}
    <ul className="qualification-checks">{shown.map(check => <li key={check.code} data-verdict={check.verdict}><div className="qualification-check-head"><strong>{checkNames[check.code] || check.label}</strong><QualificationBadge kind="check" value={check.verdict} /></div>{check.code === 'AGE' && assessment?.koreanAge != null && <p className="qualification-age">한국나이 {assessment.koreanAge}세</p>}<details><summary>판별 근거 보기</summary><p>{check.detail}</p></details></li>)}</ul>
    {advice && <section className="qualification-field-advice" aria-label="학과·직종 참고 의견"><div className="qualification-advice-heading"><strong>학과·직종 참고 의견</strong><QualificationBadge kind="advice" value={advice.verdict} /></div><p className="muted">시간 확보 가능성에 대한 참고 의견이며, 최종 합자 판정에는 반영하지 않습니다.</p><details><summary>분야 분석 의견 보기</summary><p>{advice.detail}</p></details></section>}
    <div role="status">{error && <Notice kind="error">{error}</Notice>}</div>
    {writable && pending && <><Evidence current={current} busy={busy} run={run} /><AssignmentForm base={base} application={application} unsure={assessment?.decision !== 'O'} busy={busy} run={run} /></>}
    {writable && current.status === 'CANCELLED' && <form onSubmit={event => { event.preventDefault(); void run('review', { action: 'RESTORE', reason: formValues(event.currentTarget).reason }); }}><Field label="다시 검토할 사유"><input name="reason" required maxLength={1000} placeholder="복원 사유" /></Field><Button type="submit" disabled={busy}>검토 상태로 복원</Button></form>}
    {current.history?.length > 0 && <details><summary>판별·검토 이력 {current.history.length}건</summary><ul>{[...(current.history as Row[])].reverse().map((event, index) => <li key={index}>{new Date(event.at).toLocaleString('ko-KR')} · {events[event.action] || event.action} · {event.reason}</li>)}</ul></details>}</section>;
}

function Evidence({ current, busy, run }: { current: Row; busy: boolean; run: Run }) {
  const facts: Row = current.evidence ?? {}, [travel, setTravel] = useState<string>(facts.travelProfileId || ''), profiles: Row[] = current.travelProfiles ?? [], profile = profiles.find(item => item.id === travel);
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const { reason, ...entered } = formValues(event.currentTarget); void run('evaluate', { reason, facts: { ...entered, availability: facts.availability || '', slots: {}, travelProfileId: travel || null } }, false); };
  return <details className="qualification-evidence"><summary>응답·근거 확인 후 다시 판별</summary><form onSubmit={submit}><p className="muted">신청 원본은 보존합니다. 이 화면에서 확인한 값은 판별 근거로 따로 저장됩니다.</p>
    <div className="qualification-grid"><Field label="생년월일·한국나이 응답"><input name="birthAnswer" maxLength={64} defaultValue={facts.birthAnswer || ''} /></Field><Field label="직종"><Select name="occupation" defaultValue={facts.occupation || '기타'} options={['학생', '직장인', '기타']} /></Field><Field label="전공·직업 분야"><input name="field" maxLength={200} defaultValue={facts.field || ''} /></Field><Field label="거주지"><input name="residence" maxLength={120} defaultValue={facts.residence || ''} /></Field></div>
    <p className="muted">합자 참고 결과는 나이·거주지로 판별하며 자동 배정 조건에는 반영하지 않습니다. 학과·직종 분석은 시간 확보 가능성에 대한 참고 의견으로 보관합니다.</p>
    <Field label="이동시간 기준 자료"><Select value={travel} options={[['', '거주지와 등록 지역 기준 자동 연결'], ['__unknown__', '이동시간 확인 필요'], ...profiles.map(item => [item.id, item.label] as const)]} onValue={setTravel} /></Field>
    <div className="muted">{!profile ? '동·역·대학 표현을 가까운 등록 역 또는 대표역에 연결합니다. 출발 역 → 강동역 시간만 사용하며 집→역 도보·버스 접근시간은 제외합니다. 위치가 불명확하면 판별 결과에 확인 필요로 표시합니다.' : profile.basis?.type === 'MAP_APPROVED' ? <><p>사용자 제공 강조 지도·생활권 · 이동 조건 통과</p><p>{profile.basis.path} · {profile.basis.notes}</p></>
      : <><a href={/^https?:\/\//.test(profile.sourceUrl ?? '') ? profile.sourceUrl : undefined} target="_blank" rel="noopener noreferrer">{profile.basis ? '공개 기준 원본 보기' : '지도 근거 보기'}</a> · {profile.basis ? '기준 작성일 ' : '지도 확인일 '}{profile.checkedAt}{profile.basis && <p>대략 예상 · 경로 {profile.basis.path} · {profile.basis.notes}</p>}<p>출발 역 → 강동역: {profile.samples?.length ? Math.max(...profile.samples.map((sample: Row) => sample.minutes)) + '분' : '미확인'} · 집→역 접근시간 제외</p></>}</div>
    <Field label="확인·수정 사유"><input name="reason" required maxLength={1000} placeholder="확인한 내용과 근거" /></Field><Button look="primary" type="submit" disabled={busy}>근거 저장·다시 판별</Button></form></details>;
}

function AssignmentForm({ base, application, unsure, busy, run }: { base: string; application: Row; unsure: boolean; busy: boolean; run: Run }) {
  const [reason, setReason] = useState(''), [problem, setProblem] = useState(''), today = todayInSeoul();
  const value = useAssignment(base + '/assignment-options', { date: today, district: districtKey(application), applicationId: application.applicationId, texts: { empty: '일보 등록일을 선택해 주세요.', loading: '추천인과 선택한 일자의 명부를 확인하고 있습니다.', applied: '추천인의 구역·인도자를 기본 선택했습니다. 관리자가 변경할 수 있습니다.', ready: '배정 권한이 있는 구역과 선택한 일자의 명부를 사용합니다.' } });
  const act = (action: 'HOLD' | 'ASSIGN' | 'CANCEL') => {
    const issue = !reason.trim() ? '검토 사유를 입력해 주세요.' : action === 'CANCEL' ? '' : !value.ready ? '선택한 일자의 명부를 먼저 확인해 주세요.' : !value.district || (action === 'ASSIGN' && !value.employee) ? action === 'HOLD' ? '배정 구역을 선택해 주세요.' : '구역과 인도자를 선택해 주세요.' : '';
    setProblem(issue);
    if (!issue) void run('review', { action, reason, ...(action === 'CANCEL' ? {} : { date: value.date, ...splitDistrict(value.district) }), ...(action === 'ASSIGN' ? { employeeId: value.employee } : {}) });
  };
  return <section className="qualification-assignment"><h4>검토 및 배정</h4>{unsure && <Notice kind="warn">합자 판별은 참고 정보입니다. 추천인·구역을 확인한 후 사유를 남겨 배정해 주세요.</Notice>}
    <form noValidate onSubmit={event => { event.preventDefault(); act('ASSIGN'); }}><AssignmentFields className="qualification-grid" value={value} max={today} dateLabel="일보 등록일" districtLabel="배정 구역" employeeLabel="인도자" /><p className="muted" role="status">{value.message}</p>
      <Field label="검토 사유"><textarea required maxLength={1000} rows={2} placeholder="배정 또는 취소 사유" value={reason} onChange={event => setReason(event.target.value)} /></Field>
      <p className="qualification-assignment-note muted">승인 후 찾B로 등록하면 신청서 열람 화면에서는 위에서 선택한 인도자만 이 신청서를 볼 수 있습니다. 추천인과 다른 경우 인도자를 다시 확인해 주세요. 구역 보류함에 넣은 건은 승인 전까지 인도자에게 보이지 않습니다.</p>{problem && <Notice kind="error">{problem}</Notice>}
      <div className="actions"><Button disabled={busy} onClick={() => act('HOLD')}>구역 보류함에 넣기</Button><Button look="primary" type="submit" disabled={busy || !value.ready}>승인 후 찾B 등록</Button><Button look="danger" disabled={busy} onClick={() => act('CANCEL')}>신청 취소</Button></div></form></section>;
}
