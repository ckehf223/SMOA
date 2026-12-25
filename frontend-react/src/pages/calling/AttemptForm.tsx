import { useId, type ReactNode } from 'react';
import { Field } from '../../components/ui/basic';
import { DateInput } from '../../components/ui/DateInput';
import type { Row } from '../../types/common';
import { callDetail, CallDetailFields, MEETING, readCallDetail, type CallDetail } from './CallDetails';

export interface AttemptValue { date: string; hour: string; caller: string; result: string; notes: string; details: CallDetail }
const now = () => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date()).split(' ');
const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));

export function firstAttempt(previous: Row | null | undefined, caller: string): AttemptValue {
  const [today, time] = now();
  return { date: previous?.date || today, hour: ((previous ? previous.time : time) || '').split(':')[0], caller: previous?.caller || caller, result: previous?.result || '', notes: previous?.notes || '', details: callDetail(previous?.result === MEETING ? previous.details : null) };
}
/** 시를 바꾸지 않았으면 저장된 분까지 그대로 보낸다. */
export function readAttempt({ date, hour, caller, result, notes, details }: AttemptValue, previous?: Row | null) {
  const padded = hour.trim().padStart(2, '0'), time: string = !hour.trim() ? '' : previous?.time?.split(':')[0] === padded ? previous!.time : padded + ':00';
  return { date, time, caller: caller.trim(), result: result.trim(), details: readCallDetail(details), notes };
}
/** 만픽이 아닌 결과로 바꾸면 만남 정보를 지운다. */
export const changeAttempt = (value: AttemptValue, patch: Partial<AttemptValue>): AttemptValue => {
  const next = { ...value, ...patch };
  return next.result === MEETING ? next : { ...next, details: callDetail() };
};

interface Props { value: AttemptValue; onChange: (patch: Partial<AttemptValue>) => void; label: string; result: ReactNode; personal?: boolean; disabled?: boolean }
/** 콜링시트·배분 내역·내 콜링이 함께 쓰는 결과 입력 칸. 저장 권한과 동작은 각 화면이 맡는다. */
export function AttemptInputs({ value, onChange, label, result, personal, disabled }: Props) {
  const id = useId();
  return <>{result}<div className="calling-sheet-attempt-fields"><Field label="차수"><input type="text" value={label} readOnly disabled={disabled} aria-label="콜링 차수" /></Field><Field label="콜링자"><input type="text" maxLength={100} required readOnly={personal} disabled={disabled} value={value.caller} onChange={event => onChange({ caller: event.target.value })} /></Field>
    <Field label="콜링 날짜"><DateInput required label="콜링 날짜" min="1900-01-01" max="2100-12-31" readOnly={personal} disabled={disabled} value={value.date} onChange={date => onChange({ date })} /></Field>
    <Field label="콜링 시간"><div className="calling-sheet-clock" role="group" aria-label="콜링 시간 (24시간제)"><input type="text" inputMode="numeric" maxLength={2} pattern="(?:[01]?[0-9]|2[0-3])" list={id} placeholder="00~23" aria-label="콜링 시 (24시간제)" disabled={disabled} value={value.hour} onChange={event => onChange({ hour: event.target.value })} /><span>시</span><datalist id={id}>{hours.map(hour => <option key={hour} value={hour} label={Number(hour) + '시'} />)}</datalist></div></Field></div>
    {value.result === MEETING && <CallDetailFields value={value.details} disabled={disabled} onChange={patch => onChange({ details: { ...value.details, ...patch } })} />}
    <Field label="이번 콜링 특이사항"><textarea rows={3} maxLength={2000} className="calling-sheet-attempt-notes" placeholder="이번 콜링에서 확인한 내용을 입력하세요." disabled={disabled} value={value.notes} onChange={event => onChange({ notes: event.target.value })} /></Field></>;
}
export const AttemptHeading = ({ title, readOnly }: { title: string; readOnly?: boolean }) => <header className="calling-sheet-attempt-heading"><h3>{title}</h3>{!readOnly && <p className="muted">결과 저장을 눌러야 반영됩니다. 닫으면 입력한 내용은 저장되지 않습니다.</p>}</header>;
