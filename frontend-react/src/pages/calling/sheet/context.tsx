import { callingRowState, notionCallingStatus } from '@legacy/calling-sheet-state.js';
import { createContext, useContext } from 'react';
import type { MemberOption } from '../../../components/ui/MemberPicker';
import type { Row } from '../../../types/common';
import { statusValue, type SheetStore } from './store';

export const districtPair = (row: Row) => row.districtCode ? [row.regionCode, row.districtCode].join('\u001f') : '';
export const statuses = [['NEW', '신규'], ['1차', '1차'], ['2차', '2차'], ['3차', '3차'], ['4차', '4차'], ['5차', '5차'], ['당일콜링', '당일콜링']] as const;
const statusNames = new Map<string, string>(statuses);
export const statusLabel = (value?: string) => statusNames.get(statusValue(value)) || value || '';
export const roundHeading = ({ code, label }: Row) => code === '0' ? `${label} 콜링` : label;
export const displayPhone = (row: Row): string => row.phone || (row.phoneLast4 ? `끝 ${row.phoneLast4} · 원문 확인 불가` : row.phoneUnavailable ? '원문 확인 불가' : '');
export const stamp = (attempt: Row) => [attempt.date, attempt.time ? `${Number(attempt.time.slice(0, 2))}시` : ''].filter(Boolean).join(' ');

export interface SheetContext {
  store: SheetStore; opts: Row; base: string; notion: boolean; narrow: boolean; rounds: Row[]; districts: [string, string][]; results: string[]; recent: string[];
  members: (keyword: string) => Promise<MemberOption[]>; districtName: (row: Row) => string;
  openAttempt: (row: Row, code: string, anchor: HTMLElement) => void; openHistory: (row: Row, anchor: HTMLElement, code?: string) => void; openDetails: (row: Row, anchor: HTMLElement) => void; remove: (row: Row) => Promise<boolean>;
}
export const SheetCtx = createContext<SheetContext | null>(null);
export const useSheet = () => useContext(SheetCtx)!;
export function rowState(ctx: SheetContext, row: Row) {
  const draft = ctx.store.draft(row), state = callingRowState(row, draft as never, ctx.rounds as never[]) as Row;
  return ctx.notion ? { ...state, status: notionCallingStatus(row, draft as never) } as Row : state;
}
