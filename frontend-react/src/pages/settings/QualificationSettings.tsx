import '@legacy-css/qualification-settings.css';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';
import { toast } from '../../components/ui/toast';
import { useReport } from '../../hooks/useData';
import { useProgram } from '../../hooks/useSession';
import { todayInSeoul } from '../../lib/dates';
import type { Row } from '../../types/common';

const url = '/api/programs/settings/data/qualification', slots = ['MON_AM', 'MON_PM', 'WED_AM', 'WED_PM', 'FRI_AM', 'FRI_PM'];
const words = (value: string) => (value || '').split(/[\n,]+/).map(item => item.trim()).filter(Boolean), compact = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toLowerCase();
const tendencies = [['MORNING', '참고 · 오전 확보 가능성'], ['EVENING', '참고 · 저녁 확보 가능성'], ['FLEXIBLE', '참고 · 시간 조정 가능성'], ['DIFFICULT', '참고 · 확보 어려움 가능성'], ['REVIEW', '참고 · 판단 유보'], ['EXCLUDE', '참고 · 제외 분야']] as const;
const kinds = [['ANY', '공통'], ['STUDENT', '학생'], ['WORKER', '직장·기타']] as const, External = ({ href, children }: { href: string; children: ReactNode }) => <a href={/^https?:/i.test(href) ? href : undefined} target="_blank" rel="noopener noreferrer">{children}</a>;
type Save = (rules: Row, message: string) => Promise<boolean>;

export function QualificationSettings() {
  const query = useReport<Row>(url), { permission } = useProgram(), { data } = query, [error, setError] = useState(''), busy = useRef(false);
  const save: Save = async (rules, message) => {
    if (busy.current) return false;
    busy.current = true; setError('');
    try { await api.write('PUT', url, rules); toast(message, 'ok'); query.reload(); return true; } catch (failure) { setError(errorMessage(failure)); return false; } finally { busy.current = false; }
  };
  const write = !!data?.writable && permission.write;
  return <section className="panel qualification-settings">{data ? <><h3>신청서 합자 참고 판별 기준</h3><Rules key={JSON.stringify(data.rules)} rules={data.rules} write={write} save={save} /><div role="status">{error && <Notice kind="error">{error}</Notice>}</div><hr /><Fields rules={data.rules} write={write} save={save} error={error} /><hr />
    <Travel rules={data.rules} write={write} save={save} error={error} /></> : query.error ? <LoadError error={query.error} retry={query.reload} /> : <Notice>판별 기준을 조회하는 중입니다.</Notice>}</section>;
}

