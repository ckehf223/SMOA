import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useMenuNavigate } from './lib/menuRouter';
import { SPRING_BUILD } from './api/readonly';
import { api, ApiError, errorMessage } from './api/client';
import { Shell } from './components/layout/Shell';
import { LoginPage } from './components/layout/LoginPage';
import { PasswordPage } from './components/layout/PasswordPage';
import { Button, Notice } from './components/ui/basic';
import { Toast } from './components/ui/toast';
import { SessionContext } from './hooks/useSession';
import { clearViewState, setViewStateAccount } from './lib/viewState';
import type { Me } from './types/auth';

export const LocalBanner = () => <div className="local-banner" role="note">[로컬 테스트 환경 · 운영 데이터 조회 전용]</div>;

export function App() {
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useMenuNavigate();
  const [expired, setExpired] = useState(false);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/api/auth/me'), staleTime: Infinity, retry: false });

  useEffect(() => {
    const signOut = () => {
      if (!client.getQueryData(['me'])) return;
      clearViewState();
      client.clear();
      setExpired(true);
    };
    const password = () => void navigate('/password');
    window.addEventListener('smoa:unauthorized', signOut);
    window.addEventListener('smoa:password-change-required', password);
    return () => {
      window.removeEventListener('smoa:unauthorized', signOut);
      window.removeEventListener('smoa:password-change-required', password);
    };
  }, [client, navigate]);
  if (me.data) setViewStateAccount(me.data.accountId);

  let content;
  if (me.isPending && !expired) content = <main className="main"><p className="muted program-loading" role="status">불러오는 중…</p></main>;
  else if (expired || (me.error instanceof ApiError && me.error.status === 401)) {
    content = <LoginPage onSuccess={async () => { await client.fetchQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/api/auth/me'), staleTime: 0 }); setExpired(false); }} />;
  } else if (!me.data) {
    content = <main className="main"><section className="panel program-load-feedback"><Notice kind="error">{errorMessage(me.error)}</Notice>
      <Button look="small" onClick={() => void me.refetch()}>다시 시도</Button></section></main>;
  } else if (me.data.passwordChangeRequired || location.pathname === '/password') content = <PasswordPage me={me.data} />;
  else content = <SessionContext value={me.data}><Shell key={me.data.accountId} /></SessionContext>;
  return <>{!SPRING_BUILD && <LocalBanner />}{content}<Toast /></>;
}
