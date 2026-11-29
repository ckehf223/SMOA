import { h, table } from '../js/ui.js';
import { icon } from '../js/icons.js';

const tracked = [['CB', '찾B'], ['CA', '찾A'], ['HB', '합B']];
const coverageGroups = [['active', '활동 기록'], ['inactive', '비활동만 기록'], ['missing', '기록 없음']];
const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const count = (value) => format.format(value ?? 0);
const ratio = (part, base) => base > 0 && Number.isFinite(part) ? part * 100 / base : null;
const percent = (value) => Number.isFinite(value) ? format.format(value) + '%' : '—';
const number = (value, unit = '') => Number.isFinite(value) ? count(value) + unit : '—';
const short = (date) => date.slice(5).replace('-', '/');
const change = (value, unit = '') => (value > 0 ? '+' : value < 0 ? '−' : '') + count(Math.abs(value)) + unit;

function section(title, detail, content, action, className = '') {
  return h('section', { class: ('panel dashboard-wb-panel ' + className).trim() },
    h('header', { class: 'panel-head' }, h('div', {}, h('h2', { text: title }), detail && h('p', { text: detail })), action), content);
}

function delta(value, unit, score = false) {
  const tone = value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
  return h('span', { class: 'dashboard-wb-delta', 'data-tone': tone, 'data-score-delta': score || null,
    text: change(value, unit) });
}

function track(value, max, className, label) {
  return h('progress', { class: 'dashboard-wb-track ' + className, value: Math.min(value, max), max,
    'aria-label': label, 'aria-hidden': label ? null : 'true' });
}

function measure(label, amount, detail, tone, comparison, glyph) {
  return h('article', { class: 'dashboard-wb-measure', 'data-tone': tone },
    h('h3', { text: label }, glyph ? icon(glyph) : null), h('strong', { text: amount }), h('p', { text: detail }), comparison);
}

function comparisonDetails(comparison, previous, current, unit) {
  return h('div', { class: 'dashboard-wb-comparison' },
    h('span', { text: comparison + ' ' + number(previous, unit) }),
    Number.isFinite(previous) && Number.isFinite(current) ? delta(current - previous, unit) : null);
}

function trendLine(values, label) {
  const plot = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  plot.setAttribute('viewBox', '0 0 100 30');
  plot.setAttribute('class', 'workbench-sparkline');
  plot.setAttribute('role', 'img');
  plot.setAttribute('aria-label', label + ' 최근 ' + values.length + '개 기간 ' + values.map(value => number(value)).join(', ') + '건');
  const maximum = Math.max(...values.filter(Number.isFinite), 1);
  const segments = [];
  let segment;
  for (const [index, value] of values.entries()) {
    if (!Number.isFinite(value)) { segment = null; continue; }
    if (!segment) { segment = []; segments.push(segment); }
    segment.push([3 + 94 * index / Math.max(1, values.length - 1), 27 - 23 * value / maximum]);
  }
  for (const points of segments) {
    const mark = document.createElementNS(plot.namespaceURI, points.length === 1 ? 'circle' : 'polyline');
    if (points.length === 1) {
      mark.setAttribute('cx', points[0][0]);
      mark.setAttribute('cy', points[0][1]);
      mark.setAttribute('r', 2);
    } else mark.setAttribute('points', points.map(point => point.join(',')).join(' '));
    plot.append(mark);
  }
  return plot;
}

function scoreComparison(actual, before, comparison, compareEqual) {
  const difference = Number.isFinite(actual) && Number.isFinite(before) && compareEqual ? actual - before : null;
  const relative = ratio(difference, before);
  return h('div', { class: 'dashboard-wb-score-change' },
    h('small', { class: 'dashboard-score-context', text: comparison + ' ' + number(before, '건') }),
    difference == null ? null : h('div', { class: 'dashboard-wb-score-deltas' }, delta(difference, '건', true),
      relative == null ? null : delta(relative, '%', true)));
}