function Rules({ rules: r, write, save }: { rules: Row; write: boolean; save: Save }) {
  const [ages, setAges] = useState<Row[]>(r.ages), [form, setForm] = useState({ enabled: r.enabled as boolean, max: String(r.maxTravelMinutes), valid: String(r.travelValidityDays), blockedStudentFields: r.blockedStudentFields.join(', '), blockedJobs: r.blockedJobs.join(', '), allowedStudentFields: r.allowedStudentFields.join(', '), allowedJobs: r.allowedJobs.join(', ') });
  const area = (key: 'blockedStudentFields' | 'blockedJobs' | 'allowedStudentFields' | 'allowedJobs', label: string, rows: number, hint?: string) => <Field label={label} hint={hint}><textarea rows={rows} disabled={!write} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} /></Field>;
  const age = (index: number, key: string, label: string, min: number, max: number) => <Field label={label}><input type="number" min={min} max={max} required disabled={!write} value={ages[index][key]} onChange={event => setAges(ages.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item))} /></Field>;
  const submit = (event: FormEvent) => { event.preventDefault(); void save({ ...r, enabled: form.enabled, ages: ages.map(item => ({ year: Number(item.year), minimum: Number(item.minimum), maximum: Number(item.maximum) })), maxTravelMinutes: Number(form.max), travelValidityDays: Number(form.valid),
    blockedStudentFields: words(form.blockedStudentFields), blockedJobs: words(form.blockedJobs), allowedStudentFields: words(form.allowedStudentFields), allowedJobs: words(form.allowedJobs) }, '신청서 판별 기준을 저장했습니다.'); };
  return <form onSubmit={submit}><label><input type="checkbox" checked={form.enabled} disabled={!write} onChange={event => setForm({ ...form, enabled: event.target.checked })} /> 새 신청에 합자 참고 판별 사용 (배정 여부에는 영향 없음)</label>
    <p className="muted">합자 판별은 확인용입니다. 추천인이 배정 가능한 명부 한 명과 일치하면 판별 결과와 관계없이 자동 배정합니다. 추천인이 확인되지 않거나 여러 명과 일치하면 검토 대상으로 보관합니다. 판별을 꺼도 추천인에 따른 배정은 계속됩니다.</p>
    <h4>연도별 한국나이</h4><div className="qualification-age-settings">{ages.map((_, index) => <div key={index} className="qualification-grid">{age(index, 'year', '적용 연도', 2000, 2200)}{age(index, 'minimum', '한국나이 최소', 0, 120)}{age(index, 'maximum', '한국나이 최대', 0, 120)}</div>)}</div>
    {write && <Button disabled={ages.length >= 20} onClick={() => setAges([...ages, { year: Number(ages.at(-1)?.year || 2027) + 1, minimum: 20, maximum: 30 }])}>연도 기준 추가</Button>}
    <div className="qualification-grid"><Field label="출발 역 → 강동역 최대 시간(분)"><input type="number" min={1} max={180} required disabled={!write} value={form.max} onChange={event => setForm({ ...form, max: event.target.value })} /></Field><Field label="직접 확인한 지도 자료 유효기간(일)"><input type="number" min={1} max={365} required disabled={!write} value={form.valid} onChange={event => setForm({ ...form, valid: event.target.value })} /></Field></div>
    <Notice>합자 참고 결과는 한국나이·거주지 두 항목으로 판별하며 자동 배정 조건에는 반영하지 않습니다. 학과·직종 분석과 아래 분야별 기준은 시간 확보 가능성에 대한 참고 의견입니다.</Notice>
    <div className="qualification-grid">{area('blockedStudentFields', '학생 전공 참고 제외 표현', 4, '쉼표 또는 줄바꿈으로 구분')}{area('blockedJobs', '직장·기타 참고 제외 표현', 4, '쉼표 또는 줄바꿈으로 구분')}</div>
    <details><summary>분야 참고 허용 목록</summary><p className="muted">목록을 입력하면 일치하지 않는 분야를 참고 의견에서 판단 유보로 표시합니다. 나이·거주지에 따른 최종 합자 결과에는 영향을 주지 않습니다.</p>{area('allowedStudentFields', '학생 전공 참고 허용 목록', 2)}{area('allowedJobs', '직장·기타 참고 허용 목록', 2)}</details>
    {write && <Button look="primary" type="submit">합자 판별 기준 저장</Button>}</form>;
}

function Catalogue({ rows, label, placeholder, children }: { rows: Row[]; label: string; placeholder: string; children: (row: Row) => ReactNode }) {
  const [text, setText] = useState(''), found = rows.filter(row => compact(row.label + ' ' + row.aliases.join(' ')).includes(compact(text)));
  return <><Field label={label}><input type="search" maxLength={120} placeholder={placeholder} value={text} onChange={event => setText(event.target.value)} /></Field><p className="muted" role="status">{found.length}개 중 {Math.min(found.length, 30)}개 표시{found.length > 30 && ' · 검색어를 좁혀 주세요.'}</p><div className="qualification-catalogue">{found.slice(0, 30).map(children)}</div></>;
}

