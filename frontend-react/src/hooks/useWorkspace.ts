import { createContext, useContext, useLayoutEffect, useRef } from 'react';

export interface TabSession {
  leave?: () => boolean | Promise<boolean>;
  discard: boolean;
  search: URLSearchParams;
}
export const TabContext = createContext<TabSession | null>(null);

// 다른 탭의 상세 링크가 이 화면의 조회 조건을 바꾸지 않도록 최초 주소만 사용한다.
export function useTabSearch() {
  return useContext(TabContext)!.search;
}

// 보이지 않는 Activity의 효과는 해제된다. 현재 탭만 이탈 여부를 결정한다.
export function useLeaveGuard(guard: () => boolean | Promise<boolean>) {
  const session = useContext(TabContext), current = useRef(guard);
  current.current = guard;
  useLayoutEffect(() => {
    if (!session) return;
    session.leave = () => current.current();
    return () => { delete session.leave; };
  }, [session]);
}
export function useDiscardGuard(dirty: boolean, message: string, busy = false) {
  const session = useContext(TabContext);
  useLeaveGuard(() => {
    if (busy) return false;
    if (!dirty) return true;
    if (!window.confirm(message)) return false;
    if (session) session.discard = true;
    return true;
  });
}
