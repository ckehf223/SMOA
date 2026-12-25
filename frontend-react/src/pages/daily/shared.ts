import type { Row } from '../../types/common';

export const base = '/api/programs/dailyEvangelism', data = base + '/data';
export interface Scope { date: string; regionCode: string; districtCode: string }
export const count = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('ko-KR');
const activity: [string, string][] = [['1', '적극적 활동자'], ['2', '전도비 후원자'], ['3', '소극적 활동자'], ['4', '비활동자']];
export const activityOptions = (context: Row): [string, string][] => context.activityOptions?.length ? context.activityOptions.map((row: Row) => [String(row.status), row.name]) : activity;
/** 최신 확정일보다 이전 일보는 조회만 할 수 있다. */
export const historicalCutoff = (date: string, latest?: string | null) => latest && date < latest ? latest : null;

const plain = (name?: string) => (name || '').replace(/\s/g, '').toUpperCase();
const teacherCodes = ['CA', 'HB', 'HA', 'YD', 'BC', 'BB', 'BA', 'BS', 'SC', 'SD'], teacherNames = ['찾A', '합B', '합A', '육따', '영따', '따기', '복C', '복B', '복A', '복음방', '복신', '신카접수', '수강신청서', '수신서', '센터등록'];
export const submissionOnly = (code?: string, name?: string) => ['SC', 'SD'].includes(code || '') || ['신카접수', '수강신청서', '수신서', '센터등록'].includes(plain(name));
export const teacherStage = (stage?: Row) => teacherCodes.includes(stage?.code) || teacherNames.includes(plain(stage?.name));
