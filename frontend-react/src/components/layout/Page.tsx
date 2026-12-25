import type { ReactNode } from 'react';
import { useProgram } from '../../hooks/useSession';
import { pageInfo } from '../../lib/pageInfo';

/** 모든 업무 화면이 같이 쓰는 제목·설명·동작 버튼 자리. */
export function Page({ actions, children, bodyClass = '' }: { actions?: ReactNode; children: ReactNode; bodyClass?: string }) {
  const { program, programId } = useProgram();
  const info = pageInfo[programId] ?? { text: '' };
  return <section className="program-page" data-program-id={programId}>
    <header className={`page-head ${info.hero ?? ''}`.trim()}><div><h1 className="page-title">{program.name}</h1>{info.text && <p>{info.text}</p>}</div>
      <div className="actions" data-page-actions>{actions}</div></header>
    <div className={`program-body ${bodyClass}`.trim()}>{children}</div>
  </section>;
}
