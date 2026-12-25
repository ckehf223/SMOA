import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errorMessage } from '../../api/client';
import { Button, Notice } from '../ui/basic';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { toast, toastError } from '../ui/toast';

/** 등록·수정 입력창. 저장이 거절되면 입력을 그대로 둔 채 이유를 보여 주고, 서버가 받아들였을 때만 닫는다. */
export function Editor({ title, children, onSave, onClose, onSaved, submitText = '저장', busyText = '저장 중…', successText = '저장되었습니다.', framed = false, className = '', fieldsClass = 'grid2 business-editor-fields', extra }: {
  title: ReactNode; children: ReactNode; onSave: (form: HTMLFormElement) => Promise<unknown>; onClose: () => void; onSaved?: () => void;
  submitText?: string; busyText?: string; successText?: string; framed?: boolean; className?: string; fieldsClass?: string; extra?: ReactNode;
}) {
  const id = useId(), [busy, setBusy] = useState(false), [error, setError] = useState(''), status = useRef<HTMLParagraphElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSave(form);
      toast(successText, 'ok');
      onSaved?.();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
      requestAnimationFrame(() => status.current?.focus());
    }
  }
  const heading = <h3 id={id}>{title}</h3>, body = <><div className={fieldsClass} inert={busy}>{children}</div>{error && <p ref={status} className="notice error" role="alert" tabIndex={-1}>{error}</p>}</>;
  return <Dialog onClose={onClose} locked={busy} className={`panel business-editor ${framed ? 'business-editor-framed' : ''} ${className}`.trim()} labelledBy={id}>
    {framed ? <header className="business-editor-head">{heading}<Button className="business-editor-close" aria-label="닫기" disabled={busy} onClick={onClose}><Icon name="close" /></Button></header> : heading}
    <form onSubmit={submit} aria-busy={busy}>{framed ? <div className="business-editor-scroll">{body}</div> : body}
      <div className="actions business-editor-actions">{extra}<Button disabled={busy} onClick={onClose}>취소</Button><Button look="primary" type="submit" icon={framed ? 'check' : undefined} disabled={busy}>{busy ? busyText : submitText}</Button></div></form></Dialog>;
}

/** 확인을 받은 뒤 실행하는 변경 버튼. 실패하면 이유만 알리고 화면 자료는 바꾸지 않는다. */
export function ActionButton({ run, confirm, success, onDone, children, disabled, ...rest }: Omit<Parameters<typeof Button>[0], 'onClick'> & {
  run: () => Promise<unknown>; confirm?: string; success?: string; onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return <Button {...rest} disabled={disabled || busy} onClick={async () => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    try { await run(); if (success) toast(success, 'ok'); onDone?.(); } catch (error) { toastError(error); }
    setBusy(false);
  }}>{children}</Button>;
}

export const formValues = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, String(value)])) as Record<string, string>;
export const FormNotice = ({ text }: { text: string }) => text ? <Notice kind="error">{text}</Notice> : null;
