import { anyText as contains } from './text';
export { contains };

export const reportNumber = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toLocaleString('ko-KR');
export const percentOf = (count: number, total: number, digits = 1) =>
  Number.isFinite(count) && total > 0 ? `${(100 * count / total).toFixed(digits)}%` : '—';
export const perHour = (count: number, minutes: number) => Number.isFinite(count) && minutes > 0 ? (count * 60 / minutes).toFixed(2) : '—';
export const hoursText = (minutes: number) => !Number.isFinite(minutes) ? '—' : minutes < 60 ? `${minutes}분`
  : `${reportNumber(Math.floor(minutes / 60))}시간 ${minutes % 60}분`;
export const signedCount = (count: number, unit = '건') => Number.isFinite(count) ? (count > 0 ? '+' : '') + reportNumber(count) + unit : '—';
export const direction = (count: number) => count > 0 ? 'up' : count < 0 ? 'down' : 'even';
export const shortDate = (date: string) => date.slice(5).replace('-', '/');
export const periodLabel = (period: { from?: string | null; to?: string | null }) =>
  !period.from && !period.to ? '전체 기간' : (period.from || '전체 시작') + ' ~ ' + (period.to || '전체');
