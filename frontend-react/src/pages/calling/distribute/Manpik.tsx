import { isManpikResult } from '@legacy/calling-distribute-model.js';
import { assignmentText, manpikText } from '@legacy/calling-manpik.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../../../api/client';
import { READ_ONLY_CODE } from '../../../api/readonly';
import { SamdongAccount } from '../../../components/layout/SamdongAccount';
import { Button, Field, Notice, Select } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import type { Row } from '../../../types/common';
import { MeetingClock, normalizeMeetingTime } from '../CallDetails';
import { MessageDialog } from './Messages';

interface SamdongProps { programId: string; row: Row; caller?: string; roundCode?: string; stored?: Row; details?: Row; useExport: boolean; message: (details: Row, introducerName: string) => string; preview: (text: string) => void }
/** 삼동이 양식. 이 환경에서는 입력 화면과 문자 미리보기만 쓰고 전송은 막힌다. */
function SamdongForm({ programId, row, caller, roundCode, stored, details = {}, useExport, message, preview }: SamdongProps) {
  const [open, setOpen] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(''), [account, setAccount] = useState(false), [connection, setConnection] = useState<Row | null>(null), [defaults, setDefaults] = useState<Row>({});
  const [value, setValue] = useState({ district: '', category: '노방', introducer: row.introducerName || '', leader: '', tool: '여백', style: '', day: details.meetingDate || '', clock: details.meetingTime || '' }), [busy, setBusy] = useState(false), [sent, setSent] = useState(false), form = useRef<HTMLFormElement>(null), introducer = useRef<HTMLInputElement>(null), requestId = useRef('');
  const path = `/api/programs/${programId}${useExport ? '/export' : ''}/samdong/${row.id}`, selection = { rowVersion: row.rowVersion, roundCode, attemptId: stored?.id, attemptVersion: stored?.rowVersion }, name = value.introducer.trim();
  const body = message({ ...details, meetingDate: value.day, meetingTime: normalizeMeetingTime(value.clock) }, name), send = useRef(preview); send.current = preview;
  useEffect(() => { if (open) send.current(body); }, [open, body]);
  useEffect(() => { introducer.current?.setCustomValidity(!name || name.includes('|') ? '찾기를 한 인도자 이름을 입력해 주세요.' : ''); }, [open, name]);
  const set = (patch: Partial<typeof value>) => setValue(previous => ({ ...previous, ...patch }));
  async function show() {
    setLoading(true); setError('');
    try {
      const [first, state] = await Promise.all([api.post<Row>(path, { ...selection, action: 'defaults' }), api.post<Row>('/api/auth/samdong', { action: 'status' })]);
      setDefaults(first); setConnection(state); set({ district: first.districtNumber || '', leader: first.districtLeader || '' }); setOpen(true);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === READ_ONLY_CODE) { setOpen(true); setError('조회 전용 환경이라 구역·구역장 기본값과 연결 상태를 불러오지 않았습니다. 양식과 미리보기만 확인할 수 있습니다.'); } else setError(errorMessage(failure));
    }
    requestId.current = crypto.randomUUID(); setLoading(false);
  }
  const close = () => { setOpen(false); setSent(false); setError(''); preview(message(details, row.introducerName)); };
  async function submit(event: FormEvent) {
    event.preventDefault(); event.stopPropagation();
    const time = normalizeMeetingTime(value.clock);
    if (busy) return;
    if (!(Date.parse(`${value.day}T${time}:00+09:00`) > Date.now())) return setError('현재 이후의 만남 일시를 입력하세요.');
    setBusy(true); setError('');
    try {
      const result = await api.post<Row>(path, { ...selection, action: 'prepare', version: connection?.version, requestId: requestId.current, category: value.category, districtNumber: value.district, introducerName: name, districtLeader: value.leader.trim(), meeting: value.day + ' ' + time, schoolWork: details.schoolWork, preferredPlace: details.preferredPlace, mbti: details.mbti, consultTopic: row.consultTopic, tool: value.tool.trim(), style: value.style.trim(), text: body });
      if (!result.delivered) throw new Error('전송 상태를 확인해 주세요.');
      setSent(true);
    } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  }
  if (sent) return <div className="cd-samdong"><Notice kind="success">삼동이에 보냈습니다. 텔레그램에서 그룹 만들기를 눌러 주세요.</Notice><div className="actions"><a className="btn primary small" href="https://t.me/samdong_bot" target="_blank" rel="noopener noreferrer">삼동이 열기</a><Button look="small" onClick={close}>다시 준비</Button></div></div>;
  const status = <div role="status">{loading ? '삼동이 그룹 정보를 확인하고 있습니다.' : busy ? '삼동이에게 전달하고 있습니다.' : error && <Notice kind="warn">{error}</Notice>}</div>;
  if (!open) return <div className="cd-samdong"><Button look="small primary" disabled={loading} onClick={() => void show()}>만픽 양식 보내기</Button>{status}</div>;
  const text = (key: 'leader' | 'tool' | 'style', label: string, maxLength: number, placeholder = '', required = false) => <Field label={label}><input type="text" {...{ maxLength, placeholder, required }} value={value[key]} onChange={event => set({ [key]: event.target.value })} /></Field>;
  return <div className="cd-samdong"><form ref={form} className="cd-samdong-panel" inert={busy} onSubmit={event => void submit(event)}><strong>삼동이 · 콜링 그룹 만들기</strong>
    <div className="actions"><small>{connection?.linked ? '내 텔레그램 ID ' + connection.telegramId : '처음 한 번만 내 텔레그램을 연결하세요.'}</small><Button look="small" onClick={() => setAccount(true)}>{connection?.linked ? '연동 관리' : '내 텔레그램 연동'}</Button></div>
    <div className="cd-samdong-pair"><Field label="구역"><Select required value={value.district} onValue={district => set({ district, leader: district && district === defaults.districtNumber ? defaults.districtLeader : '' })} options={[['', '구역 선택'], ...Array.from({ length: 10 }, (_, index) => [String(index + 1), index + 1 + '구역'] as const)]} /></Field><Field label="분류"><Select value={value.category} onValue={category => set({ category })} options={['노방', '소셜링']} /></Field></div>
    <div className="cd-samdong-pair"><Field label="인도자"><input ref={introducer} type="text" maxLength={60} required placeholder="찾기한 인도자" autoComplete="off" value={value.introducer} onChange={event => set({ introducer: event.target.value })} /></Field><Field label="콜링자"><input type="text" readOnly placeholder="배분 정보 없음" value={caller || ''} /></Field></div>
    {text('leader', '구역장', 60, '구역장 이름', true)}<div className="cd-samdong-pair cd-samdong-schedule"><Field label="만남일자"><DateInput required label="만남일자" value={value.day} onChange={day => set({ day })} /></Field><MeetingClock required value={value.clock} onChange={clock => set({ clock })} /></div>
    <div className="cd-samdong-pair">{text('tool', '찾기도구', 200)}{text('style', '원하는 상담사 스타일', 200, '선택 입력')}</div><strong>{`콜링. 3-${value.district || '?'} ${row.targetName}(${name || '?'}//)`}</strong>
    <div className="actions"><button type="submit" className="btn small primary" disabled={!connection?.linked}>삼동이로 보내기</button><Button look="small" onClick={close}>취소</Button></div></form>{status}{account && <SamdongAccount onChange={setConnection} onClose={() => setAccount(false)} />}</div>;
}

