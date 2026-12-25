import { useState } from 'react';
import { api } from '../../api/client';
import { AssignmentFields } from '../../components/form/AssignmentFields';
import { ActionButton } from '../../components/form/Editor';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { toast } from '../../components/ui/toast';
import { useAssignment } from '../../hooks/useAssignment';
import { useReport } from '../../hooks/useData';
import { useRetrySave } from '../../hooks/useRetrySave';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import { districtKey, splitDistrict } from '../../lib/districts';
import type { Row } from '../../types/common';
import { ApplicationDialog, type Changed } from './shared';

const places = ['잠실', '건대', '군자', '천호'], directing = ['커리어', '멘탈 관리', '아우라', '아이덴티티'], plans = ['여행', '해외 유학 / 교환학생 / 워홀', '직장 / 알바', '대외 활동 (동아리 / 공모전 / 인턴십)', '군입대', '기타', '없음'];
const destinations: Record<string, string> = { CALLING: '콜링시트만', DAILY: '전도일보 + 대상자 정보', ALL: '전체 (콜링시트 + 전도일보 + 대상자 정보)' }, answerKeys = ['name', 'phone', 'gender', 'birthDate', 'residence', 'location', 'directing', 'occupation', 'field', 'availability', 'referral', 'notes'];
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function ApplicationEntry({ base, onClose, onSaved }: { base: string; onClose: () => void; onSaved: (applicationId: string) => void }) {
  const query = useReport<Row>(base + '/entry-options'), options = query.data, version = options?.consentVersion, [consented, setConsented] = useState(false), [now] = useState(localNow), districts: Row[] = options?.districts ?? [];
  const save = useRetrySave<Row>(request => api.write('POST', base + '/items', request), result => { toast('신청서를 등록했습니다. 업무배정은 별도로 선택해 주세요.', 'ok'); onClose(); onSaved((result as Row).applicationId); });
  const text = (name: string, label: string, max: number, required = false, type = 'text') => <Field label={label}><input name={name} type={type} maxLength={max} required={required} autoComplete="off" /></Field>;
  const choice = (name: string, label: string, values: string[]) => <Field label={label}><Select name={name} required defaultValue="" options={[['', '선택'], ...values]} /></Field>;
  return <ApplicationDialog title="신청서 신규 등록" className="ya-entry-dialog" onClose={onClose} locked={save.busy}><Notice>등록한 신청서는 목록에만 저장됩니다. 상세의 업무배정에서 콜링시트, 전도일보와 대상자 정보, 전체 중 하나를 선택할 수 있습니다.</Notice>
    <form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget), get = (name: string) => String(data.get(name) ?? '').trim(); void save.submit(() => {
      const selected = data.getAll('plans') as string[], other = get('plansOther');
      if (!selected.length || (selected.includes('없음') && selected.length !== 1) || (selected.includes('기타') && !other)) throw new Error('계획을 선택해 주세요. 없음은 단독으로 선택하고, 기타를 고르면 기타 계획을 입력해 주세요.');
      const district = get('district'), place = district ? splitDistrict(district) : { regionCode: null, districtCode: null };
      return { applicationId: crypto.randomUUID(), submittedAt: new Date(get('submittedAt')).toISOString(), answers: { ...Object.fromEntries(answerKeys.map(key => [key, get(key)])), plans: { selected, other } }, consented, consentVersion: version, consentedAt: consented ? new Date(get('consentedAt')).toISOString() : null, ...place }; }); }}>
      <fieldset className="ya-entry-fields" disabled={save.locked}><div className="ya-entry-grid"><Field label="접수 일시 *"><input name="submittedAt" type="datetime-local" defaultValue={now} required /></Field>
        <Field label="관리 구역"><Select key={options ? 'ready' : 'wait'} name="district" required={options?.unassignedAllowed === false} defaultValue={!options?.unassignedAllowed && districts.length === 1 ? districtKey(districts[0]) : ''} options={[['', options?.unassignedAllowed ? '구역 미지정' : '구역 선택'], ...districts.map(row => [districtKey(row), row.name] as const)]} /></Field>
        {text('name', '이름 *', 80, true)}{text('phone', '연락처 *', 64, true, 'tel')}{choice('gender', '성별 *', ['남', '여'])}{text('birthDate', '생년월일·나이 원문 *', 64, true)}{text('residence', '거주지 *', 120, true)}{choice('location', '선호 장소 *', places)}{choice('directing', '필요한 디렉팅 *', directing)}{choice('occupation', '직종 *', ['학생', '직장인', '기타'])}
        {text('field', '공부·종사 분야 *', 200, true)}{text('availability', '가능 일정', 400)}{text('referral', '추천인', 100)}{text('plansOther', '기타 계획', 400)}
        <fieldset className="ya-plan-choices"><legend>1–2년 이내 계획 *</legend>{plans.map(plan => <label key={plan}><input type="checkbox" name="plans" value={plan} />{plan}</label>)}</fieldset><Field label="비고"><textarea name="notes" maxLength={2000} rows={3} /></Field>
        <label className="ya-entry-consent"><input type="checkbox" checked={consented} onChange={event => setConsented(event.target.checked)} />개인정보 수집·이용 동의를 받았음을 확인합니다.</label><Field label="동의 일시"><input name="consentedAt" type="datetime-local" defaultValue={now} disabled={!consented} required={consented} /></Field></div></fieldset>
      <div role="status">{query.error ? <LoadError error={query.error} retry={query.reload} /> : options && !version ? <Notice kind="error">신청서 동의 문구 설정을 확인해 주세요.</Notice> : save.error && <Notice kind="error">{save.error}</Notice>}</div>
      <div className="actions"><Button look="primary" type="submit" disabled={!version || save.busy}>{save.uncertain ? '같은 신청서로 재시도' : '신청서 등록'}</Button></div></form></ApplicationDialog>;
}

