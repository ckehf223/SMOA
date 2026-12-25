import '@legacy-css/password-visibility.css';
import { useLayoutEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { DisplayControls } from './DisplayControls';
import { Icon } from '../ui/Icon';

export function useBodyClass(name: string) {
  useLayoutEffect(() => {
    document.body.classList.add(name);
    return () => document.body.classList.remove(name);
  }, [name]);
}

export function AuthFrame({ className = '', headline, text, labelledBy, children }:
  { className?: string; headline: ReactNode; text: ReactNode; labelledBy: string; children: ReactNode }) {
  useBodyClass('login-body');
  return <main className={`auth ${className}`.trim()}>
    <section className="auth-art">
      <div className="brand"><img src="/assets/smoa.svg" className="brand-mark" alt="" width="36" height="36" />
        <div><strong className="brand-name">SMOA</strong><div className="brand-sub" lang="en">ACTIVITY WORKSPACE</div></div></div>
      <div><h1>{headline}</h1><p>{text}</p></div>
      <small>계정은 관리자가 발급합니다.</small>
    </section>
    <section className="auth-card" aria-labelledby={labelledBy}>
      <div className="auth-tools"><DisplayControls id="auth" /></div>
      {children}
    </section>
  </main>;
}

export function PasswordField({ id, label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { id: string; label: string }) {
  const [visible, setVisible] = useState(false);
  const action = label + (visible ? ' 숨기기' : ' 표시');
  return <div className="field"><label className="field-label" htmlFor={id}>{label}</label>
    <div className="password-input"><input id={id} {...rest} type={visible ? 'text' : 'password'} required />
      <button type="button" className="password-visibility" aria-label={action} title={action} aria-pressed={visible} disabled={rest.disabled}
        onClick={() => setVisible(!visible)}><Icon name={visible ? 'eyeOff' : 'eye'} /></button></div></div>;
}