function conversionCard(row) {
  const progress = ratio(row.reached, row.started);
  const title = row.from + ' → ' + row.to;
  const denominator = count(row.reached) + ' / ' + count(row.started) + '명';
  return h('article', { class: 'dashboard-wb-path-card' }, h('h3', { text: title }),
    h('div', { class: 'dashboard-wb-path-value' }, h('strong', { text: percent(progress) }), h('span', { text: denominator })),
    progress == null ? null : track(row.reached, row.started, 'dashboard-wb-path-track', title + ' ' + percent(progress)));
}

function conversionCell(item) {
  if (!item) return '—';
  const rate = ratio(item.reached, item.started);
  return h('div', { class: 'dashboard-wb-readout' },
    h('strong', { class: 'dashboard-wb-rate-mark', 'data-rate-tone': rate == null ? null : Math.min(4, Math.ceil(rate / 25)), text: percent(rate) }),
    h('small', { text: count(item.reached) + ' / ' + count(item.started) + '명' }));
}

export function performancePanels(data, mode, openPeriod, classLink, comparisonWindow) {
  const { history, classes, conversions } = data;
  const current = history.at(-1), previous = history.at(-2);
  const periodName = mode === 'month' ? '월별' : mode === 'week' ? '주별' : '기간별';
  const defaultComparison = mode === 'month' ? '전월' : mode === 'week' ? '전주' : '직전 기간';
  const matchingWindow = comparisonWindow === undefined ||
    (previous?.from === comparisonWindow?.from && previous?.to === comparisonWindow?.to);
  const comparison = matchingWindow ? comparisonWindow?.label || defaultComparison : defaultComparison + ' 전체';
  const score = h('section', { class: 'panel workbench-scoreboard dashboard-wb-stage-scoreboard', 'aria-label': '주요 단계 실적' },
    tracked.map(([key, label]) => {
      const actual = current?.counts[key];
      const before = previous?.counts[key];
      return h('article', {}, h('h2', { text: label + ' 건수' }),
        h('div', { class: 'workbench-score-value' }, h('strong', { text: number(actual) }, Number.isFinite(actual) ? h('small', { text: '건' }) : null),
          trendLine(history.map(row => row.counts[key]), label)),
        scoreComparison(actual, before, comparison, matchingWindow));
    }));
  const trend = section('최근 ' + periodName + ' 추이', '기간을 선택하면 해당 기간의 현황을 엽니다.',
    table([{ label: '기간', render: row => h('button', { type: 'button', class: 'btn small ghost',
      'aria-current': row === current ? 'date' : undefined, onclick: () => openPeriod(row),
      text: mode === 'month' ? row.from.slice(0, 7) : short(row.from) + ' ~ ' + short(row.to) }) },
    ...tracked.map(([key, label]) => ({ label, render: row => number(row.counts[key]) }))], history),
    null, 'dashboard-wb-history');
  const path = section('지역 전체 단계향상률', '조회 기간에 출발 단계에 도달한 사람 중 오늘까지 다음 단계에 도달한 비율입니다.',
    h('div', { class: 'dashboard-wb-path-grid' }, conversions.map(conversionCard)));
  const classTable = section('반별 단계 실적과 향상률', '반 이름을 선택하면 같은 기간의 반별 데이터를 엽니다.',
    table([{ label: '반', render: row => row.code ? classLink(row.code, row.name) || row.name : row.name },
      ...tracked.map(([code, label]) => ({ label, render: row => number(row.counts[code] ?? 0) })),
      ...[['찾B', '찾A'], ['찾A', '합B']].map(([start, end]) => ({ label: start + ' → ' + end, render: row =>
        conversionCell(row.conversions.find(item => item.from === start && item.to === end)) }))],
    classes, '조회 범위에 반이 없습니다.'), null, 'dashboard-wb-class-table');
  return { score, trend, path, classTable };
}

