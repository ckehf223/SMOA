import '@legacy-css/password.css';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage, logout } from '../../api/client';
import { clearViewState } from '../../lib/viewState';
import type { Me } from '../../types/auth';
import { Icon } from '../ui/Icon';
import { AuthFrame, PasswordField } from './AuthFrame';

export function PasswordPage({ me }: { me: Me }) {
  const client = useQueryClient(), navigate = useNavigate();
  const [next, setNext] = useState(''), [confirm, setConfirm] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next !== confirm) { setError('새 비밀번호와 확인 입력이 일치하지 않습니다.'); return; }
    setBusy(true);
    try {
      await api.write('POST', '/api/auth/password', { currentPassword: String(new FormData(event.currentTarget).get('currentPassword')), newPassword: next, confirmPassword: confirm });
      clearViewState();
      client.clear();
      window.location.replace('/login.html?passwordChanged=1');
    } catch (failure) { setError(errorMessage(failure)); }
    setBusy(false);
  }
  return <AuthFrame className="password-auth" headline={<>내 계정의<br />안전한 비밀번호.</>} text={<>현재 비밀번호를 확인한 뒤<br />새 비밀번호를 설정해 주세요.</>} labelledBy="password-heading">
    <p className="password-eyebrow">계정 설정</p>
    <h2 id="password-heading">비밀번호 변경</h2>
    <p className="intro">{me.passwordChangeRequired ? '초기화된 비밀번호로 로그인했습니다. 새 비밀번호로 변경해야 업무 화면을 이용할 수 있습니다.'
      : '변경을 완료하면 로그인 세션이 종료됩니다. 새 비밀번호로 다시 로그인해 주세요.'}</p>
    <p className="muted">{me.username}</p>
    <form autoComplete="on" onSubmit={submit}>
      <PasswordField id="current-password" name="currentPassword" label="현재 비밀번호" autoComplete="current-password" maxLength={128} />
      <PasswordField id="new-password" label="새 비밀번호" autoComplete="new-password" minLength={8} maxLength={64} aria-describedby="password-hint" value={next} onChange={event => setNext(event.target.value)} />
      <p className="muted password-hint" id="password-hint">8~64자, 영문·숫자·특수문자를 각각 포함해 주세요. 로그인 ID, 현재 비밀번호, 초기 비밀번호는 사용할 수 없습니다.</p>
      <PasswordField id="confirm-password" label="새 비밀번호 확인" autoComplete="new-password" minLength={8} maxLength={64} value={confirm} onChange={event => setConfirm(event.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <div className="password-form-actions">
        {!me.passwordChangeRequired && <button type="button" className="btn ghost" onClick={() => void navigate(-1)}>취소</button>}
        <button className="btn primary" type="submit" disabled={busy}><Icon name="lock" />비밀번호 변경</button></div>
    </form>
    <div className="password-actions"><span>다른 계정으로 이용하시나요?</span>
      <button className="btn ghost" type="button" onClick={async () => { await logout().catch(() => {}); clearViewState(); client.clear(); window.location.assign('/'); }}>로그아웃</button></div>
  </AuthFrame>;
}
