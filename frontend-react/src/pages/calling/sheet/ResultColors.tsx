import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { notionColor } from '@legacy/calling-notion-views.js';
import { api, ApiError, errorMessage } from '../../../api/client';
import { Dialog, DialogHost } from '../../../components/ui/Dialog';
import { Icon } from '../../../components/ui/Icon';
import { Button } from '../../../components/ui/basic';
import type { Row } from '../../../types/common';

const palette = new Map([['gray','회색'],['brown','갈색'],['orange','주황색'],['yellow','노란색'],['green','초록색'],['blue','파란색'],['purple','보라색'],['pink','분홍색'],['red','빨간색']]);
type Popup = { anchor: HTMLElement; value?: string };
const Context = createContext<{ color: (text:string) => string; open: (target:Popup) => void } | null>(null);
export const useColors = () => useContext(Context);
const clean = (data: Row = {}) => Object.fromEntries(Object.entries(data).filter(([,color]) => palette.has(color)));

export function ResultColors({ url, initial, options, children }: { url:string; initial?:Row; options:string[]; children:ReactNode }) {
  const [values,setValues] = useState(() => clean(initial)), [target,open] = useState<Popup|null>(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState('');
  const revision = useRef(0);
  const refresh = useCallback(async (signal?:AbortSignal) => {
    const id = ++revision.current;
    const data = await api.get<Row>(url,{signal});
    if (id === revision.current && data.resultColors) setValues(clean(data.resultColors));
  },[url]);
  useEffect(() => {
    if (!initial) return;
    const controller = new AbortController();
    const focused = () => void refresh(controller.signal).catch(() => {});
    window.addEventListener('focus',focused,{signal:controller.signal});
    return () => { revision.current++; controller.abort(); };
  },[initial,refresh]);
  if (!initial) return children;
  const colorOf = (text: string) => values[text === '만남픽스' && !options.includes(text) && options.includes('만픽') ? '만픽' : text] || notionColor(text);
  const value = target?.value, title = value ? value+' 색상' : '콜링 결과 색상', previous = value && values[value] || 'default';
  const show = (next:Popup) => { setError(''); open(next); };
  async function change(color:string) {
    if (busy || !value || !options.includes(value)) return;
    setBusy(true); setError('');
    try {
      const next = await api.write<Row>('PUT',url.replace(/result-options$/, 'result-colors'),{value,color,previous});
      revision.current++; setValues(clean(next)); open(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await refresh().catch(() => {});
      setError(errorMessage(e));
    } finally { setBusy(false); }
  }
  return <Context value={{color:colorOf,open:show}}>
    {children}
    {target && <DialogHost value={target.anchor.closest('.program-page')?.querySelector<HTMLElement>('.calling-sheet-notion') ?? null}>
    <Dialog key={value ?? ''} label={title} anchor={target.anchor} preferSide backdropClose locked={busy} className="notion-popup result-colors" onClose={() => open(null)}>
      <div className="notion-popup-head"><strong>{title}</strong><button type="button" className="notion-action" aria-label="닫기" data-autofocus disabled={busy} onClick={() => open(null)}><Icon name="close"/></button></div>
      <p className="muted">같은 자료실의 모든 사용자에게 적용됩니다.</p>
      <div inert={busy} className={'result-colors-content'+(value?' result-palette':'')}>
        {value ? [...palette, ['default','기본색으로 복원']].map(([color,label]) => <button key={color} type="button" className="notion-action" aria-pressed={previous === color} onClick={() => void change(color)}>
          <span className={'calling-notion-tag '+(color === 'default'? notionColor(value):color)}>{label}</span>{previous === color && <Icon name="check" />}</button>)
        : options.map(option => <button key={option} type="button" className="notion-action" aria-label={option+' 색상 변경'} onClick={() => show({anchor:target.anchor,value:option})}><span className={'calling-notion-tag '+colorOf(option)}>{option}</span>⋯</button>)}
      </div>
      <div role="status" className="calling-result-feedback">{busy?'저장 중…':error}</div>
    </Dialog></DialogHost>}
  </Context>;
}
export function ColorSettings() {
  const colors = useColors();
  return colors && <Button look="small" className="result-color-settings" aria-haspopup="dialog" onClick={event => { event.stopPropagation(); colors.open({anchor:event.currentTarget}); }}>결과 색상</Button>;
}
export function ResultTag({ value }: { value?:string }) {
  const colors = useColors();
  return value ? <span className={'calling-notion-tag '+(colors?.color(value) ?? notionColor(value))} data-call-result-tag={value} title={value}>{value}</span> : null;
}