function coveragePanel({ current, previous, coverageMembers, members }, comparison) {
  const roster = coverageMembers ?? members;
  const recorded = current.active + current.inactive;
  const bar = roster > 0 ? h('div', { class: 'dashboard-wb-coverage-bar', 'aria-hidden': 'true' },
    track(recorded, roster, 'dashboard-wb-coverage-segment', null),
    track(current.active, roster, 'dashboard-wb-coverage-segment dashboard-wb-coverage-active', null)) : null;
  const legend = h('dl', { class: 'dashboard-wb-coverage-legend' }, coverageGroups.map(([key, label]) =>
    h('div', { 'data-coverage-group': key }, h('dt', { text: label }),
      h('dd', {}, h('strong', { text: number(current[key], '명') }),
        h('small', { text: comparison + ' ' + number(previous[key], '명') })))));
  return section('명부 활동기록률', '기간 중 상태가 기록된 구성원을 한 사람에 한 번씩 집계합니다.',
    h('div', { class: 'dashboard-wb-coverage-body' }, h('div', { class: 'dashboard-wb-coverage-value' },
      h('strong', { text: percent(ratio(recorded, roster)) }),
      h('span', { text: '기록 ' + count(recorded) + '명 / 현재 명부 ' + count(roster) + '명' })), bar, legend),
    null, 'dashboard-wb-coverage');
}

function channelsPanel(channels) {
  const findings = channels.reduce((sum, item) => sum + (item.findings ?? 0), 0);
  return section('분류별 참여와 찾기', '현재 명부의 참여 인원과 찾기일 기준 실적입니다. 같은 사람은 참여한 분류별로 집계됩니다.',
    table([{ key: 'name', label: '분류' }, { label: '참여 인원', render: row => number(row.workers, '명') },
      { label: '찾기 건수', render: row => number(row.findings, '건') }, { label: '찾기 비중', render: row => {
        const share = ratio(row.findings, findings);
        return h('div', { class: 'dashboard-wb-channel-share' },
          share == null ? null : track(row.findings, findings, 'dashboard-wb-channel-track', null),
          h('strong', { text: percent(share) }));
      } }], channels, '이 기간에 분류별 활동과 찾기 기록이 없습니다.'), null, 'dashboard-wb-channels');
}

function participationCards(activity) {
  const { current, channels, members, employments } = activity;
  const roster = activity.coverageMembers ?? members;
  const workersFor = (name) => channels.find(row => row.name === name)?.workers ?? 0;
  const streetWorkers = activity.streetWorkers ?? workersFor('노방');
  const cards = [
    measure('지역 활동자율', percent(ratio(current.active, roster)), '활동 ' + count(current.active) + '명 / 명부 ' + count(roster) + '명', 'regional', null, 'people'),
    measure('노방 활동자율', percent(ratio(streetWorkers, members)), '참여 ' + count(streetWorkers) + '명 / 명부 ' + count(members) + '명', 'street', null, 'activity'),
    measure('소셜링 활동자율', percent(ratio(workersFor('소셜링'), members)), '참여 ' + count(workersFor('소셜링')) + '명 / 명부 ' + count(members) + '명', 'social', null, 'activity'),
    ...['전일자', '반일자'].map((name, index) => measure(name + ' 비율', percent(ratio(employments[name] ?? 0, members)),
      count(employments[name]) + '명 / 명부 ' + count(members) + '명', index ? 'part-time' : 'full-time', null, 'people')),
  ];
  const totals = [
    Number.isFinite(activity.streetSocialWorkers) ? ['노방·소셜링 합산 참여율', percent(ratio(activity.streetSocialWorkers, members)),
      '고유 참여자 ' + count(activity.streetSocialWorkers) + '명'] : null,
    Number.isFinite(activity.workers) ? ['전체 활동 참여율', percent(ratio(activity.workers, members)), '고유 참여자 ' + count(activity.workers) + '명'] : null,
    Number.isFinite(activity.streetMinutes) ? ['노방 순활동 시간', count(Math.floor(activity.streetMinutes / 60)) + '시간 '
      + count(activity.streetMinutes % 60) + '분', activity.streetUnknownTimeCount > 0 ? '시간 미입력 ' + count(activity.streetUnknownTimeCount) + '건' : null] : null,
  ].filter(Boolean);
  return section('활동자율', '', h('div', { class: 'dashboard-wb-activity-body' },
    h('div', { class: 'dashboard-wb-rates' }, cards),
    totals.length ? h('dl', { class: 'dashboard-wb-activity-totals' }, totals.map(([title, value, note]) =>
      h('div', {}, h('dt', { text: title }), h('dd', {}, h('strong', { text: value }), note ? h('small', { text: note }) : null)))) : null),
    null, 'dashboard-wb-participation');
}

