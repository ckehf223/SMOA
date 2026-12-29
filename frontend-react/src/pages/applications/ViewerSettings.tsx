import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import { Badge, Button, Field, LoadError, Notice } from '../../components/ui/basic';
import { ApplicationDialog } from './shared';
import './viewer-settings.css';

const endpoint = '/api/admin/application-viewer';
const queryKey = ['application-viewer-settings'];
type Settings = { enabled: boolean };

export function ViewerSettings() {
  const [open, setOpen] = useState(false);
  return <>
    <Button className="ya-viewer-trigger" icon="settings" aria-haspopup="dialog" onClick={() => setOpen(true)}>공유 설정</Button>
    {open && <SettingsDialog onClose={() => setOpen(false)} />}
  </>;
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api.get<Settings>(endpoint, { signal }),
  });
  const enabled = query.data?.enabled;
  const address = new URL('/applications.html', window.location.origin).href;
  const password = useRef<HTMLInputElement>(null), confirmation = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const hint = useId();

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopyStatus('열람 주소를 복사했습니다.');
    } catch {
      setCopyStatus('주소를 길게 누르거나 선택해서 직접 복사해 주세요.');
    }
  }

  async function save(next: boolean) {
    if (busy || query.isFetching || enabled === undefined) return;
    if (!next && !window.confirm('신청서 공유를 중지할까요? 현재 접속한 인도자도 더 이상 열람할 수 없습니다.')) return;
    setMessage('');
    setError('');
    setBusy(true);
    try {
      // 비밀번호는 전송할 때만 입력에서 읽고, 조회 캐시에는 공유 상태만 남긴다.
      const result = await api.write<Settings>('PUT', endpoint, next
        ? { enabled: true, password: password.current!.value }
        : { enabled: false });
      client.setQueryData(queryKey, { enabled: result.enabled });
      setMessage(!result.enabled ? '공유를 중지했습니다.' : enabled ? '비밀번호를 변경했습니다. 다시 접속하려면 새 비밀번호가 필요합니다.' : '공유를 시작했습니다. 열람 주소와 비밀번호를 인도자에게 따로 전달해 주세요.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      if (password.current) password.current.value = '';
      if (confirmation.current) confirmation.current.value = '';
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = password.current!, repeat = confirmation.current!;
    setMessage('');
    if (input.value.trim() !== input.value || [...input.value].length < 12 || new TextEncoder().encode(input.value).length > 72) {
      setError('앞뒤 공백 없이 12자 이상, 72바이트 이내로 입력해 주세요.');
      input.focus();
    } else if (input.value !== repeat.value) {
      setError('두 비밀번호가 일치하지 않습니다.');
      repeat.focus();
    } else {
      void save(true);
    }
  }

  return <ApplicationDialog className="ya-viewer-settings" title="신청서 공유 설정" locked={busy} onClose={onClose}>
    {query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : enabled === undefined ?
      <Notice>공유 상태를 확인하고 있습니다.</Notice> : <>
        <div className="ya-viewer-summary">
          <div className="ya-viewer-status"><strong>인도자 전용 열람</strong><Badge kind={enabled ? 'ok' : ''}>{enabled ? '공유 중' : '공유 꺼짐'}</Badge></div>
          <p>비밀번호를 아는 사람은 배정 대기 건을 포함해 모든 구역의 신청서를 볼 수 있습니다. 수정과 일괄 내보내기는 할 수 없습니다.</p>
        </div>
        <Notice kind="warn">목록과 상세에는 연락처 끝 4자리만 표시합니다. <strong>텍스트 복사 시 전체 연락처가 포함됩니다.</strong> 주소와 비밀번호가 외부로 전달되면 다른 사람도 복사할 수 있습니다.</Notice>
        <div className="ya-viewer-address">
          <a href={address} target="_blank" rel="noopener noreferrer" title="새 창에서 열람 화면 열기">{address}</a>
          <Button icon="copy" onClick={copyAddress}>주소 복사</Button>
        </div>
        {copyStatus && <p role="status" className="muted">{copyStatus}</p>}
        <form onSubmit={submit} onInput={() => { setMessage(''); setError(''); }} aria-busy={busy} autoComplete="off">
          <div className="ya-viewer-inputs">
            <Field label={enabled ? '새 열람 비밀번호' : '열람 비밀번호'}>
              <input type="password" autoComplete="new-password" ref={password} aria-describedby={hint} required disabled={busy} />
            </Field>
            <Field label="비밀번호 확인">
              <input type="password" autoComplete="new-password" ref={confirmation} required disabled={busy} />
            </Field>
          </div>
          <p className="muted" id={hint}>앞뒤 공백 없이 12자 이상, 최대 72바이트</p>
          <p>공용 비밀번호로는 개인별 열람자를 구분할 수 없습니다. 비밀번호를 바꾸거나 공유를 중지하면 기존 접속이 모두 종료됩니다.</p>
          {error && <Notice kind="error">{error}</Notice>}
          {message && <Notice kind="ok">{message}</Notice>}
          <div className="ya-viewer-actions">
            {enabled && <Button look="danger" disabled={busy || query.isFetching} onClick={() => void save(false)}>공유 중지</Button>}
            <Button type="submit" look="primary" disabled={busy || query.isFetching}>{busy ? '저장 중…' : enabled ? '비밀번호 변경' : '공유 시작'}</Button>
          </div>
        </form>
      </>}
  </ApplicationDialog>;
}
