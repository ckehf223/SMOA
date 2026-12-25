import { useRef, useState } from 'react';
import { ApiError, errorMessage } from '../api/client';

/**
 * 완료 여부를 알 수 없는 실패(연결 끊김·서버 오류)에는 같은 요청을 다시 보내 중복 등록을 막는다.
 * 그 밖의 거절은 입력을 다시 열어 준다.
 */
export function useRetrySave<T>(send: (request: T) => Promise<unknown>, onSaved: (result: unknown, request: T) => void) {
  const pending = useRef<T | null>(null), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState('');
  async function submit(build: () => T) {
    if (busy) return;
    setError('');
    try { pending.current ??= build(); } catch (failure) { setError(errorMessage(failure)); return; }
    const request = pending.current;
    setBusy(true);
    try { onSaved(await send(request), request); } catch (failure) {
      const unknown = !(failure instanceof ApiError) || failure.status >= 500;
      if (!unknown) pending.current = null;
      setUncertain(unknown); setError(errorMessage(failure));
    }
    setBusy(false);
  }
  return { submit, busy, uncertain, error, locked: busy || uncertain };
}
