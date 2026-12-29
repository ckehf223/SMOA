import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { Button, Field, LoadError, Notice, Select } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import { FormDate } from '../../components/form/FormDate';
import { toast } from '../../components/ui/toast';
import { useCurrentItem } from '../../hooks/useData';
import { splitDistrict } from '../../lib/districts';
import type { Row } from '../../types/common';
import { roleNames, rolePrograms } from './roles';
import { InsightCards } from './Analysis';
import { clockText, readTimeRanges } from './times';

const scores = [['1', '1 아니다'], ['2', '2 때때로'], ['3', '3 그렇다']] as const, checks = [['yes', '예'], ['no', '아니오']] as const, number = new Intl.NumberFormat('ko-KR'), maxRanges = 24;
function ReportDialog({ title, onClose, locked, children }: { title: string; onClose: () => void; locked?: boolean; children: ReactNode }) {
  const id = useId();
  return <Dialog className="record-dialog after-report-dialog" labelledBy={id} onClose={onClose} locked={locked}><div className="record-form"><h3 id={id} tabIndex={-1} data-autofocus className="after-report-heading">{title}</h3>{children}</div></Dialog>;
}

export function ReportDetail({ report, options, district, onClose, onRename }: { report: Row; options: Row; district: string; onClose: () => void; onRename?: () => void }) {
  const organizer = report.role === 'ORGANIZER', questions: string[] = organizer ? options.organizerChecks : options.participantChecks, answers = organizer ? report.organizerChecklist : report.participantScores, labels: Record<string, string> = organizer ? { true: '예', false: '아니오' } : Object.fromEntries(scores);
  const rows: [string, unknown][] = [['활동일', report.date], ['구역', district], ['타임', report.slot], ['활동 장소', report.location], ['성명', report.name], ...(organizer && report.potionName ? [['물약 포지션', report.potionName] as [string, unknown]] : [])];
  const outcomes: [string, unknown][] = organizer ? [['활동자 수', report.headcount], ['전체 찾기', report.findings], ['본인 찾기', report.personalFindings]] : [['본인 찾기', report.findings]];
  return <ReportDialog title={`${roleNames[report.role]} 사후 보고`} onClose={onClose}><InsightCards values={outcomes.map(([label, value]) => [label, value == null ? '—' : number.format(value as number)])} />
    <dl className="after-report-details">{rows.map(([label, value]) => <div key={label} className="after-report-detail-pair"><dt>{label}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl>
    <section className="after-report-detail-section"><h4>{organizer ? '주관 시간' : '활동 시간'}</h4>{report.timeRanges?.length ? <ul className="after-report-time-summary">{report.timeRanges.map((range: Row, index: number) => <li key={index}>{range.start} – {range.end}</li>)}</ul> : <p className="muted">미입력</p>}</section>
    <h4>{organizer ? '주관자 체크리스트' : '활동 체크리스트'}</h4><ol className="after-report-check-results">{questions.map((question, index) => <li key={question}><span>{question}</span><strong className="badge">{labels[String(answers?.[index])] ?? '—'}</strong></li>)}</ol>
    <section className="after-report-detail-section"><h4>{organizer ? '특이사항' : '비고'}</h4><p className="after-report-opinion">{(organizer ? report.notes : report.remarks) || '미입력'}</p></section>
    <div className="record-dialog-actions actions">{onRename && <Button onClick={onRename}>이름 수정</Button>}<Button look="primary" onClick={onClose}>닫기</Button></div></ReportDialog>;
}

export function NameCorrection({ report, labelOf, onClose, onSaved }: { report: Row; labelOf: (row: Row) => string; onClose: () => void; onSaved: () => void }) {
  const item = `/api/programs/${rolePrograms[report.role]}/items/${encodeURIComponent(report.id)}`, query = useCurrentItem<Row>(item + '/name-options'), source: Row | undefined = query.data?.source, [text, setText] = useState(''), [member, setMember] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLocaleLowerCase('ko-KR'), described = (query.data?.members as Row[] ?? []).map(row => ({ id: String(row.id), label: `${row.name} · ${labelOf(row)}${row.className ? ` · ${row.className}${String(row.className).endsWith('반') ? '' : '반'}` : ''}` }));
  const members = described.map(row => described.filter(other => other.label === row.label).length > 1 ? { ...row, label: `${row.label} · 구성원번호 ${row.id}` } : row), shown = members.filter(row => normalize(row.label).includes(normalize(text))), chosen = shown.some(row => row.id === member) ? member : '';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !chosen || !source?.activityRows) return;
    setBusy(true); setError('');
    try { const result = await api.write<Row>('POST', item + '/name', { memberId: chosen, revision: source.revision }); toast(`이름을 수정하고 활동기록 ${number.format(result.activityRows)}건에 반영했습니다.`, 'ok'); onSaved(); onClose(); } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  return <ReportDialog title={`${roleNames[report.role]} 이름 수정`} onClose={onClose} locked={busy}><form className="after-report-name-form" onSubmit={submit}>{source && <p className="after-report-name-before">{source.date} · 현재 이름: {source.name}</p>}<p className="after-report-hint">활동일 명부에서 올바른 구성원을 선택하세요. 선택한 이름과 소속을 사후 보고 및 연결된 활동기록에 함께 반영합니다.</p>
    <fieldset className="after-report-name-fields" disabled={busy || !source}><Field label="구성원 검색"><input type="search" placeholder="이름 또는 구역 검색" maxLength={80} value={text} onChange={event => setText(event.target.value)} /></Field><Field label="수정할 이름"><Select required value={chosen} options={[['', shown.length || !source ? '구성원 선택' : '검색 결과가 없습니다.'], ...shown.map(row => [row.id, row.label] as const)]} onValue={setMember} /></Field></fieldset>
    {query.error ? <LoadError error={query.error} retry={query.reload} /> : !source ? <Notice>활동일 기준 명부를 불러오는 중입니다.</Notice> : error ? <Notice kind="error">{error}</Notice> : <Notice kind={source.activityRows ? 'info' : 'warn'}>{source.activityRows ? `연결된 활동기록 ${number.format(source.activityRows)}건에도 함께 반영됩니다.` : '연결된 활동기록이 없습니다. 관리자에게 확인해 주세요.'}</Notice>}
    <div className="record-dialog-actions actions"><Button disabled={busy} onClick={onClose}>취소</Button><Button look="primary" type="submit" disabled={busy || !chosen || !source?.activityRows}>반영하기</Button></div></form></ReportDialog>;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="after-report-form-section"><legend>{title}</legend>{children}</fieldset>;
export function ReportEditor({ options, organizer, choices, scope, base, onClose, onSaved }: { options: Row; organizer: boolean; choices: (readonly [string, string])[]; scope: string; base: string; onClose: () => void; onSaved: () => void }) {
  const [ranges, setRanges] = useState([{ start: '', end: '' }]), [custom, setCustom] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), questions: string[] = organizer ? options.organizerChecks : options.participantChecks;
  const count = (name: string, label: string, required: boolean) => <Field label={label}><input name={name} inputMode="numeric" maxLength={13} pattern="[0-9]+" title="0 이상의 정수로 입력해 주세요." required={required} /></Field>, change = (index: number, patch: Partial<{ start: string; end: string }>) => setRanges(ranges.map((range, at) => at === index ? { ...range, ...patch } : range));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget), get = (name: string) => String(data.get(name) ?? '').trim(), whole = (name: string) => get(name) === '' ? null : Number(get(name)), answers = questions.map((_, index) => get('answer' + index));
    setError('');
    try {
      const timeRanges = readTimeRanges(ranges), name = get('name'), location = custom ? get('customLocation') : get('location');
      if (!name || !location) throw new Error('성명과 활동 장소를 입력해 주세요.');
      setBusy(true);
      await api.write('POST', base + '/items', { date: get('date'), slot: get('slot'), name, location, timeRanges, findings: whole('findings'), ...splitDistrict(get('district')),
        ...(organizer ? { headcount: whole('headcount'), personalFindings: whole('personalFindings'), organizerChecklist: answers.map(value => value === 'yes'), potionName: get('potionName') || null, notes: get('notes') || null } : { participantScores: answers.map(Number), remarks: get('notes') || null }) });
      toast('사후 보고를 저장했습니다.', 'ok'); onSaved(); onClose();
    } catch (failure) { setError(errorMessage(failure)); setBusy(false); }
  }
  const time = (index: number, key: 'start' | 'end', label: string) => <Field label={label}><input inputMode="numeric" maxLength={5} placeholder="00:00" autoComplete="off" required value={ranges[index][key]} onChange={event => change(index, { [key]: event.target.value })} onBlur={() => { const text = clockText(ranges[index][key]); if (text) change(index, { [key]: text }); }} /></Field>;
  return <ReportDialog title={organizer ? '주관자 보고 등록' : '활동자 보고 등록'} onClose={onClose} locked={busy}>{organizer && <p className="after-report-hint">같은 활동일·구역·타임으로 저장하면 기존 주관자 보고를 갱신합니다.</p>}<form onSubmit={submit} aria-busy={busy}><div inert={busy}>
    <Section title="활동 정보"><div className="after-report-fields"><Field label="활동일"><FormDate name="date" label="활동일" required /></Field><Field label={organizer ? '주관 타임' : '활동 타임'}><Select name="slot" required defaultValue="" options={[['', '타임 선택'], ...(options.slots as string[]).filter(slot => !organizer || slot !== '4타임')]} /></Field>
      <Field label="구역"><Select name="district" required defaultValue={scope || (choices.length === 1 ? choices[0][0] : '')} options={[['', '구역 선택'], ...choices]} /></Field><Field label="활동 장소"><Select name="location" required defaultValue="" options={[['', '활동 장소 선택'], ...options.locations, ['__custom', '직접 입력']]} onValue={value => setCustom(value === '__custom')} /></Field>
      {custom && <Field label="활동 장소 직접 입력"><input name="customLocation" maxLength={80} required autoFocus /></Field>}<Field label={organizer ? '주관자 성명' : '활동자 성명'}><input name="name" maxLength={80} autoComplete="name" required /></Field>{organizer && <Field label="물약 포지션 (선택)"><input name="potionName" maxLength={80} /></Field>}</div>
      <fieldset className="after-report-time-field"><legend>{organizer ? '주관 시간' : '활동 시간'}</legend><p className="after-report-hint">24시간제 · 1530 → 15:30</p>{ranges.map((_, index) => <div key={index} className="after-report-time-row">{time(index, 'start', '시작시간')}{time(index, 'end', '종료시간')}{index > 0 && <Button look="small" aria-label="이 활동 시간 구간 삭제" onClick={() => setRanges(ranges.filter((__, at) => at !== index))}>삭제</Button>}</div>)}
        {!organizer && <div className="after-report-time-actions"><Button disabled={ranges.length >= maxRanges} onClick={() => setRanges([...ranges, { start: '', end: '' }])}>시간 추가</Button></div>}</fieldset></Section>
    <Section title={organizer ? '주관자 체크리스트' : '활동 체크리스트'}>{questions.map((question, index) => <fieldset key={question} className="after-report-question"><legend>{index + 1}. {question}</legend><div className="after-report-choices">{(organizer ? checks : scores).map(([value, label]) => <label key={value} className="after-report-choice"><input type="radio" name={'answer' + index} value={value} required />{label}</label>)}</div></fieldset>)}</Section>
    <Section title="활동 결과"><div className="after-report-fields">{organizer && count('headcount', '활동자 수', true)}{count('findings', organizer ? '전체 찾기 건수' : '본인 찾기 건수', true)}{organizer && count('personalFindings', '본인 찾기 건수 (선택)', false)}</div><Field label={organizer ? '특이사항 (선택)' : '비고 (선택)'}><textarea name="notes" rows={3} maxLength={1500} /></Field></Section></div>
    <div role="alert">{error && <Notice kind="error">{error}</Notice>}</div><div className="record-dialog-actions actions"><Button disabled={busy} onClick={onClose}>취소</Button><Button look="primary" type="submit" disabled={busy}>{busy ? '저장 중…' : '사후 보고 저장'}</Button></div></form></ReportDialog>;
}
