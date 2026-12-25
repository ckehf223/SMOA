import { Component, Suspense, useMemo, type ErrorInfo, type ReactNode } from 'react';
import { errorMessage } from '../api/client';
import { Button, Notice } from '../components/ui/basic';
import { ProgramCtx, useMe } from '../hooks/useSession';
import type { MenuItem } from '../types/auth';
import { Page } from '../components/layout/Page';
import { pages } from './registry';

class PageBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('화면 오류', error.message, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return <section className="panel program-load-feedback"><Notice kind="error">화면을 표시하지 못했습니다. {errorMessage(this.state.error)}</Notice>
      <Button look="small" onClick={() => this.setState({ error: null })}>다시 시도</Button></section>;
  }
}

export function ProgramPage({ program }: { program: MenuItem }) {
  const me = useMe();
  const context = useMemo(() => ({
    me, program, programId: program.programId,
    permission: me.permissions[program.programId] ?? { access: false, read: false, write: false, export: false },
  }), [me, program]);
  const Screen = pages[program.programId];
  return <ProgramCtx value={context}><PageBoundary>
    <Suspense fallback={<p className="muted program-loading" role="status">{program.name} 불러오는 중…</p>}>
      {Screen ? <Screen /> : <Page><Notice kind="warn">이 화면은 아직 React로 전환하지 않았습니다.</Notice></Page>}
    </Suspense>
  </PageBoundary></ProgramCtx>;
}
