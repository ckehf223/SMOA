import { useDiscardGuard } from '../../hooks/useWorkspace';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { Badge, Button, Field, Notice, Select } from '../../components/ui/basic';
import { toast } from '../../components/ui/toast';
import { districtKey } from '../../lib/districts';
import type { Row } from '../../types/common';
import { activityOptions, count, data as url, type Scope } from './shared';

const short: Record<string, string> = { '적극적 활동자': '적극', '전도비 후원자': '후원', '소극적 활동자': '소극', 비활동자: '비활동' };
export function Roster({ scope, context, canWrite, draft, manage, onChange, onBusy, onSaved }: { scope: Scope; context: Row; manage: ReactNode; canWrite: boolean; draft: Record<string, string>; onChange: (values: Record<string, string>) => void; onBusy: (busy: boolean) => void; onSaved: () => void }) {
  const members: Row[] = context.members, [checked, setChecked] = useState<Set<string>>(new Set()), [bulk, setBulk] = useState(''), [open, setOpen] = useState(false), [error, setError] = useState(''), [saving, setSaving] = useState(false), all = useRef<HTMLInputElement>(null);
  const names = activityOptions(context), options = names.filter(([code]) => ['1', '2', '3', '4'].includes(code)), stored = (member: Row) => member.status == null ? '' : String(member.status), unsaved = Object.keys(draft).length, recorded = members.filter(member => draft[member.employeeId] || member.status != null).length, selected = members.filter(member => checked.has(member.employeeId));
  useDiscardGuard(unsaved > 0, '저장하지 않은 구성원 활동을 버리고 이동할까요?', saving);
  useEffect(() => { if (all.current) all.current.indeterminate = selected.length > 0 && selected.length < members.length; });
  async function save() {
    if (saving) return;
    setSaving(true); onBusy(true); setError('');
    try { const activities = members.map(member => ({ employeeId: member.employeeId, status: Number(draft[member.employeeId] || member.status || '4') })); await api.write('PUT', url + '/activities', { ...scope, activities }); toast(`전체 ${count(activities.length)}명 저장됨`, 'ok'); onSaved(); } catch (failure) { setError(errorMessage(failure)); }
    setSaving(false); onBusy(false);
  }
  return <section className="panel daily-activity-panel"><div className="daily-report-heading"><div className="table-section-title"><h3>구성원 활동 상태</h3>{context.excludedMemberCount > 0 && <Badge>출결 제외 {count(context.excludedMemberCount)}명</Badge>}</div>{manage}</div><form className={`daily-activity-form${open ? ' daily-roster-bulk-open' : ''}`} aria-busy={saving} onSubmit={event => { event.preventDefault(); void save(); }}>
    {canWrite && members.length > 0 && <div className="daily-save-bar"><div><small className="daily-save-scope">{[scope.date, (context.districts as Row[]).find(row => districtKey(row) === districtKey(scope))?.name].filter(Boolean).join(' · ')}</small><div className="daily-save-message" role="status">{error ? <Notice kind="error">{error}</Notice> : saving ? `전체 ${count(members.length)}명 저장 중…` : unsaved ? `${count(unsaved)}명 미저장` : '변경 사항 없음'}</div></div><Button look="primary" type="submit" disabled={saving}>{saving ? '저장 중…' : '활동 상태 저장'}</Button></div>}
    {members.length > 0 && <div className="daily-roster-toolbar"><div className="daily-roster-progress"><strong>{count(recorded)} / {count(members.length)}명 기록</strong><progress max={members.length} value={recorded} aria-label="활동 상태 기록률" /></div></div>}
    {canWrite && members.length > 0 && <><p className="muted daily-roster-tap-help">활동 종류를 누르고 저장하세요.</p><details className="daily-roster-bulk-tools" onToggle={event => { setOpen(event.currentTarget.open); if (!event.currentTarget.open) setChecked(new Set()); }}><summary>여러 명 한꺼번에 변경</summary><div className="daily-roster-bulk"><Field label="활동 종류"><Select aria-label="일괄 적용 활동 종류" value={bulk} options={[['', '활동 종류 선택'], ...options.map(([code, label]) => [code, `${code} · ${label}`] as const)]} onValue={setBulk} /></Field>
      <Button look="primary" disabled={!bulk || !selected.length} onClick={() => onChange(Object.fromEntries(selected.map(member => [member.employeeId, bulk])))}>선택 적용</Button></div><p className="muted daily-roster-bulk-help">구성원을 체크하고 선택 적용을 누르세요. 마지막에 활동 상태를 저장하면 반영됩니다.</p></details>
      <div className="daily-roster-selection"><label><input ref={all} type="checkbox" aria-label="조회된 구성원 전체 선택" checked={selected.length === members.length} onChange={event => setChecked(new Set(event.target.checked ? members.map(member => member.employeeId) : []))} /><span>조회된 구성원 전체 선택</span></label><span className="daily-roster-selected-count" role="status">선택 {count(selected.length)}명</span></div></>}
    {members.length ? <ul className={`daily-report-list daily-roster${canWrite ? ' daily-roster-selectable' : ''}`}>{members.map(member => { const id: string = member.employeeId, edited = id in draft, value = draft[id] ?? stored(member);
      return <li key={id} data-edited={edited}>{canWrite && <label className="daily-roster-check"><input type="checkbox" aria-label={member.name + ' 선택'} checked={checked.has(id)} onChange={event => { const next = new Set(checked); if (event.target.checked) next.add(id); else next.delete(id); setChecked(next); }} /></label>}<div className="daily-roster-name"><strong>{member.name}</strong>{member.className && <span className="muted">{member.className}</span>}{edited && <small className="daily-roster-edited">미저장</small>}</div>
        {canWrite ? <div className="daily-activity-choices" role="group" aria-label={member.name + ' 활동 상태'}>{options.map(([code, label]) => <button key={code} type="button" className="daily-activity-choice" data-activity-status={code} aria-pressed={code === value} aria-label={`${member.name} · ${code} · ${label}`} title={`${code} · ${label}`} onClick={() => onChange({ [id]: code })}><span className="daily-activity-choice-code" aria-hidden="true">{code}</span><span className="daily-activity-choice-label" aria-hidden="true">{short[label] || label}</span></button>)}</div> : <Badge>{names.find(([code]) => code === stored(member))?.[1] || '미기록'}</Badge>}</li>; })}</ul>
      : <p className="daily-empty">{context.excludedMemberCount ? '모든 구성원이 출결에서 제외되었습니다.' : '선택한 일자의 구역 명부가 없습니다.'}</p>}</form></section>;
}
