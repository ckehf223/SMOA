import { useId, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { errorMessage } from '../../api/client';
import { Icon } from './Icon';

type NoticeKind = 'info' | 'ok' | 'success' | 'warn' | 'error';
export const Notice = ({ kind = 'info', children }: { kind?: NoticeKind; children: ReactNode }) => (
  <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>
);
export const Badge = ({ kind = '', children }: { kind?: string; children: ReactNode }) => <span className={`badge ${kind}`}>{children}</span>;

export function Button({ look = '', icon, className = '', children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { look?: string; icon?: string }) {
  return <button type="button" className={`btn ${look} ${className}`.replace(/\s+/g, ' ').trim()} {...rest}>{icon && <Icon name={icon} />}{children}</button>;
}

/** 라벨 안에 입력을 넣는다. 도움말은 입력 설명으로 연결된다. */
export function Field({ label, hint, children, className = '' }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={`field ${className}`.trim()}><span className="field-label">{label}</span>{children}{hint && <small className="muted">{hint}</small>}</label>;
}

export type Option = string | readonly [string | number, string];
export function Select({ options, onValue, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & { options: readonly Option[]; onValue?: (value: string) => void }) {
  return <select {...rest} onChange={event => onValue?.(event.target.value)}>
    {options.map(option => {
      const [value, text] = typeof option === 'string' ? [option, option] : option;
      return <option key={String(value)} value={value}>{text}</option>;
    })}
  </select>;
}

export function LoadError({ error, retry, previous }: { error: unknown; retry: () => void; previous?: boolean }) {
  return <section className="panel business-feedback">
    <Notice kind="error">{errorMessage(error)}</Notice>
    {previous && <p className="muted">아래에는 이전 조회 결과가 표시됩니다.</p>}
    <Button look="small" onClick={retry}>다시 조회</Button>
  </section>;
}

export function StatusTabs({ tabs, value, onChange, label, idPrefix, className = '', icons, tabClass = 'btn' }:
  { tabs: readonly (readonly [string, string])[]; value: string; onChange: (value: string) => void; label: string; idPrefix?: string; className?: string; icons?: Record<string, string>; tabClass?: string }) {
  const fallback = useId();
  const prefix = idPrefix ?? fallback;
  const glyph = (text: string) => /목표|실적/.test(text) ? 'target' : /활동|참여|주관자|인력|성장/.test(text) ? 'activity'
    : /단계|추이|시간/.test(text) ? 'flow' : /기록|체크/.test(text) ? 'file' : 'grid';
  return <div className={`${className} status-tabs status-tabs-count-${tabs.length}`.trim()} role="tablist" aria-label={label} onKeyDown={event => {
    const index = tabs.findIndex(([key]) => key === value);
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = tabs[(next + tabs.length) % tabs.length][0];
    onChange(target);
    document.getElementById(`${prefix}-${target}`)?.focus();
  }}>
    {tabs.map(([key, text]) => <button key={key} id={`${prefix}-${key}`} type="button" role="tab" className={tabClass || undefined} data-workbench-tab={tabClass ? undefined : key} aria-selected={key === value}
      tabIndex={key === value ? 0 : -1} onClick={() => onChange(key)}><Icon name={icons?.[key] ?? glyph(text)} /><span>{text}</span></button>)}
  </div>;
}
