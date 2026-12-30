import { calendarPeriod } from './report-view.js';

const standardRounds = ['신규', '1차', '2차', '3차', '4차', '당일'];
const count = new Intl.NumberFormat('ko-KR').format;
const monthDay = date => date.slice(5).replace('-', '.');
const name = value => value?.replace(/\s+/g, ' ').trim() || '미입력';

export function initialReportDay(query, today) {
  const from = query.get('from'), to = query.get('to');
  if (to && today > to) return to;
  if (from && today < from) return from;
  return today;
}

export function reportQuery(query, day, weekly) {
  const params = new URLSearchParams(query);
  const [from, to] = weekly ? calendarPeriod('week', 6, day) : [day, day];
  params.set('from', from);
  params.set('to', to);
  return params;
}

// The management summary covers every matching call, including those on other pages.
export function callingReportText({ byRound, connected, totals }, query) {
  const from = query.get('from'), to = query.get('to');
  const weekly = from !== to;
  const day = '일월화수목금토'[new Date(from + 'T00:00:00Z').getUTCDay()];
  const lines = weekly
    ? ['<콜링 결과 누적 보고>', `날짜: ${monthDay(from)} ~ ${monthDay(to)} (토-금)`]
    : ['< 콜링 결과 보고 >', `날짜: ${monthDay(from)}(${day})`];
  const rounds = new Map(standardRounds.map(label => [label, { count: 0, successes: 0 }]));
  for (const row of byRound) {
    const label = row.roundLabel.replace(/콜링$/, '');
    if (!rounds.has(label)) rounds.set(label, { count: 0, successes: 0 });
    const group = rounds.get(label);
    group.count += row.count;
    group.successes += row.successes;
  }
  const roundLines = [];
  for (const [label, group] of rounds) {
    if (group.count === 0 && group.successes === 0) continue;
    roundLines.push(`✔️${label}콜링 ${count(group.count)}건 중 ${count(group.successes)}건 연결`);
  }
  if (roundLines.length) lines.push('', ...roundLines);
  if (!weekly && connected.length) {
    lines.push('');
    for (const row of connected) lines.push([row.caller, row.introducer, row.personName].map(name).join('/'));
  }
  const percent = totals.count ? Math.round(100 * totals.successes / totals.count) : 0;
  lines.push('', `🔺 총 ${count(totals.count)}건 중 ${count(totals.successes)}건 연결 (${percent}%)`);
  return lines.join('\n');
}