export function activityPanels({ activity }, comparison, link) {
  const { current, previous, channels } = activity;
  const windowName = comparison === '전월' ? '월별' : comparison === '전주' ? '주별' : '기간별';
  const priorRange = activity.previousFrom && activity.previousTo ? comparison + ' ' + activity.previousFrom + ' ~ ' + activity.previousTo + ' 비교 · ' : '';
  const regional = section(windowName + ' 지역활동기록', priorRange + '기간 중 상태 1~3을 기록한 인원을 활동자로 집계합니다.',
    h('div', { class: 'dashboard-wb-regional' }, [
      ['활동자', current.active, previous.active, 'regional'],
      ['비활동자', current.inactive + current.missing, previous.inactive + previous.missing, 'inactive'],
    ].map(([label, value, prior, tone]) => measure(label, number(value, '명'), null, tone,
      comparisonDetails(comparison, prior, value, '명')))), link, 'dashboard-wb-regional-panel');
  return [coveragePanel(activity, comparison), channelsPanel(channels), participationCards(activity), regional];
}

function goalCard(row) {
  const actual = row.configured ? row.compared : row.allActual;
  const registered = row.target != null;
  const rate = ratio(actual, row.target);
  const tone = !registered ? 'unset' : row.target === 0 ? 'zero' : row.remaining === 0 ? 'complete' : 'remaining';
  const status = !registered ? '기간 목표 미설정' : row.target === 0 ? '목표 0건' :
    row.remaining === 0 ? '구역 목표 달성' : '구역별 총 ' + count(row.remaining) + '건 남음';
  return h('article', { class: 'dashboard-stage-card dashboard-wb-goal-card', 'data-goal-tone': tone },
    h('h3', { class: 'dashboard-stage-title', text: row.stage }, h('small', { text: row.configured ? count(row.configured) + '구역 목표' : '미설정' })),
    h('div', { class: 'dashboard-stage-values' }, h('strong', { text: number(actual) },
      h('small', { text: row.configured ? '목표 구역 실적' : '전체 실적' })), h('span', { text: '/' }),
      h('div', { text: number(row.target) }, h('small', { text: '목표' }))),
    h('div', { class: 'dashboard-wb-goal-result' }, h('strong', { text: percent(rate) }), h('span', { text: status })),
    rate == null ? null : track(actual, row.target, 'dashboard-wb-goal-track', row.stage + ' 목표 달성률 ' + percent(rate)));
}

export function goalPanels(data, link, districtLink) {
  const { gaps, goals, achieved } = data;
  const summary = '달성 ' + count(achieved) + '개 · 미달 ' + count(gaps.length) + '개';
  const shortages = gaps.length ? table([{ label: '구역', render: row => row.regionCode && row.districtCode ? districtLink?.(row, row.district) || row.district : row.district },
    { key: 'stage', label: '단계' }, { label: '목표', render: row => number(row.target, '건') },
    { label: '실적', render: row => number(row.actual, '건') },
    { label: '남은 건수', render: row => h('strong', { class: 'dashboard-wb-gap', text: number(row.remaining, '건') }) }], gaps)
    : h('p', { class: 'dashboard-wb-empty', text: achieved ? '이 기간에 등록한 구역별 목표를 모두 달성했습니다.'
      : '이 기간과 일치하는 1건 이상의 구역 목표가 없습니다.' });
  return [
    section('구역별 목표까지 남은 건수', '1건 이상 등록한 구역·단계 목표 · ' + summary, shortages, null, 'dashboard-wb-gaps'),
    section('단계별 목표 달성', '조회 기간이 일치하는 구역 목표와 해당 구역의 실적을 비교합니다.',
      h('div', { class: 'dashboard-wb-goals' }, goals.map(goalCard)), link, 'dashboard-wb-goals-panel'),
  ];
}
