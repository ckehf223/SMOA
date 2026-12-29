import { useColors } from './ResultColors';
import { notionColor } from '@legacy/calling-notion-views.js';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useContext, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../../api/client';
import { Dialog } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import type { Row } from '../../../types/common';
import { SheetCtx, useSheet } from './context';

const colors = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
export const Tag = ({ text, color = notionColor(text) as string }: { text: string; color?: string }) => <span className={'calling-notion-tag ' + color}>{text}</span>;
export const optionColor = (opts: Row, key: string, value: string): string => { const color = opts.propertyOptions?.[key]?.find((option: Row) => option.value === value)?.color; return colors.includes(color) ? color : notionColor(value); };

/** 새로 고르는 결과는 공통코드(CA02)만 쓴다. 옵션 관리는 공통코드 관리에서만 한다. */
export function useResultCodes(url: string, codes?: string[]): string[] {
  return useSuspenseQuery({ queryKey: ['calling-result-codes', url, codes?.join('\n') ?? null], staleTime: 60_000, queryFn: async ({ signal }) => {
    const values: unknown[] = codes ?? (await api.get<Row>(url, { signal })).options ?? [], list = [...new Set(values.map(value => String(value ?? '').trim()).filter(value => value && value.length <= 100))];
    if (!list.length) throw new Error('콜링 결과 공통코드를 불러오지 못했습니다. 다시 조회해 주세요.');
    return list;
  } }).data;
}
/** 기본 시트의 결과 선택. 공통코드에 없는 예전 값은 고를 수 없지만 그대로 보인다. */
export function PlainResultSelect({ value, label, onChange, required, disabled, className, autoFocus }: { value: string; label: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean; className?: string; autoFocus?: boolean }) {
  const { results } = useSheet();
  return <select aria-label={label} data-autofocus={autoFocus || undefined} {...{ value, required, disabled, className }} onChange={event => onChange(event.target.value)}><option value="">결과 선택</option>{results.map(text => <option key={text} value={text}>{text}</option>)}{value && !results.includes(value) && <option value={value} disabled hidden>{value}</option>}</select>;
}

interface Props { options?: string[]; value: string; label: string; onChange: (value: string) => void; field?: string; gridCell?: boolean; required?: boolean; disabled?: boolean; autoFocus?: boolean; placeholder?: string }
/** 공용 결과 옵션(또는 성별·장소 같은 고정 옵션)을 검색해 고른다. 예전 값은 목록에 없어도 그대로 보인다. */
export function ResultSelect({ options: own, value, label, onChange, field = 'callResult', gridCell, required, disabled, autoFocus, placeholder }: Props) {
  const shared = useColors(), sheet = useContext(SheetCtx), opts: Row = sheet?.opts ?? {}, fixed = field !== 'callResult', options: string[] = fixed ? [...new Set([...(opts.propertyOptions?.[field] ?? []).map((option: Row) => option.value), ...(value ? [value] : [])])] : own ?? sheet!.results;
  const [open, setOpen] = useState(false), button = useRef<HTMLButtonElement>(null), color = (text: string) => fixed ? optionColor(opts, field, text) : shared?.color(text) ?? notionColor(text) as string;
  return <span className={`calling-result-control${gridCell ? ' calling-result-grid-control' : ''}`}>{required && <select className="calling-result-native-value" required disabled={disabled} tabIndex={-1} aria-hidden="true" aria-label={label} value={value} onChange={() => {}} onFocus={() => button.current?.focus()} onInvalid={event => { event.preventDefault(); button.current?.focus(); setOpen(true); }}><option value="" />{value && <option value={value}>{value}</option>}</select>}<button ref={button} type="button" role="combobox" disabled={disabled} data-autofocus={autoFocus || undefined} className={`calling-result-select${gridCell ? ' calling-result-grid-select' : ''}`} title={gridCell ? undefined : value || label}
    aria-label={label + (value ? ' · ' + value : ' · 선택 안 됨')} aria-haspopup="listbox" aria-expanded={open} aria-required={required || undefined} aria-invalid={!!required && !value} onClick={() => setOpen(true)} onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); } }}>
      {value ? <Tag text={value} color={color(value)} /> : placeholder && <span className="muted">{placeholder}</span>}
      {!gridCell && <Icon name="down" />}
    </button>
    {open && <Menu anchor={gridCell ? button.current!.closest('td') ?? button.current! : button.current!} {...{ value, label, options, color, required, fixed }} onPick={text => { setOpen(false); if (text !== value) onChange(text); }} onClose={() => setOpen(false)} />}</span>;
}
function Menu({ fixed, anchor, value, label, options, color, required, onPick, onClose }: { fixed: boolean; anchor: Element; value: string; label: string; options: string[]; color: (text: string) => string; required?: boolean; onPick: (value: string) => void; onClose: () => void }) {
  const [text, setText] = useState(''), list = useRef<HTMLDivElement>(null), term = text.trim().toLocaleLowerCase(), found = options.filter(item => item.toLocaleLowerCase().includes(term));
  const palette = useColors();
  const entries = () => [...list.current!.querySelectorAll<HTMLButtonElement>('[role=option]')];
  function keys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const items = entries(), index = items.indexOf(document.activeElement as HTMLButtonElement), typing = index < 0;
    if (event.key === 'Enter' && typing) { event.preventDefault(); items[0]?.click(); return; }
    const next = event.key === 'ArrowDown' ? typing ? 0 : (index + 1) % items.length : event.key === 'ArrowUp' ? typing ? items.length - 1 : (index + items.length - 1) % items.length : !typing && event.key === 'Home' ? 0 : !typing && event.key === 'End' ? items.length - 1 : -1;
    if (next >= 0) { event.preventDefault(); items[next]?.focus(); }
  }
  return <Dialog anchor={anchor} backdropClose className="calling-result-menu calling-result-menu-compact" label={label + ' 선택'} onClose={onClose}><div style={{ display: 'contents' }} onKeyDown={keys}><div className="calling-result-search-row"><input type="search" data-autofocus maxLength={100} autoComplete="off" placeholder="옵션 검색" aria-label={label + ' 옵션 검색'} value={text} onChange={event => setText(event.target.value)} /><button type="button" className="calling-result-dismiss" aria-label="닫기" onClick={onClose}><Icon name="close" /></button></div>
    <div ref={list} role="listbox" className="calling-result-option-list" aria-label={label + ' 옵션'}>{found.map(item => {
      const option = <button key={item} type="button" role="option" tabIndex={-1} className="calling-result-option" aria-selected={item === value} onClick={() => onPick(item)}><Tag text={item} color={color(item)} />{item === value && <Icon name="check" />}</button>;
      return palette && !fixed ? <div key={item} className="calling-result-pair">{option}<button type="button" className="calling-result-more" aria-label={item+' 색상 변경'} title="색상 변경" aria-haspopup="dialog" onClick={e => palette.open({anchor:e.currentTarget,value:item})}>⋯</button></div> : option;
    })}</div>
    <p className="calling-result-feedback muted" role="status">{found.length ? '' : '일치하는 옵션이 없습니다.'}</p>
    {!required && value && <button type="button" className="calling-result-clear" onClick={() => onPick('')}>선택 해제</button>}</div></Dialog>;
}
