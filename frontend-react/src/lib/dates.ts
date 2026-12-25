const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (year: number, month: number, day: number) => String(year).padStart(4, '0') + '-' + pad(month) + '-' + pad(day);
export const asDate = (value: string) => new Date(value + 'T00:00:00Z');
export const asIso = (date: Date) => date.toISOString().slice(0, 10);
export const todayInSeoul = () => asIso(new Date(Date.now() + 9 * 3_600_000));

export function normalizeDay(raw: string): string {
  let value = raw.trim();
  if (/^\d{8}$/.test(value)) value = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6);
  const parts = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(value);
  if (!parts || Number(parts[1]) < 1) return '';
  const iso = ymd(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  const date = asDate(iso);
  return Number.isFinite(date.getTime()) && asIso(date) === iso ? iso : '';
}

export function normalizeMonth(raw: string): string {
  const match = /^(\d{4})[-./]?(\d{1,2})$/.exec(raw.trim());
  return match ? normalizeDay(match[1] + '-' + match[2] + '-01').slice(0, 7) : '';
}

const valid = (date: Date) => date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 ? asIso(date) : '';
export const shiftDay = (value: string, days: number) => valid(new Date(asDate(value).getTime() + days * DAY));

export function shiftMonth(value: string, months: number): string {
  const date = asDate(value);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return valid(date);
}

export type PeriodKind = 'all' | 'today' | 'yesterday' | 'week' | 'lastWeek' | 'month';
export interface CalendarOptions { weekStart?: number; today?: string; maxDate?: string }

export function calendarPeriod(kind: PeriodKind, weekStart = 0, day = todayInSeoul()): [string, string] {
  if (kind === 'all') return ['', ''];
  if (kind === 'today') return [day, day];
  if (kind === 'yesterday') { const date = shiftDay(day, -1); return [date, date]; }
  const start = asDate(day);
  if (kind === 'lastWeek') start.setUTCDate(start.getUTCDate() - 7);
  const end = new Date(start);
  if (kind === 'month') {
    start.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
  } else {
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7);
    end.setTime(start.getTime() + 6 * DAY);
  }
  return [asIso(start), asIso(end)];
}

/** 선택한 기간의 시작일이 속한 주를 기준으로 이전·다음 주를 고른다. */
export function adjacentWeek(from: string, to: string, direction: number, weekStart = 0, today?: string): [string, string] {
  const [first] = calendarPeriod('week', weekStart, from || to || today);
  return calendarPeriod('week', weekStart, shiftDay(first, direction * 7));
}