export interface ManpikTarget { row: Row; round: Row; draft?: Row }
/** 이 차수에 저장된 결과가 만픽(과거 표기는 만남픽스)일 때만 문자를 만든다. */
export const canExtract = ({ row, round, draft }: ManpikTarget): boolean => isManpikResult(row.roundResults?.[round.code]?.result || row.roundMigrated?.[round.code]) && (!draft || isManpikResult(draft.result));
/** 고른 배분 한 건의 문자. 이후 통화가 있어도 그 차수의 결과를 쓴다. */
export function AssignmentTextDialog({ programId, target: { row, round, draft }, useExport = false, onClose }: { programId: string; target: ManpikTarget; useExport?: boolean; onClose: () => void }) {
  const stored: Row | undefined = row.roundResults?.[round.code], source = draft || stored, write = (from: Row, call?: Row) => assignmentText(from as never, round as never, call as never) as string;
  return <MessageDialog title="만픽 추출" prefix="만픽" description={round.code + '차 · 입력된 정보만 표시합니다.'} onClose={onClose} messages={[{ name: row.targetName, text: write(row, draft), actions: preview =>
    <SamdongForm {...{ programId, row, stored, useExport, preview }} caller={round.callerName?.trim() || source?.caller} roundCode={String(round.code)} details={source?.details} message={(details, introducerName) => write({ ...row, introducerName }, { ...source, details })} /> }]} />;
}
export function ManpikDialog({ programId, rows, onClose }: { programId: string; rows: Row[]; onClose: () => void }) {
  return <MessageDialog title={`만픽 대상자 ${rows.length}명`} prefix="만픽" description="최신 결과가 만픽 또는 만남픽스인 대상자입니다." emptyText="조회 조건에 맞는 만픽 대상자가 없습니다." onClose={onClose} messages={rows.map(row => ({ name: row.targetName, text: manpikText(row as never), actions: preview =>
    <SamdongForm {...{ programId, row, preview }} useExport stored={row.latestAttempt} caller={row.assignedCallerName?.trim() || row.latestAttempt?.caller} details={row.latestAttempt?.details} message={(details, introducerName) => manpikText({ ...row, introducerName, latestAttempt: { ...row.latestAttempt, details } } as never)} /> }))} />;
}