const states: Record<string, string> = { MISSING: '미등록', TRASHED: '삭제됨', ACTIVE: '등록됨' };
export function ApplicationActions({ base, application, onChanged, onDeleted }: { base: string; application: Row; onChanged: Changed; onDeleted: () => void }) {
  const { permission, programId, me } = useProgram(), endpoint = base + '/items/' + encodeURIComponent(application.applicationId), query = useReport<Row>(permission.write ? endpoint + '/management' : null), current = query.data, [publishing, setPublishing] = useState(false);
  if (!permission.write) return null;
  const entry = me.admin && programId === 'yeobeakApplications', repair = current?.repair, overview = repair ? `콜링시트 ${states[repair.calling]} · 전도일보 및 대상자 ${states[repair.daily]}` : '';
  return <section className="ya-detail-group ya-management"><h4>신청서 관리</h4>{query.error ? <LoadError error={query.error} retry={query.reload} /> : current && <>
    <p className="muted">{current.applied ? (overview || '업무 배정됨') + ' · 신청서를 삭제해도 업무 자료는 유지됩니다.' : entry ? '업무배정에서 보낼 곳을 선택해 주세요.' : '총관리자의 업무배정을 기다리고 있습니다.'}</p>
    {entry && !current.canApply && <Notice kind="warn">{repair?.blocked || '개인정보 동의를 확인할 수 없어 배정할 수 없습니다.'}</Notice>}
    <div className="actions">{entry && <Button look="primary" disabled={!current.canApply} onClick={() => setPublishing(true)}>업무배정</Button>}
      <ActionButton look="danger" confirm={'신청서를 삭제할까요?\n신청서 목록에서 제거되며, 이미 반영한 전도일보·콜링시트·대상자 자료는 유지됩니다.'} success="신청서를 삭제했습니다." onDone={onDeleted} run={() => api.write('DELETE', endpoint, { revision: current.revision })}>신청서 삭제</ActionButton></div></>}
    {publishing && current && <Publish {...{ base, endpoint, application, current, overview }} onClose={() => setPublishing(false)} onSaved={() => { query.reload(); onChanged({}); }} />}</section>;
}
function Publish({ base, endpoint, application, current, overview, onClose, onSaved }: { base: string; endpoint: string; application: Row; current: Row; overview: string; onClose: () => void; onSaved: () => void }) {
  const today = todayInSeoul(), repair = current.repair as Row | undefined, [target, setTarget] = useState(''), needsRoster = !repair || (repair.daily === 'MISSING' && ['ALL', 'DAILY'].includes(target));
  const assignment = useAssignment(base + '/entry-options', { date: today, recommend: false, enabled: !repair || repair.daily === 'MISSING', texts: { empty: '반영 일자를 선택해 주세요.', loading: '선택한 일자의 인도자 명부를 확인하고 있습니다.', applied: '', ready: '권한이 있는 구역과 해당 일자의 명부를 사용합니다.' } });
  const save = useRetrySave<Row>(request => api.write('POST', endpoint + '/apply', request), (_result, request) => { toast(destinations[request.destination] + ' 반영을 완료했습니다.', 'ok'); onClose(); onSaved(); });
  const verb = (state: string) => state === 'TRASHED' ? '복구' : '추가', actions = !repair || !target ? [] : [target !== 'DAILY' && repair.calling !== 'ACTIVE' && '콜링시트 ' + verb(repair.calling), target !== 'CALLING' && repair.daily !== 'ACTIVE' && '전도일보 및 대상자 ' + verb(repair.daily)].filter(Boolean);
  const needsBoth = repair?.daily === 'TRASHED' && target === 'CALLING', unchanged = !!repair && !!target && !actions.length;
  const help = !target ? '보낼 곳을 선택해 주세요.' : needsBoth ? '대상자를 먼저 복구하거나 전체를 선택해 주세요.' : unchanged ? '이미 등록된 자료입니다. 중복으로 추가되지 않습니다.' : repair ? actions.join(' · ') + '. 기존 등록 자료와 이력은 그대로 유지합니다.' : destinations[target] + '에 등록합니다. 이후 누락된 자료만 추가하거나 복구할 수 있습니다.';
  return <ApplicationDialog title="신청서 업무배정" className="ya-entry-dialog" onClose={onClose} locked={save.busy}><form onSubmit={event => { event.preventDefault(); void save.submit(() => ({ revision: current.revision, destination: target, ...(needsRoster ? { date: assignment.date, ...splitDistrict(assignment.district), employeeId: assignment.employee } : {}) })); }}>
    {overview && <p>{overview}</p>}<fieldset className="ya-entry-fields" disabled={save.locked}><Field label="보낼 곳 *"><Select name="destination" required value={target} options={[['', '보낼 곳 선택'], ...Object.entries(destinations)]} onValue={setTarget} /></Field>
      {needsRoster && <AssignmentFields className="ya-entry-grid" value={assignment} min={application.submittedAt?.slice(0, 10)} max={today} dateLabel="반영 일자 *" districtLabel="구역 *" employeeLabel="인도자 *" />}</fieldset>
    <Notice>{help}</Notice>{needsRoster && <p className="muted" role="status">{assignment.message}</p>}{save.error && <Notice kind="error">{save.error}</Notice>}
    <div className="actions"><Button look="primary" type="submit" disabled={save.busy || !target || needsBoth || unchanged || (needsRoster && !assignment.ready)}>{save.uncertain ? '같은 요청으로 재시도' : '업무배정'}</Button></div></form></ApplicationDialog>;
}
