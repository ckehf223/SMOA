import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { asDate, asIso, normalizeDay, normalizeMonth, shiftDay, shiftMonth, todayInSeoul, ymd } from '../../lib/dates';

interface Props {
  value: string; onChange: (value: string) => void; type?: 'date' | 'month'; name?: string;
  min?: string; max?: string; required?: boolean; disabled?: boolean; readOnly?: boolean; label?: string; autoFocus?: boolean;
  /** 입력 즉시 보고서를 갱신하는 경우, 미완성 날짜로 이전 결과를 사용하지 않도록 한다. */
  clearOnInvalid?: boolean;
}
const invalidText = '실제 날짜를 연도, 월, 일 순서로 입력해 주세요.';
const weekdays = '일월화수목금토';

export function DateInput({ value, onChange, type = 'date', name, min = '', max = '', required, disabled, readOnly, label, autoFocus, clearOnInvalid }: Props) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const edit = useRef<HTMLInputElement>(null);
  const committed = useRef(value);
  if (committed.current !== value) { committed.current = value; if (text !== value) setText(value); }
  const inRange = (day: string) => !!day && (!min || day >= min) && (!max || day <= max);

  // 반대쪽 날짜나 기간 바로가기를 바꿔도 현재 입력값과 허용 범위로 다시 검사한다.
  useLayoutEffect(() => {
    const parsed = type === 'month' ? normalizeMonth(text) : normalizeDay(text);
    const outside = parsed && ((min && parsed < min) || (max && parsed > max));
    edit.current?.setCustomValidity(text.trim() && !parsed ? invalidText : outside ? '선택할 수 있는 날짜 범위를 확인해 주세요.' : '');
  }, [text, type, min, max]);

  function type_(raw: string) {
    setText(raw);
    const parsed = type === 'month' ? normalizeMonth(raw) : normalizeDay(raw);
    const invalid = !!raw.trim() && !parsed;
    const next = clearOnInvalid && !inRange(parsed) ? '' : parsed;
    if ((!invalid || clearOnInvalid) && next !== value) { committed.current = next; onChange(next); }
  }
  function commit(day: string) {
    if (day ? !inRange(day) : required) return;
    setText(day);
    committed.current = day;
    onChange(day);
    setOpen(false);
    edit.current?.focus({ preventScroll: true });
  }
  return <span className="smoa-date-control" ref={wrapper}>
    <input ref={edit} type="text" className="smoa-date-text" name={name} value={text} autoComplete="off" inputMode="numeric" spellCheck={false}
      placeholder={type === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD'} aria-label={label} required={required} disabled={disabled} readOnly={readOnly}
      autoFocus={autoFocus} onChange={event => type_(event.target.value)}
      onBlur={() => { const parsed = type === 'month' ? normalizeMonth(text) : normalizeDay(text); if (parsed) setText(parsed); }}
      onKeyDown={event => { if (event.altKey && event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); } }} />
    <button type="button" className="smoa-date-trigger" aria-label={`${label || '날짜'} 달력 열기`} aria-haspopup="dialog" aria-expanded={open}
      disabled={disabled || readOnly} onClick={event => { event.preventDefault(); setOpen(!open); }} />
    {open && <Calendar anchor={wrapper.current!} {...{ value, type, min, max, required, inRange, commit }} label={label || '날짜'}
      close={focus => { setOpen(false); if (focus) edit.current?.focus({ preventScroll: true }); }} />}
  </span>;
}

