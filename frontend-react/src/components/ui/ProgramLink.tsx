import type { ReactNode } from 'react';
import { MenuLink } from '../../lib/menuRouter';
import { useMe } from '../../hooks/useSession';
import { queryString } from '../../lib/query';

type Query = Record<string, string | null | undefined>;
/** 열람 권한이 있는 메뉴로만 링크한다. 권한이 없으면 fallback 을 보여 준다. */
export function useProgramHref() {
  const me = useMe();
  return (programId: string, query: Query = {}) => {
    const permission = me.permissions[programId];
    if (!permission?.access || !permission.read || !me.menus.some(menu => menu.programId === programId)) return null;
    return '/' + programId + queryString(query);
  };
}
export function ProgramLink({ to, query, children, fallback = null, className }: { to: string; query?: Query; children: ReactNode; fallback?: ReactNode; className?: string }) {
  const href = useProgramHref()(to, query);
  return href ? <MenuLink className={className} to={href}>{children}</MenuLink> : fallback;
}
