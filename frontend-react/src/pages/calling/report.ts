import { calendarPeriod } from '../../lib/dates';
import type { Values } from '../../lib/query';
import type { Row } from '../../types/common';

const standard = ['신규', '1차', '2차', '3차', '4차', '당일'], count = new Intl.NumberFormat('ko-KR').format, monthDay = (date: string) => date.slice(5).replace('-', '.'), name = (value?: string) => value?.replace(/\s+/g, ' ').trim() || '미입력';

/** 오늘이 조회 기간 밖이면 기간의 끝(또는 시작)을 기준일로 쓴다. */
export const initialReportDay = ({ from, to }: Values, today: string) => to && today > to ? to : from && today < from ? from : today;
/** 주간 보고는 토요일부터 금요일까지다. */
export function reportRange(day: string, weekly: boolean) { const [from, to] = weekly ? calendarPeriod('week', 6, day) : [day, day]; return { from, to }; }

export function callingReportText({ byRound, connected, totals }: Row, { from, to }: Values): string {
  const weekly = from !== to, weekday = '일월화수목금토'[new Date(from + 'T00:00:00Z').getUTCDay()];
  const lines = weekly
    ? ['<콜링 결과 누적 보고>', `날짜: ${monthDay(from)} ~ ${monthDay(to)} (토-금)`]
    : ['< 콜링 결과 보고 >', `날짜: ${monthDay(from)}(${weekday})`];
  const rounds = new Map(standard.map(label => [label, { count: 0, successes: 0 }]));
  for (const row of byRound as Row[]) {
    const label = row.roundLabel.replace(/콜링$/, ''), group = rounds.get(label) ?? { count: 0, successes: 0 };
    rounds.set(label, { count: group.count + row.count, successes: group.successes + row.successes });
  }
  const roundLines = [];
  for (const [label, group] of rounds) {
    if (group.count === 0 && group.successes === 0) continue;
    roundLines.push(`✔️${label}콜링 ${count(group.count)}건 중 ${count(group.successes)}건 연결`);
  }
  if (roundLines.length) lines.push('', ...roundLines);
  if (!weekly && connected.length) lines.push('', ...(connected as Row[]).map(row => [row.caller, row.introducer, row.personName].map(name).join('/')));
  lines.push('', `🔺 총 ${count(totals.count)}건 중 ${count(totals.successes)}건 연결 (${totals.count ? Math.round(100 * totals.successes / totals.count) : 0}%)`);
  return lines.join('\n');
}