function Calendar({ anchor, value, type, min, max, required, label, inRange, commit, close }: {
  anchor: HTMLElement; value: string; type: 'date' | 'month'; min: string; max: string; required?: boolean; label: string;
  inRange: (day: string) => boolean; commit: (day: string) => void; close: (focus: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const month = type === 'month';
  const today = month ? todayInSeoul().slice(0, 7) : todayInSeoul();
  const clamp = (day: string) => min && day < min ? min : max && day > max ? max : day;
  const [cursor, setCursor] = useState(() => clamp(value || today));
  const focusPart = useRef('cursor');
  const closeRef = useRef(close);
  closeRef.current = close;

  useLayoutEffect(() => {
    const node = panel.current!;
    if (!node.matches(':popover-open')) node.showPopover?.();
    const rect = anchor.getBoundingClientRect(), width = document.documentElement.clientWidth, height = document.documentElement.clientHeight;
    node.style.left = Math.round(Math.max(8, Math.min(rect.left, width - node.offsetWidth - 8))) + 'px';
    const below = rect.bottom + 6;
    node.style.top = Math.round(below + node.offsetHeight + 8 <= height ? below : Math.max(8, rect.top - node.offsetHeight - 6)) + 'px';
    const target = focusPart.current === 'cursor' ? '[data-cursor]' : `[data-part="${focusPart.current}"]:not(:disabled)`;
    node.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
  }, [cursor, anchor]);

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.contains(target)) closeRef.current(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(true); }
    };
    const scroll = (event: Event) => { if (!panel.current?.contains(event.target as Node)) closeRef.current(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    document.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('scroll', scroll, true);
    };
  }, [anchor]);

  const visit = (day: string, part = 'cursor') => { if (day) { focusPart.current = part; setCursor(clamp(day)); } };
  const year = Number(cursor.slice(0, 4)), monthNumber = Number(cursor.slice(5, 7));
  const step = (months: number) => shiftMonth(month ? cursor + '-01' : cursor, months).slice(0, month ? 7 : 10);
  const arrow = (direction: number, part: string, glyph: string, name: string) => {
    const target = step(direction * (month ? 12 : 1)), bounded = target && clamp(target), size = month ? 4 : 7;
    return <button type="button" className="smoa-calendar-arrow" data-part={part} aria-label={name}
      disabled={!bounded || bounded.slice(0, size) === cursor.slice(0, size)} onClick={() => visit(target, part)}>{glyph}</button>;
  };
  const yearInput = <input key={year} type="number" min={min.slice(0, 4) || 1} max={max.slice(0, 4) || 9999} defaultValue={year} data-part="year" aria-label="연도"
    onChange={event => { if (event.target.value.length === 4 && event.target.validity.valid) visit(step((Number(event.target.value) - year) * 12), 'year'); }} />;

  function keys(event: KeyboardEvent) {
    const weekday = month ? 0 : asDate(cursor).getUTCDay();
    const moves: Record<string, string> = month
      ? { ArrowLeft: step(-1), ArrowRight: step(1), ArrowUp: step(-3), ArrowDown: step(3), PageUp: step(-12), PageDown: step(12) }
      : { ArrowLeft: shiftDay(cursor, -1), ArrowRight: shiftDay(cursor, 1), ArrowUp: shiftDay(cursor, -7), ArrowDown: shiftDay(cursor, 7),
        Home: shiftDay(cursor, -weekday), End: shiftDay(cursor, 6 - weekday),
        PageUp: step(event.shiftKey ? -12 : -1), PageDown: step(event.shiftKey ? 12 : 1) };
    if (!(event.key in moves)) return;
    event.preventDefault();
    visit(moves[event.key]);
  }
  let body;
  if (month) {
    body = <>
      <div className="smoa-calendar-heading month">{arrow(-1, 'prev', '‹', '이전 연도')}{yearInput}{arrow(1, 'next', '›', '다음 연도')}</div>
      <div className="smoa-calendar-months" role="group" aria-label={`${year}년 월 선택`} onKeyDown={keys}>
        {Array.from({ length: 12 }, (_, index) => {
          const key = ymd(year, index + 1, 1).slice(0, 7);
          return <button key={key} type="button" aria-pressed={key === value} disabled={!inRange(key)} tabIndex={key === cursor ? 0 : -1}
            data-cursor={key === cursor || undefined} onClick={() => commit(key)}>{index + 1}월</button>;
        })}
      </div>
    </>;
  } else {
    const first = asDate(ymd(year, monthNumber, 1)), offset = first.getUTCDay();
    body = <>
      <div className="smoa-calendar-heading">{arrow(-1, 'prev', '‹', '이전 달')}{yearInput}
        <select aria-label="월" data-part="month" value={monthNumber} onChange={event => visit(step(Number(event.target.value) - monthNumber), 'month')}>
          {Array.from({ length: 12 }, (_, index) => {
            const prefix = ymd(year, index + 1, 1).slice(0, 7);
            return <option key={index} value={index + 1} disabled={(!!min && prefix < min.slice(0, 7)) || (!!max && prefix > max.slice(0, 7))}>{index + 1}월</option>;
          })}
        </select>{arrow(1, 'next', '›', '다음 달')}</div>
      <div className="smoa-calendar-week" aria-hidden="true">{[...weekdays].map(day => <span key={day}>{day}</span>)}</div>
      <div role="grid" aria-label={`${year}년 ${monthNumber}월`} onKeyDown={keys}>
        {Array.from({ length: 6 }, (_, row) => <div key={row} className="smoa-calendar-week" role="row">
          {Array.from({ length: 7 }, (_, column) => {
            const date = new Date(first.getTime() + (row * 7 + column - offset) * 86_400_000), iso = asIso(date);
            return <button key={iso} type="button" role="gridcell" className={date.getUTCMonth() === monthNumber - 1 ? '' : 'outside'}
              aria-label={`${iso} ${weekdays[column]}요일`} aria-selected={iso === value} aria-current={iso === today ? 'date' : undefined}
              tabIndex={iso === cursor ? 0 : -1} data-cursor={iso === cursor || undefined} disabled={!inRange(iso)} onClick={() => commit(iso)}>{date.getUTCDate()}</button>;
          })}
        </div>)}
      </div>
    </>;
  }
  return createPortal(<div ref={panel} popover="manual" className="smoa-calendar" role="dialog" aria-label={`${label} 날짜 선택`}
    onClick={event => event.stopPropagation()}>{body}
    <div className="smoa-calendar-footer">
      <button type="button" className="btn small" disabled={!inRange(today)} onClick={() => commit(today)}>{month ? '이번 달' : '오늘'}</button>
      {!required && <button type="button" className="btn ghost small" onClick={() => commit('')}>비우기</button>}
    </div>
  </div>, anchor.closest('dialog') ?? document.body);
}
