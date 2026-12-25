import { useState } from 'react';
import { Button, Field } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import { Dialog } from '../../components/ui/Dialog';

/** 결과 입력·시트·만픽 문자가 같은 24시간 값을 쓴다. */
export function normalizeMeetingTime(raw: string) {
  const match = /^(\d{1,2})(?::?([0-5]\d))?$/.exec(raw.trim());
  return !match || Number(match[1]) > 23 ? '' : match[1].padStart(2, '0') + ':' + (match[2] || '00');
}
export function MeetingClock({ value, onChange, required, disabled }: { value: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false), set = (next: string) => { onChange(next); setOpen(false); };
  return <div className="field meeting-clock"><span className="field-label">만남 시간</span><div className="meeting-clock-control"><input type="text" inputMode="numeric" maxLength={5} autoComplete="off" required={required} disabled={disabled} aria-label="만남 시간" placeholder="19:30" title="24시간제 숫자 입력 (예: 19 또는 1930)" value={value}
    ref={input => input?.setCustomValidity(input.value && !normalizeMeetingTime(input.value) ? '24시간제로 입력하세요. 예: 19, 1930, 19:30' : '')} onChange={event => onChange(event.target.value)} onBlur={() => { const next = normalizeMeetingTime(value) || value; if (next !== value) onChange(next); }} />
    <button type="button" className="meeting-clock-open" aria-label="만남 시간 선택" title="시간 선택" disabled={disabled} onClick={() => setOpen(true)}><span aria-hidden="true" /></button></div>{open && <ClockDialog value={normalizeMeetingTime(value)} onPick={set} onClose={() => setOpen(false)} />}</div>;
}
function ClockDialog({ value, onPick, onClose }: { value: string; onPick: (value: string) => void; onClose: () => void }) {
  const [first, second = '00'] = value.split(':'), [hour, setHour] = useState(first), [minute, setMinute] = useState(second);
  const group = (name: string, values: string[], chosen: string, pick: (value: string) => void) => <div className={name}>{values.map(item => <Button key={item} look={item === chosen ? 'primary' : ''} aria-pressed={item === chosen} onClick={() => pick(item)}>{item}</Button>)}</div>;
  return <Dialog className="panel meeting-clock-dialog" label="만남 시간 선택" onClose={onClose}><header><b>만남 시간</b><strong aria-live="polite">{(hour || '--') + ':' + minute}</strong><Button onClick={onClose}>닫기</Button></header><p>시 · 24시간제</p>{group('meeting-clock-hours', Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')), hour, setHour)}<p>분</p>{group('meeting-clock-minutes', [...new Set(['00', '10', '15', '20', '30', '40', '45', '50', second])].sort(), minute, setMinute)}
    <footer><Button onClick={() => onPick('')}>지우기</Button><Button look="primary" disabled={!hour} onClick={() => onPick(hour + ':' + minute)}>적용</Button></footer></Dialog>;
}

export interface CallDetail { meetingDate: string; meetingTime: string; preferredPlace: string; schoolWork: string; mbti: string }
export const callDetail = (from?: Partial<CallDetail> | null): CallDetail => ({ meetingDate: from?.meetingDate || '', meetingTime: from?.meetingTime || '', preferredPlace: from?.preferredPlace || '', schoolWork: from?.schoolWork || '', mbti: from?.mbti || '' });
export const readCallDetail = (value: CallDetail): CallDetail => ({ meetingDate: value.meetingDate, meetingTime: normalizeMeetingTime(value.meetingTime), preferredPlace: value.preferredPlace.trim(), schoolWork: value.schoolWork.trim(), mbti: value.mbti.trim() });
/** 만남 정보를 입력하는 결과. 과거 표기(만남픽스)에는 입력 칸을 열지 않는다. */
export const MEETING = '만픽';
export function CallDetailFields({ value, onChange, disabled }: { value: CallDetail; onChange: (patch: Partial<CallDetail>) => void; disabled?: boolean }) {
  const text = (key: 'preferredPlace' | 'schoolWork' | 'mbti', label: string, maxLength: number) => <Field label={label}><input type="text" autoComplete="off" {...{ maxLength, disabled }} value={value[key]} onChange={event => onChange({ [key]: event.target.value })} /></Field>;
  return <div className="calling-detail-fields"><Field label="만남 일자"><DateInput label="만남 일자" min="1900-01-01" max="2100-12-31" value={value.meetingDate} disabled={disabled} onChange={meetingDate => onChange({ meetingDate })} /></Field><MeetingClock value={value.meetingTime} disabled={disabled} onChange={meetingTime => onChange({ meetingTime })} />{text('preferredPlace', '선호 장소', 200)}{text('mbti', 'MBTI', 30)}{text('schoolWork', '학교/직장정보', 200)}</div>;
}
