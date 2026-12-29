import { koreaDay } from '@legacy/calling-distribute-model.js';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { errorMessage } from '../../../api/client';
import { Button } from '../../../components/ui/basic';
import { DateInput } from '../../../components/ui/DateInput';
import { Dialog } from '../../../components/ui/Dialog';
import { copyCallingText } from '../copy';

/** 모달 뒤에 가려지는 전역 알림 대신 누른 버튼 옆에 결과를 표시한다. */
function CopyButton({ text, area, label = '복사' }: { text: string; area?: RefObject<HTMLTextAreaElement | null>; label?: string }) {
  const [notice, setNotice] = useState('');
  useEffect(() => { setNotice(''); }, [text]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function copy() {
    const copied = await copyCallingText(text, area?.current ?? null);
    if (area && area.current?.value !== text) return;
    setNotice(copied ? '복사했습니다.' : area ? '내용을 선택했습니다. 직접 복사해 주세요.' : '각 문자를 따로 복사해 주세요.');
  }
  return <><Button look={area ? 'small primary' : 'small'} disabled={!text} onClick={() => void copy()}>{label}</Button>
    {notice && <small className="muted" role="status">{notice}</small>}</>;
}
const rowsOf = (text: string) => Math.min(18, text.split('\n').length + 1);

export function DialogHead({ title, note, locked, onClose }: { title: ReactNode; note?: string; locked?: boolean; onClose: () => void }) {
  return <header className="cd-dialog-head">{note ? <div><h3>{title}</h3><small>{note}</small></div> : <h3>{title}</h3>}<Button look="small" className="cd-close" disabled={locked} onClick={onClose}>닫기</Button></header>;
}
export interface Message { name: string; text: string; actions?: (preview: (text: string) => void) => ReactNode }
interface MessagesProps { title: string; messages: Message[]; prefix?: string; description?: string; emptyText?: string; onClose: () => void }
/** 콜링 배분 문자는 화면 안에서만 만든다. 만픽 문자에는 삼동이 양식을 함께 둔다. */
export function MessageDialog({ title, messages, prefix = '콜링배분', description = '콜링자별 문자를 복사해서 보내세요.', emptyText = '보낼 배분이 없습니다.', onClose }: MessagesProps) {
  const [texts, setTexts] = useState(() => messages.map(message => message.text));
  return <Dialog className="panel cd-dialog cd-message-dialog" label={title} onClose={onClose}><DialogHead title={title} note={description} onClose={onClose} />
    {messages.length > 1 && <div className="cd-message-all"><CopyButton text={texts.join('\n\n\n')} label={messages.length + '명 모두 복사'} /></div>}
    {messages.length ? <div className="cd-message-list">{messages.map((message, index) => <MessageCard key={index} {...{ message, prefix }} text={texts[index]} onText={text => setTexts(list => list.map((item, at) => at === index ? text : item))} />)}</div> : <div className="cd-empty">{emptyText}</div>}</Dialog>;
}
function MessageCard({ message, prefix, text, onText }: { message: Message; prefix: string; text: string; onText: (text: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  return <section className="cd-message"><div className="cd-message-head"><strong>{message.name}</strong><span className="cd-message-actions"><CopyButton text={text} area={area} /></span></div>
    <textarea ref={area} className="cd-message-text" readOnly rows={rowsOf(text)} aria-label={`${message.name} ${prefix}`} value={text} />{message.actions?.(onText)}</section>;
}

/** 배분 목록의 기간·탭과 별도로 조회한다. 날짜를 바꾸는 동안에는 이전 문자를 복사할 수 없다. */
export function ResultMessageDialog({ callerName, queryKey, load, onClose }: { callerName: string; queryKey: readonly unknown[]; load: (from: string, to: string) => Promise<string>; onClose: () => void }) {
  const [from, setFrom] = useState(() => koreaDay()), [to, setTo] = useState(from), [range, setRange] = useState(false), area = useRef<HTMLTextAreaElement>(null), finish = range ? to : from, valid = !!from && !!finish && from <= finish;
  const query = useQuery({ queryKey: [...queryKey, from, finish], enabled: valid, staleTime: 0, gcTime: 0, queryFn: () => load(from, finish) });
  const text = valid && query.isSuccess && !query.isFetching ? query.data : '';
  function selectDates(start: string, end: string) {
    if (valid && start === from && end === finish) void query.refetch();
    setFrom(start); setTo(end);
  }
  const day = (offset: number) => { const next = koreaDay(new Date(), offset); setRange(false); selectDates(next, next); };
  const status = !valid ? '콜링일을 확인해 주세요.' : query.isFetching ? '콜링 결과를 조회하고 있습니다.' : query.error ? errorMessage(query.error) : text ? '' : '선택한 콜링일에 저장된 결과가 없습니다.';
  return <Dialog className="panel cd-dialog cd-message-dialog cd-result-message" label="내 콜링 문자" onClose={onClose}><DialogHead title="내 콜링 문자" note="선택한 콜링일에 진행한 결과만 표시합니다." onClose={onClose} />
    <div className="cd-result-days"><strong>콜링일</strong><Button look="small" onClick={() => day(0)}>오늘</Button><Button look="small" onClick={() => day(-1)}>어제</Button><label><input type="checkbox" checked={range} onChange={event => { setRange(event.target.checked); selectDates(from, from); }} />기간 선택</label></div>
    <div className="cd-result-dates"><span className="cd-range"><DateInput required clearOnInvalid label="콜링일" value={from} onChange={value => selectDates(value, range ? to : value)} /></span>{range && <span className="cd-range">–<DateInput required clearOnInvalid label="콜링 종료일" value={to} onChange={value => selectDates(from, value)} /></span>}</div>
    <div className="cd-message-head"><strong>{callerName}</strong><span className="cd-message-actions"><CopyButton text={text} area={area} /></span></div><div className="muted" role="status">{status}</div>
    {text && <textarea ref={area} className="cd-message-text" readOnly rows={rowsOf(text)} aria-label="콜링 결과 문자" value={text} />}</Dialog>;
}