interface Section { rules: Row; write: boolean; save: Save; error: string }
function Fields({ rules, write, save, error }: Section) {
  const [adding, setAdding] = useState(false);
  return <section><h4>학과·직종별 참고 의견 기준</h4><p className="muted">최종 합자 판정에 반영하지 않는 시간 확보 가능성 참고 자료입니다. 개인의 실제 시간표를 확인한 결과가 아닙니다. 참고 제외 표현은 이 표보다 우선 적용하며, 같은 우선순위에서는 더 구체적인 표현을 적용합니다.</p>
    <Catalogue rows={rules.fieldProfiles || []} label="학과·직종 기준 검색" placeholder="예: 개발자, 경영학, 대학원, 학원강사">{row => <details key={row.id}><summary>{row.label} · {tendencies.find(item => item[0] === row.tendency)?.[1] || row.tendency}</summary><p className="muted">{kinds.find(item => item[0] === row.kind)?.[1] || row.kind} · 우선순위 {row.priority}</p>
      <FieldForm row={row} write={write} onSubmit={patch => void save({ ...rules, fieldProfiles: rules.fieldProfiles.map((item: Row) => item.id === row.id ? { ...item, ...patch } : item) }, '신청서 판별 기준을 저장했습니다.')}>{row.sourceUrls.map((href: string, index: number) => <External key={href} href={href}>근거 자료 {index + 1}</External>)}{write && <Button type="submit">이 분야 기준 저장</Button>}</FieldForm></details>}</Catalogue>
    {write && <Button onClick={() => setAdding(true)}>학과·직종 기준 추가</Button>}
    {adding && <Dialog className="panel qualification-profile-dialog" label="학과·직종 기준 추가" onClose={() => setAdding(false)}><h3>학과·직종 기준 추가</h3><FieldForm write naming row={{ label: '', aliases: [], reason: '', tendency: 'REVIEW', kind: 'ANY', priority: 400 }}
      onSubmit={async patch => { if (await save({ ...rules, fieldProfiles: [...(rules.fieldProfiles || []), { id: 'custom-' + crypto.randomUUID(), ...patch, sourceUrls: [] }] }, '분야 기준을 저장했습니다.')) setAdding(false); }}>
      <p className="muted">참고 의견에만 사용하며 최종 합자 판정에는 반영하지 않습니다. 숫자가 높은 우선순위를 먼저 적용하고 참고 제외 표현은 분야별 규칙보다 우선합니다.</p>{error && <Notice kind="error">{error}</Notice>}<div className="actions"><Button look="primary" type="submit">분야 기준 저장</Button><Button look="ghost" onClick={() => setAdding(false)}>닫기</Button></div></FieldForm></Dialog>}</section>;
}
function FieldForm({ row, write, naming, onSubmit, children }: { row: Row; write: boolean; naming?: boolean; onSubmit: (patch: Row) => void; children: ReactNode }) {
  return <form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget), text = (key: string) => String(data.get(key) ?? ''); onSubmit({ ...(naming ? { label: text('label') } : {}), kind: text('kind'), priority: Number(text('priority')), tendency: text('tendency'), reason: text('reason'), aliases: words(text('aliases')) }); }}>
    {naming && <Field label="기준 이름"><input name="label" required maxLength={120} autoFocus /></Field>}<div className="qualification-grid"><Field label="적용 대상"><Select name="kind" defaultValue={row.kind} options={kinds} disabled={!write} /></Field><Field label="우선순위"><input name="priority" type="number" min={0} max={1000} required defaultValue={row.priority} disabled={!write} /></Field>
      <Field label="참고 의견 방식"><Select name="tendency" defaultValue={row.tendency} options={tendencies} disabled={!write} /></Field></div><Field label="적용 표현" hint={naming ? '쉼표 또는 줄바꿈으로 구분, 각 표현은 두 글자 이상' : undefined}><textarea name="aliases" rows={2} required maxLength={3000} defaultValue={row.aliases.join(', ')} disabled={!write} /></Field>
    <Field label="추정 이유"><textarea name="reason" rows={3} required maxLength={1000} defaultValue={row.reason} disabled={!write} /></Field>{children}</form>;
}

