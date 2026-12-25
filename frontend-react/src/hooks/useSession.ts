import { createContext, useContext } from 'react';
import type { Me, MenuItem, Permission } from '../types/auth';

export interface ProgramContext { me: Me; program: MenuItem; permission: Permission; programId: string }
export const SessionContext = createContext<Me | null>(null);
export const ProgramCtx = createContext<ProgramContext | null>(null);

export function useMe(): Me {
  const me = useContext(SessionContext);
  if (!me) throw new Error('로그인 정보가 없습니다.');
  return me;
}
/** 현재 화면의 메뉴 정보와 권한. */
export function useProgram(): ProgramContext {
  const context = useContext(ProgramCtx);
  if (!context) throw new Error('메뉴 정보가 없습니다.');
  return context;
}
