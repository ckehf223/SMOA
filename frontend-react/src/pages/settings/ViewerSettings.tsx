import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import { Badge, Button, Field, LoadError, Notice } from '../../components/ui/basic';
import './viewer-settings.css';

const endpoint = '/api/admin/application-viewer';
const queryKey = ['application-viewer-settings'];
type Settings = { enabled: boolean };
type Member = { employeeId: string; name: string; username: string; district: string; group: string; changed: boolean; enabled: boolean };

export function ViewerSettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api.get<Settings>(endpoint, { signal }),
  });
  const enabled = query.data?.enabled;
  const address = new URL('/applications', window.location.origin).href;
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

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
      const result = await api.write<Settings>('PUT', endpoint, { enabled: next });
      client.setQueryData(queryKey, result);
      setMessage(result.enabled ? '공유를 시작했습니다.' : '공유를 중지했습니다.');
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel ya-viewer-settings" aria-label="여백 신청서 공유">
    {query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : enabled === undefined ?
      <Notice>공유 상태를 확인하고 있습니다.</Notice> : <>
        <div className="ya-viewer-summary">
          <div className="ya-viewer-status">
            <h3>여백 신청서 공유</h3><Badge kind={enabled ? 'ok' : ''}>{enabled ? '공유 중' : '공유 꺼짐'}</Badge>
            <Button look={enabled ? 'danger' : 'primary'} disabled={busy || query.isFetching} onClick={() => void save(!enabled)}>
              {busy ? '저장 중…' : enabled ? '공유 중지' : '공유 시작'}
            </Button>
          </div>
          <p>전체 공유가 켜져 있고 개인별로 허용된 인도자만 본인에게 배정된 신청서를 볼 수 있습니다.</p>
        </div>
        <Notice kind="warn">신청서 상세 조회와 텍스트 복사 시 전체 연락처가 표시됩니다. 첫 로그인과 초기화 후에는 정해진 초기 비밀번호로 로그인하고 바로 개인 비밀번호를 설정해 주세요.</Notice>
        <div className="ya-viewer-address">
          <a href={address} target="_blank" rel="noopener noreferrer" title="새 창에서 열람 화면 열기">{address}</a>
          <Button icon="copy" onClick={copyAddress}>주소 복사</Button>
        </div>
        {copyStatus && <p role="status" className="muted">{copyStatus}</p>}
        {error && <Notice kind="error">{error}</Notice>}
        {message && <Notice kind="ok">{message}</Notice>}
        <ViewerMembers disabled={busy} />
      </>}
  </section>;
}

function ViewerMembers({ disabled }: { disabled: boolean }) {
  const [search, setSearch] = useState(''), [allowedOnly, setAllowedOnly] = useState(false);
  const [pending, setPending] = useState<{ id: string; action: 'share' | 'reset' }>();
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const query = useQuery({
    queryKey: [...queryKey, 'members'], gcTime: 0, refetchOnWindowFocus: true,
    queryFn: ({ signal }) => api.get<Member[]>(endpoint + '/members', { signal }),
  });
  const keyword = search.trim().toLowerCase();
  const allowed = (query.data ?? []).filter(m => m.enabled);
  const rows = (allowedOnly ? allowed : query.data ?? []).filter(m => [m.username, m.district, m.group].some(value => value.toLowerCase().includes(keyword)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.username.localeCompare(b.username));
  const busy = disabled || !!pending || query.isFetching;

  async function update(member: Member, action: 'share' | 'reset') {
    if (busy) return;
    const label = [member.district, member.group, member.username].filter(Boolean).join(' · ');
    if (action === 'reset' && !window.confirm(label + ' 님의 비밀번호를 초기화할까요? 이 인도자의 접속만 종료됩니다.')) return;
    setPending({ id: member.employeeId, action });
    setMessage(''); setError('');
    try {
      if (action === 'share') {
        await api.write('PUT', endpoint + '/members/' + member.employeeId, { enabled: !member.enabled });
      } else {
        await api.write('PUT', endpoint + '/reset', { employeeId: member.employeeId });
        setMessage(label + ' 님의 비밀번호를 초기화했습니다. 개인별 공유 여부는 그대로입니다.');
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      await query.refetch();
      setPending(undefined);
    }
  }
  return <section className="ya-viewer-members" aria-label="개인별 공유 및 비밀번호 초기화">
    <div className="ya-member-heading">
      <h4>개인별 공유</h4>
      {query.data && <span role="status">허용 {allowed.length}명 / 전체 {query.data.length}명</span>}
    </div>
    <p className="muted">오늘 기준 3지역 소속 인도자입니다. 버튼을 누르면 <b>허용(O)</b>과 <b>차단(X)</b>이 바로 전환됩니다. 동명이인은 이름 뒤의 번호까지 입력해 로그인합니다.</p>
    <div className="ya-member-filter">
      <Field label="인도자 검색"><input type="search" placeholder="이름 또는 구역" autoComplete="off" value={search}
        onChange={event => setSearch(event.target.value)} /></Field>
      <label><input type="checkbox" checked={allowedOnly} onChange={event => setAllowedOnly(event.target.checked)} />허용만 보기</label>
    </div>
    {error && <Notice kind="error">{error}</Notice>}
    {message && <Notice kind="ok">{message}</Notice>}
    {query.error ? <LoadError error={query.error} retry={() => void query.refetch()} /> : !query.data ?
      <p role="status">명부를 불러오고 있습니다.</p> : !rows.length ? <p role="status">일치하는 인도자가 없습니다.</p> :
      <div className="ya-member-list">
        <div className="ya-member-labels" aria-hidden="true"><span>인도자</span><span>활성화</span><span>비밀번호</span></div>
        <ul>{rows.map(m => <li key={m.employeeId}>
          <div className="ya-member-info">
            <div><strong>{m.username}</strong><p className="muted">{[m.district || '3지역', m.group].filter(Boolean).join(' · ')}</p></div>
            <Badge kind={m.changed ? 'ok' : ''}>{m.changed ? '변경 완료' : '초기 상태'}</Badge>
          </div>
          <Button className="ya-member-access" disabled={busy} onClick={() => void update(m, 'share')}
            aria-label={m.username + ' 신청서 공유'} aria-pressed={m.enabled}
            title={m.enabled ? '신청서 열람 차단' : '신청서 열람 허용'}>
            {pending?.id === m.employeeId && pending.action === 'share' ? '…' : m.enabled ? 'O' : 'X'}
          </Button>
          <Button disabled={busy} onClick={() => void update(m, 'reset')} aria-label={m.username + ' 비밀번호 초기화'}>
            {pending?.id === m.employeeId && pending.action === 'reset' ? '처리 중' : '초기화'}
          </Button>
        </li>)}</ul>
      </div>}
  </section>;
}