function Travel({ rules, write, save, error }: Section) {
  const [editing, setEditing] = useState<Row | null>(null), profiles = rules.travelProfiles as Row[], count = (type: string) => profiles.filter(row => row.basis?.type === type).length, generated = count('BASELINE_ESTIMATE'), approved = count('MAP_APPROVED');
  return <><h4>강동역 이동시간 기준 자료</h4><p className="muted">천호·천호동·천호1동·천호역, 대학명 등을 가까운 등록 역/대표역에 연결합니다. 출발 역부터 강동역까지의 대략 시간만 사용하며 집→역 도보·버스 접근시간은 제외합니다. 구 이름만 있으면 대표역임을 표시합니다. 강조 지도 지정 역은 이동 조건을 통과합니다. 위치가 불명확하면 판별 결과에 확인 필요로 표시합니다.</p>
    <p className="muted">자료: 서울교통공사·행정안전부 공개 교통자료 / <External href="https://github.com/minseok852/subway-etl">subway-etl 가공자료</External>. 버스·급행이 더 빠를 수 있어 기준 초과 예상은 판별 결과에 확인 필요로 표시합니다.</p>
    <Notice>저장된 기준 {profiles.length}개 · 지도 통과 {approved}개 · 대략 예상 {generated}개 · 직접 확인 자료 {profiles.length - generated - approved}개</Notice>
    <Catalogue rows={profiles} label="이동시간 기준 자료 검색" placeholder="예: 오금동, 군자역, 하남">{row => { const { basis } = row, pass = basis?.type === 'MAP_APPROVED'; return <details key={row.id}><summary>{row.label} · {pass ? '이동 조건 통과' : basis ? '대략 예상' : '지도 확인'} {row.checkedAt}</summary><p>적용 표현: {row.aliases.join(', ')}</p>
      {pass ? <p>근거: 2026-12-07 사용자 제공 강조 지도·생활권 기준</p> : <External href={row.sourceUrl}>{basis ? '공개 원자료 보기' : '등록한 지도 근거 열기'}</External>}{basis && <><p>자료 버전 {basis.version} · 경로 {basis.path}</p><p className="muted">{basis.notes}</p></>}
      <p>{pass ? '지도 지정 역 · 이동 조건 통과' : `출발 역 → 강동역 ${row.samples.length ? Math.max(...row.samples.map((item: Row) => item.minutes)) + '분' : '미확인'} · 집→역 접근시간 제외`}</p>
      {write && !basis && <div className="actions"><Button onClick={() => setEditing(row)}>이동시간 수정</Button><Button look="ghost" onClick={() => void save({ ...rules, travelProfiles: profiles.filter(item => item.id !== row.id) }, '신청서 판별 기준을 저장했습니다.')}>이 기준 삭제</Button></div>}</details>; }}</Catalogue>
    {!profiles.length && <Notice>아직 저장된 이동시간 기준이 없습니다.</Notice>}{write && <Button onClick={() => setEditing({})}>직접 확인한 지도 값 추가</Button>}
    {editing && <TravelEditor row={editing} error={error} onClose={() => setEditing(null)} onSave={async entry => { if (await save({ ...rules, travelProfiles: [...profiles.filter(item => item.id !== entry.id), entry] }, '지도 이동시간을 저장했습니다.')) setEditing(null); }} />}</>;
}
function TravelEditor({ row, error, onClose, onSave }: { row: Row; error: string; onClose: () => void; onSave: (entry: Row) => void }) {
  const today = todayInSeoul(), [checked, setChecked] = useState<string>(row.checkedAt || today), [problem, setProblem] = useState('');
  return <Dialog className="panel qualification-profile-dialog" label="강동역 이동시간 근거" onClose={onClose}><form onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget), text = (key: string) => String(data.get(key) ?? ''), minutes = words(text('minutes'));
    if (!minutes.length || minutes.some(value => !/^\d{1,3}$/.test(value) || Number(value) < 1 || Number(value) > 240)) return setProblem('이동시간은 1~240 사이의 분으로 입력해 주세요.');
    setProblem(''); onSave({ id: row.id || crypto.randomUUID(), label: text('label'), aliases: words(text('aliases')), sourceUrl: text('sourceUrl'), checkedAt: checked, samples: minutes.flatMap(value => slots.map(slot => ({ slot, minutes: Number(value) }))) }); }}>
    <h3>강동역 이동시간 근거</h3><Field label="기준 이름"><input name="label" required maxLength={120} defaultValue={row.label} autoFocus /></Field><Field label="해당 거주지·역 이름" hint="쉼표로 구분하며, 실제로 같은 출발 범위에 해당하는 표현만 등록하세요."><textarea name="aliases" rows={2} required defaultValue={row.aliases?.join(', ')} /></Field>
    <Field label="네이버·카카오 지도 근거 URL"><input name="sourceUrl" type="url" required defaultValue={row.sourceUrl} placeholder="https://map.naver.com/… 또는 https://map.kakao.com/…" /></Field><Field label="지도에서 확인한 날짜"><DateInput label="지도에서 확인한 날짜" value={checked} max={today} required onChange={setChecked} /></Field>
    <Field label="출발 역 → 강동역 관측 소요분"><input name="minutes" required placeholder="예: 30, 32, 35" defaultValue={row.samples?.length ? [...new Set(row.samples.map((item: Row) => item.minutes))].join(', ') : ''} /></Field>
    <p className="muted">출발 역에서 강동역까지 열차·환승 기준으로 확인합니다. 집에서 역까지 도보·버스 접근시간은 빼고, 여러 관측값을 쉼표로 입력하면 가장 긴 값을 사용합니다.</p>{(problem || error) && <Notice kind="error">{problem || error}</Notice>}
    <div className="actions"><Button look="primary" type="submit">이동시간 저장</Button><Button look="ghost" onClick={onClose}>닫기</Button></div></form></Dialog>;
}
