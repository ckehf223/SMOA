import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, login } from '../../api/client';
import { useBodyClass, PasswordField } from './AuthFrame';

export function LoginPage({ onSuccess }: { onSuccess: () => Promise<void> }) {
  useBodyClass('login-body');
  const embedded = document.body.dataset.otpRequired;
  const policy = useQuery({ queryKey: ['otp-policy'], staleTime: Infinity,
    initialData: embedded === 'true' || embedded === 'false' ? {required:embedded === 'true'} : undefined,
    queryFn: async () => {
      const value = await api.get<{required:boolean}>('/api/auth/otp-policy');
      if (typeof value?.required !== 'boolean') throw new Error('로그인 설정을 확인할 수 없습니다.');
      return value;
    } });
  const [otpNeeded, setOtpNeeded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const otp = otpNeeded || policy.data?.required === true;
  useEffect(() => { document.title = '로그인 · SMOA'; }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    setBusy(true);
    setError('');
    try {
      await login(String(data.get('username')).trim(), String(data.get('password')), otp ? String(data.get('otp') || '') : undefined);
      await onSuccess();
      return;
    } catch (failure) {
      const { status = 0, code = '' } = failure instanceof ApiError ? failure : {};
      if (code === 'OTP_REQUIRED') setOtpNeeded(true);
      setError(status === 429 ? '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'
        : code === 'OTP_NOT_ENROLLED' ? 'OTP 등록 키 발급을 관리자에게 요청하세요.'
          : code === 'OTP_REQUIRED' ? '비밀번호와 인증 앱의 6자리 코드를 입력해 주세요.'
            : code === 'OTP_INVALID' ? '인증 앱에서 새 6자리 코드를 확인하고 다시 시도해 주세요.'
              : ['BACKEND_DOWN', 'DB_DOWN'].includes(code) ? (failure as Error).message
                : status === 401 ? '로그인 ID 또는 비밀번호가 올바르지 않습니다.' : '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      for (const name of ['password', 'otp']) { const field = form.elements.namedItem(name); if (field instanceof HTMLInputElement) field.value = ''; }
    }
    setBusy(false);
  }
  return <main className="auth login-panel">
    <section className="auth-card" aria-label="로그인">
      <h1 className="brand">
        <img src="/assets/smoa.svg" className="brand-mark" alt="" width="48" height="48" />
        <span><strong className="brand-name">SMOA</strong><span className="brand-sub" lang="en">ACTIVITY WORKSPACE</span></span>
      </h1>
      <form autoComplete="on" onSubmit={submit}>
        <label className="field" htmlFor="username"><span className="field-label">로그인 ID</span>
          <input id="username" name="username" type="text" autoComplete="username" placeholder="아이디를 입력하세요" required maxLength={32} /></label>
        <PasswordField id="password" name="password" label="비밀번호" autoComplete="current-password" placeholder="비밀번호를 입력하세요" maxLength={128} />
        {otp && <label className="field" htmlFor="otp"><span className="field-label">인증 앱 코드</span>
          <input id="otp" name="otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required placeholder="6자리 숫자" /></label>}
        {(error || policy.error) && <p className="error" role="alert">{error || (policy.error instanceof ApiError && policy.error.code === 'BACKEND_DOWN'
          ? policy.error.message : '로그인 설정을 확인할 수 없습니다. 페이지를 새로고침해 주세요.')}</p>}
        <button className="btn primary" type="submit" disabled={busy || !policy.data}>{busy ? '확인 중…' : '로그인'}</button>
      </form>
    </section>
  </main>;
}
