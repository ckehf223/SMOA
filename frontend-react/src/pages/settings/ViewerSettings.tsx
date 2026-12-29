import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api/client';
import { Badge, Button, Field, LoadError, Notice } from '../../components/ui/basic';
import './viewer-settings.css';

const endpoint = '/api/admin/application-viewer';
const queryKey = ['application-viewer-settings'];
type Settings = { enabled: boolean; configured: boolean };
type Member = { employeeId: string; name: string; username: string; district: string; group: string; changed: boolean };

export function ViewerSettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api.get<Settings>(endpoint, { signal }),
  });
  const enabled = query.data?.enabled, configured = query.data?.configured === true;
  const address = new URL('/applications', window.location.origin).href;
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

  async function save(next: boolean, updatePassword = false) {
    if (busy || query.isFetching || enabled === undefined) return;
    if (!next && !window.confirm('신청서 공유를 중지할까요? 현재 접속한 인도자도 더 이상 열람할 수 없습니다.')) return;
    if (updatePassword && configured && !window.confirm('초기 비밀번호를 변경할까요? 개인 비밀번호는 유지되며 현재 열람 세션은 모두 종료됩니다.')) return;
    setMessage('');
    setError('');
    setBusy(true);
    try {
      // 비밀번호는 전송할 때만 입력에서 읽고, 조회 캐시에는 공유 상태만 남긴다.
      const result = await api.write<Settings>('PUT', endpoint, updatePassword
        ? { enabled: true, password: password.current!.value }
        : { enabled: next });
      client.setQueryData(queryKey, result);
      setMessage(!result.enabled ? '공유를 중지했습니다.' : enabled ? '초기 비밀번호를 변경했습니다. 개인 비밀번호는 유지됩니다.' : '공유를 시작했습니다.');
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
    if ([...input.value].length < 8) {
      setError('초기 비밀번호를 8자 이상 입력해 주세요.');
      input.focus();
    } else if (input.value !== repeat.value) {
      setError('두 비밀번호가 일치하지 않습니다.');
      repeat.focus();
    } else {
      void save(true, true);
    }
  }

  return <section className="panel ya-viewer-settings" aria-label="여백 신청서 공유">
    {query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : enabled === undefined ?
      <Notice>공유 상태를 확인하고 있습니다.</Notice> : <>
        <div className="ya-viewer-summary">
          <div className="ya-viewer-status"><h3>여백 신청서 공유</h3><Badge kind={enabled ? 'ok' : ''}>{enabled ? '공유 중' : '공유 꺼짐'}</Badge></div>
          <p>인도자는 명부에 등록된 이름으로 로그인하고 본인에게 배정된 신청서만 열람합니다. 첫 로그인과 초기화 후에는 개인 비밀번호를 설정해야 합니다.</p>
        </div>
        <Notice kind="warn">신청서 상세 조회와 텍스트 복사 시 전체 연락처가 표시됩니다. 다른 사람이 먼저 로그인하지 않도록 초기 비밀번호는 인도자에게만 안내하고 바로 변경하도록 해 주세요.</Notice>
        <div className="ya-viewer-address">
          <a href={address} target="_blank" rel="noopener noreferrer" title="새 창에서 열람 화면 열기">{address}</a>
          <Button icon="copy" onClick={copyAddress}>주소 복사</Button>
        </div>
        {copyStatus && <p role="status" className="muted">{copyStatus}</p>}
        {(!configured || enabled) && <form onSubmit={submit} onInput={() => { setMessage(''); setError(''); }} aria-busy={busy} autoComplete="off">
          <div className="ya-viewer-inputs">
            <Field label={enabled ? '새 초기 비밀번호' : '초기 비밀번호'}>
              <input type="password" autoComplete="new-password" ref={password} aria-describedby={hint} required disabled={busy} />
            </Field>
            <Field label="초기 비밀번호 확인">
              <input type="password" autoComplete="new-password" ref={confirmation} required disabled={busy} />
            </Field>
          </div>
          <p className="muted" id={hint}>8자 이상 · 기존 개인 비밀번호에는 영향을 주지 않습니다.</p>
          <div className="ya-viewer-actions">
            {enabled && <Button look="danger" disabled={busy || query.isFetching} onClick={() => void save(false)}>공유 중지</Button>}
            <Button type="submit" look="primary" disabled={busy || query.isFetching}>{busy ? '저장 중…' : enabled ? '초기 비밀번호 변경' : '공유 시작'}</Button>
          </div>
        </form>}
        {configured && !enabled && <div className="ya-viewer-actions"><p>등록한 초기 비밀번호와 개인 비밀번호는 유지됩니다.</p>
          <Button look="primary" disabled={busy || query.isFetching} onClick={() => void save(true)}>공유 시작</Button></div>}
        {error && <Notice kind="error">{error}</Notice>}
        {message && <Notice kind="ok">{message}</Notice>}
        {configured && <ViewerMembers disabled={busy} />}
      </>}
  </section>;
}

function ViewerMembers({ disabled }: { disabled: boolean }) {
  const [search, setSearch] = useState(''), [resetting, setResetting] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const query = useQuery({
    queryKey: [...queryKey, 'members'], gcTime: 0, refetchOnWindowFocus: true,
    queryFn: ({ signal }) => api.get<Member[]>(endpoint + '/members', { signal }),
  });
  const keyword = search.trim().toLowerCase();
  const rows = (query.data ?? []).filter(m => [m.username, m.district, m.group].some(value => value.toLowerCase().includes(keyword)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.username.localeCompare(b.username));
  async function reset(member: Member) {
    const label = [member.district, member.group, member.username].filter(Boolean).join(' · ');
    if (resetting || !window.confirm(label + ' 님의 비밀번호를 초기화할까요? 이 인도자의 접속만 종료됩니다.')) return;
    setResetting(member.employeeId);
    setMessage(''); setError('');
    try {
      await api.write('PUT', endpoint + '/reset', { employeeId: member.employeeId });
      setMessage(label + ' 님의 비밀번호를 초기화했습니다. 초기 비밀번호로 로그인해 주세요.');
      await query.refetch();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally { setResetting(''); }
  }
  return <section className="ya-viewer-members" aria-label="개인별 비밀번호 초기화">
    <h4>개인별 비밀번호 초기화</h4>
    <p className="muted">동명이인은 아래에 표시된 구분 번호까지 포함해 로그인합니다. 초기화 전 본인과 구역을 확인해 주세요.</p>
    <Field label="인도자 검색"><input type="search" placeholder="이름 또는 구역" autoComplete="off" value={search}
      onChange={event => setSearch(event.target.value)} /></Field>
    {error && <Notice kind="error">{error}</Notice>}
    {message && <Notice kind="ok">{message}</Notice>}
    {query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : !query.data ?
      <p role="status">명부를 불러오고 있습니다.</p> : !rows.length ? <p role="status">일치하는 인도자가 없습니다.</p> :
      <ul>{rows.map(m => <li key={m.employeeId}>
        <div><strong>{m.username}</strong><p className="muted">{[m.district, m.group].filter(Boolean).join(' · ')}</p></div>
        <Badge kind={m.changed ? 'ok' : ''}>{m.changed ? '변경 완료' : '초기 상태'}</Badge>
        <Button disabled={disabled || !!resetting || query.isFetching} onClick={() => void reset(m)}
          aria-label={m.username + ' 비밀번호 초기화'}>{resetting === m.employeeId ? '처리 중…' : '초기화'}</Button>
      </li>)}</ul>}
  </section>;
}
