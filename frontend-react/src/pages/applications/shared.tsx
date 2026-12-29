import '@legacy-css/yeobeak-applications.css';
import { useId, type ReactNode } from 'react';
import { Badge, Button } from '../../components/ui/basic';
import { Dialog } from '../../components/ui/Dialog';
import type { Row } from '../../types/common';

const dateTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const display = (value: unknown) => typeof value === 'string' && value.trim() ? value : '—';
export const submitted = (value: string | null | undefined) => { const date = new Date(value ?? ''); return Number.isNaN(date.getTime()) ? '—' : dateTime.format(date); };
export const isUnapplied = (row: Row) => !!row.manual && !row.businessApplied;
export type Changed = (outcome?: { resubmitted?: boolean; refreshDetail?: boolean }) => void;

export function assignmentLabel(row: Row): ReactNode {
  const warn = (text: string) => <Badge kind="warn">{text}</Badge>, district = display(row.districtName || row.districtCode);
  if (row.qualificationStatus === 'CALLING_ONLY') return <Badge kind="ok">콜링시트만 반영</Badge>;
  if (row.qualificationStatus === 'HOLD_DELETED') return warn('구역 보류 삭제');
  if (isUnapplied(row)) return warn('신청서 등록 · 업무 미반영');
  if (row.qualificationStatus === 'PENDING' && row.regionCode && row.districtCode) return warn(district + ' · 관리자승인 대기중');
  if (row.qualificationStatus === 'HELD') return warn('구역 보류함');
  if (row.qualificationStatus === 'CANCELLED') return warn('신청 취소 · 원본 보관');
  if (row.findingCancelled) return warn(`원본 보관 · ${district}`);
  return row.assigned ? district : warn('검토·배정 대기');
}
export function ApplicationDialog({ title, subtitle, className = '', onClose, locked, headerAction, children }: { title: string; subtitle?: string; className?: string; onClose: () => void; locked?: boolean; headerAction?: ReactNode; children: ReactNode }) {
  const id = useId();
  return <Dialog className={`panel ya-dialog ${className}`.trim()} labelledBy={id} onClose={onClose} locked={locked}><header className="ya-dialog-head"><div><h3 id={id}>{title}</h3>{subtitle !== undefined && <p>{subtitle}</p>}</div>{headerAction}<Button onClick={onClose} disabled={locked}>닫기</Button></header><div className="ya-dialog-content">{children}</div></Dialog>;
}
