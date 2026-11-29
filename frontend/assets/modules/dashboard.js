import { clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { reportCards, reportGrid, reportNumber, useReportLayout } from './report-view.js';
import { performancePanels, activityPanels, goalPanels } from './dashboard-workbench.js';

const path = '/api/programs/dashboard';
const dailyPath = '/api/programs/dailyEvangelism';
const VIEW_STATE = 'smoa.dashboard.applied-period';
const isoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '')
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const number = (value) => Number.isFinite(value) ? value.toLocaleString('ko-KR') : '—';
const axisNumber = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const seoulToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (date) => date.toISOString().slice(0, 10);
const dayMs = 86400000;
const offsetDate = (date, offset) => iso(new Date(Date.parse(date) + offset * dayMs));
const shortDate = (date) => date.slice(5).replace('-', '/');
const deltaText = (value) => value == null ? '—' : (value > 0 ? '+' : '') + number(value);
const districtValue = ({ regionCode, districtCode }) => regionCode && districtCode ? regionCode + '|' + districtCode : '';
const districtIdentity = (row) => districtValue(row) || row.name;
const metrics = {
  findings: ['기간 내 찾기', '건'],
  activities: ['활동 기록', '건'],
  minutes: ['노방 누적 활동 시간', '분'],
  people: ['현재 대상자', '명'],
  dropped: ['현재 탈락', '명'],
};
const modes = [['week', '주별'], ['month', '월별'], ['custom', '기간 지정']];

function periodOf(anchor, mode, weekStart = 0, offset = 0) {
  const start = new Date(anchor + 'T00:00:00Z');
  if (mode === 'month') {
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() + offset);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return [iso(start), iso(end)];
  }
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7 + offset * 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return [iso(start), iso(end)];
}

function comparisonFor(period, mode, weekStart, today) {
  const { from, to } = period;
  if (from > today) return null;
  const through = to < today ? to : today;
  const elapsed = Math.round((Date.parse(through) - Date.parse(from)) / dayMs);
  if (mode === 'custom') {
    return { from: offsetDate(from, -elapsed - 1), to: offsetDate(from, -1), label: '직전 같은 일수' };
  }
  const [start, end] = periodOf(from, mode, weekStart, -1);
  const projectedTo = offsetDate(start, elapsed);
  return { from: start, to: to <= today || projectedTo > end ? end : projectedTo,
    label: mode === 'month' ? '지난달' : '지난주' };
}

function svg(tag, attrs, ...children) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function trendChart(days, previous, compact, drill) {
  const width = compact ? 320 : 640;
  const left = compact ? 39 : 48;
  const right = width - 26;
  const top = 16;
  const bottom = 145;
  const highest = Math.max(0, ...[...days, ...previous].map(({ total }) => Number.isFinite(total) ? total : 0));
  const scale = Math.max(4, Math.ceil(highest / 4) * 4);
  const slots = Math.max(days.length, previous.length);
  const xAt = (index) => slots > 1 ? left + (right - left) * index / (slots - 1) : (left + right) / 2;
  const yAt = (count) => bottom - (bottom - top) * count / scale;
  const grid = [];
  for (let index = 0; index <= 4; index += 1) {
    const y = yAt(scale * index / 4);
    grid.push(svg('line', { class: 'dashboard-grid', x1: left, y1: y, x2: right, y2: y }));
    grid.push(svg('text', { x: left - 8, y: y + 4, 'text-anchor': 'end' }, axisNumber.format(scale * index / 4)));
  }
  const labelCount = Math.min(days.length, compact ? 4 : 7);
  const labels = Array.from({ length: labelCount }, (_, tick) => {
    const index = labelCount === 1 ? 0 : Math.round((days.length - 1) * tick / (labelCount - 1));
    return svg('text', { x: xAt(index), y: bottom + 23, 'text-anchor': 'middle' }, shortDate(days[index].day));
  });
  const trajectory = (series, prior = false) => {
    const segments = [[]];
    for (const [index, point] of series.entries()) {
      if (Number.isFinite(point.total)) segments.at(-1).push({ x: xAt(index), y: yAt(point.total), point, index });
      else if (segments.at(-1).length) segments.push([]);
    }
    return segments.flatMap((segment) => {
      if (!segment.length) return [];
      const line = segment.map(({ x, y }) => `${x},${y}`).join(' ');
      const marks = segment.filter(({ index }) => slots < 32 || segment.length === 1
        || index === 0 || index === days.length - 1).map(({ x, y, point }) => {
        const dot = svg('circle', { class: prior ? 'dashboard-prior-point' : 'dashboard-trend-point', cx: x, cy: y, r: 3.5 });
        const href = !prior && drill?.(point.day)?.getAttribute('href');
        if (!href) return dot;
        const label = `${point.day} 찾기 ${number(point.total)}건 · 구역별 데이터`;
        const hit = svg('circle', { class: 'dashboard-trend-hit', cx: x, cy: y, r: 12 });
        const title = svg('title', {});
        title.textContent = label;
        return svg('a', { href, 'aria-label': label, class: 'dashboard-chart-link', 'data-chart-day': point.day }, title, hit, dot);
      });
      return [
        !prior && segment.length > 1 ? svg('polygon', { class: 'dashboard-trend-area',
          points: `${segment[0].x},${bottom} ${line} ${segment.at(-1).x},${bottom}` }) : null,
        svg('polyline', { class: prior ? 'dashboard-prior-line' : 'dashboard-trend-line', points: line }),
        ...marks,
      ].filter(Boolean);
    });
  };
  const guide = svg('line', { class: 'dashboard-trend-guide', y1: top, y2: bottom, 'aria-hidden': 'true' });
  const element = svg('svg', {
    class: `dashboard-trend ${compact ? 'dashboard-trend-compact' : 'dashboard-trend-wide'}`,
    viewBox: `0 0 ${width} 177`, role: drill ? 'group' : 'img', 'aria-label': previous.length
      ? '선택한 기간과 이전 기간의 일별 찾기 건수, 단위 건' : '선택한 기간의 일별 찾기 건수, 단위 건',
  }, ...grid, ...labels,
  ...trajectory(days), ...trajectory(previous, true), guide);
  return { element, inspect(index) { guide.setAttribute('x1', xAt(index)); guide.setAttribute('x2', xAt(index)); } };
}

function dailyTrend(days, previous, comparison, inspection = {}, drill) {
  if (!days.some(({ total }) => Number.isFinite(total))) {
    return notice('info', '선택한 기간에 집계된 날짜가 없습니다.');
  }
  const charts = [trendChart(days, previous, false, drill), trendChart(days, previous, true, drill)];
  const amount = (value) => Number.isFinite(value) ? number(value) + '건' : '—';
  const range = h('input', { type: 'range', min: 0, max: Math.max(days.length, previous.length) - 1,
    value: inspection.index ?? Math.max(0, days.length - 1), 'aria-label': '일별 찾기 건수 확인 날짜' });
  const currentReadout = h('span');
  const priorReadout = h('span');
  const dayLink = h('span', { class: 'dashboard-wb-drill' });
  const series = [h('span', { class: 'dashboard-series', text: '조회 기간' })];
  if (previous.length) series.push(h('span', { class: 'dashboard-series dashboard-series-prior',
    text: `${comparison.label} ${shortDate(comparison.from)}~${shortDate(comparison.to)}` }));
  const update = () => {
    const index = Number(range.value);
    const current = days[index];
    const prior = previous[index];
    currentReadout.textContent = current ? `${shortDate(current.day)} · ${amount(current.total)}` : '조회 기간 · —';
    priorReadout.textContent = prior ? `${shortDate(prior.day)} · ${amount(prior.total)}` : `${comparison?.label || '이전 기간'} · —`;
    const link = current && drill?.(current.day);
    dayLink.replaceChildren(...(link ? [link] : []));
    range.setAttribute('aria-valuetext', [currentReadout.textContent, previous.length ? priorReadout.textContent : null].filter(Boolean).join(', '));
    charts.forEach((chart) => chart.inspect(index));
  };
  range.addEventListener('input', update);
  update();
  const rows = Array.from({ length: Math.max(days.length, previous.length) }, (_, index) => ({
    current: days[index], prior: previous[index],
  }));
  const columns = [
    { label: '조회 날짜', render: (row) => row.current?.day || '—' },
    { label: '찾기(건)', render: (row) => number(row.current?.total) },
  ];
  if (previous.length) columns.push({ label: `${comparison.label} 날짜`, render: (row) => row.prior?.day || '—' },
    { label: `${comparison.label} 찾기(건)`, render: (row) => number(row.prior?.total) });
  const grid = table(columns, rows);
  grid.tabIndex = 0;
  grid.setAttribute('aria-label', '일별 찾기 건수');
  return h('div', {},
    h('div', { class: 'dashboard-series-key' }, series),
    charts.map(({ element }) => element),
    h('div', { class: 'dashboard-trend-inspector' }, Math.max(days.length, previous.length) > 1 ? range : null,
      h('output', { class: 'dashboard-date-readout', 'aria-live': 'off' }, currentReadout, previous.length ? priorReadout : null), dayLink),
    h('details', { class: 'dashboard-reading-detail', open: inspection.open }, h('summary', { text: '일별 수치 펼치기' }), grid));
}

function panel(title, description, body, kind = '', control = null) {
  return h('section', { class: ('panel ' + kind).trim() },
    h('header', { class: 'panel-head' }, h('div', {}, h('h2', { text: title }), description ? h('p', { text: description }) : null), control),
    h('div', { class: 'panel-body' }, body));
}

function metricValue(value, unit) {
  return h('strong', { text: number(value) }, Number.isFinite(value) ? h('small', { text: unit }) : null);
}

function scoreBoard(totals, keys, comparison) {
  return h('section', { class: 'panel workbench-scoreboard', 'aria-label': '주요 지표' }, keys.map((key) => {
    const [label, unit] = metrics[key];
    return h('article', {}, h('h2', { text: label }),
      h('div', { class: 'workbench-score-value' }, metricValue(totals[key], unit)),
      key === 'findings' && comparison ? h('small', { class: 'dashboard-score-context',
        text: `${comparison.label} 대비 ${deltaText(comparison.delta)}건` }) : null);
  }));
}

function stageCards(stages, total) {
  if (!stages.length) return h('p', { class: 'muted', text: '표시할 단계별 대상자가 없습니다.' });
  return h('div', { class: 'dashboard-stage-cards' }, stages.map(({ stage, total: count }) =>
    h('article', { class: 'dashboard-stage-card' },
      h('h3', { class: 'dashboard-stage-title', text: stage }),
      h('div', { class: 'dashboard-stage-values' }, metricValue(count, '명'),
        h('small', { text: total > 0 && Number.isFinite(count) ? `${(count / total * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%` : '—' })),
      total > 0 && Number.isFinite(count) ? h('progress', { class: 'dashboard-stage-progress', max: total, value: count,
        'aria-label': stage + ' 전체 대상자 내 비중' }) : null)));
}

function districtTable(rows, keys) {
  return table([{ label: '구역', key: 'name' }, ...keys.map((key) => ({
    label: metrics[key][0] + ' (' + metrics[key][1] + ')',
    render: (row) => h('span', { class: 'numeric', text: number(row[key]) }),
  }))], rows, '표시할 구역이 없습니다.');
}

function districtComparison(rows, selectDistrict) {
  const ranked = rows.toSorted((a, b) => (b.findings ?? -1) - (a.findings ?? -1));
  if (!ranked.length) return notice('info', '조회 범위에 표시할 구역이 없습니다.');
  const highest = Math.max(1, ...ranked.map((row) => row.findings ?? 0));
  const list = (items) => h('ol', { class: 'dashboard-district-bars' }, items.map((row) => {
    const { name, findings } = row;
    const filter = selectDistrict(row);
    const label = filter ? h('button', { type: 'button', class: 'dashboard-district-name dashboard-district-link',
      text: name, title: name + '으로 조회', onclick: filter }) : h('span', { class: 'dashboard-district-name', text: name });
    return h('li', {}, label, h('strong', { text: Number.isFinite(findings) ? number(findings) + '건' : '—' }),
      h('progress', { class: 'dashboard-bar-track', max: highest, value: Number.isFinite(findings) ? findings : 0,
        'aria-hidden': 'true' }));
  }));
  return h('div', {}, list(ranked.slice(0, 5)), ranked.length > 5
    ? h('details', { class: 'dashboard-reading-detail' }, h('summary', { text: `나머지 ${ranked.length - 5}개 구역` }), list(ranked.slice(5)))
    : null);
}

function dailySnapshot(summary, districtName, link) {
  const { date, day, week, previousWeek, weeklyComparison } = summary;
  const changeCount = (period, action) => period?.changes?.filter((row) => row.action === action).length;
  const measures = [
    ['활동자', (period) => period?.activeCount],
    ['신규 등록', (period) => changeCount(period, 'NEW')],
    ['단계 변경', (period) => changeCount(period, 'STAGE')],
    ['탈락', (period) => changeCount(period, 'DROP')],
  ];
  const schedule = ({ from, to }) => `${shortDate(from)}~${shortDate(to)}`;
  const comparison = measures.map(([label, getCount], index) => {
    const current = getCount(week);
    const previous = getCount(previousWeek);
    const delta = current == null || previous == null ? null : current - previous;
    return { label, current, previous, delta: index === 0 ? weeklyComparison?.activeDifference ?? delta : delta };
  });
  return panel('전도 일보 집계', `${districtName} · ${date}`, h('div', {},
    reportCards(measures.map(([label, getCount]) => [label, reportNumber(getCount(day))]), '당일 전도 일보 집계'),
    week && previousWeek ? h('details', { class: 'dashboard-reading-detail' }, h('summary', { text: '전주 비교' }),
      h('p', { class: 'muted dashboard-week-ranges', text: `이번 주 ${schedule(week)} · 지난주 ${schedule(previousWeek)}` }), table([
        { label: '항목', key: 'label' },
        { label: '이번 주', render: (row) => reportNumber(row.current) },
        { label: '지난주', render: (row) => reportNumber(row.previous) },
        { label: '증감', render: (row) => deltaText(row.delta) },
      ], comparison)) : null), 'dashboard-daily-panel', link);
}

function tabIcon(key) {
  const marks = {
    performance: () => [3, 12].flatMap((x) => [3, 12].map((y) => svg('rect', { x, y, width: 5, height: 5, rx: 1 }))),
    activity: () => [svg('path', { d: 'M2 10h4l3-6 3 12 3-6h3' })],
    goals: () => [svg('circle', { cx: 10, cy: 10, r: 7 }), svg('circle', { cx: 10, cy: 10, r: 3 })],
  };
  return svg('svg', { viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5,
    'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'aria-hidden': 'true', class: 'dashboard-tab-icon' }, ...marks[key]());
}

function workbench() {
  const buttons = new Map();
  const panes = new Map();
  const tabLabels = [['performance', '성과 개요'], ['activity', '활동분석'], ['goals', '목표']];
  const tabs = h('div', { class: 'workbench-tabs dashboard-reading-tabs', role: 'tablist', 'aria-label': '대시보드 분석 항목' });
  const root = h('div', { class: 'dashboard-page dashboard-workbench dashboard-reading-workbench' }, tabs);
  let active = tabLabels[0][0];

  function selectTab(key, focus = false) {
    active = key;
    for (const [id, button] of buttons) {
      button.setAttribute('aria-selected', String(id === active));
      button.tabIndex = id === active ? 0 : -1;
      panes.get(id).hidden = id !== active;
    }
    if (focus) buttons.get(key).focus();
  }

  tabLabels.forEach(([key, title], index) => {
    const id = 'reading-tab-' + key;
    const panelId = 'reading-panel-' + key;
    const pane = h('div', {
      class: 'workbench-view', id: panelId, role: 'tabpanel', 'aria-labelledby': id, tabindex: 0,
    });
    const button = h('button', {
      type: 'button', id, role: 'tab', 'aria-controls': panelId, 'data-workbench-tab': key,
      onclick: () => selectTab(key),
      onkeydown: (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        const next = step ? tabLabels[(index + step + tabLabels.length) % tabLabels.length][0]
          : event.key === 'Home' ? tabLabels[0][0] : event.key === 'End' ? tabLabels.at(-1)[0] : null;
        if (next) {
          event.preventDefault();
          selectTab(next, true);
        }
      },
    }, tabIcon(key), h('span', { text: title }));
    buttons.set(key, button);
    panes.set(key, pane);
    tabs.append(button);
    root.append(pane);
  });
  selectTab(active);
  return { root, panes };
}

export async function mount(ctx) {
  useReportLayout(ctx.container);
  for (const href of ['/assets/css/dashboard-analysis.css', '/assets/css/dashboard-workbench.css']) {
    if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  }
  const programLink = (programId, label, filters = {}) => {
    const permission = ctx.me?.permissions?.[programId];
    if (!permission?.access || !permission.read || !ctx.me?.menus?.some((menu) => menu.programId === programId)) return null;
    const search = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    const href = '#/' + programId + (search.size ? '?' + search : '');
    return h('a', { class: 'dashboard-analysis-link', href, text: label });
  };
  const dailyPermission = ctx.me?.permissions?.dailyEvangelism;
  const canReadDaily = Boolean(dailyPermission?.access && dailyPermission?.read);
  const [legacyOptions, settings, dailyOptions] = await Promise.allSettled([
    ctx.api.get(path + '/options'),
    ctx.api.get('/api/auth/calendar'),
    canReadDaily ? ctx.api.get(dailyPath + '/data/context') : null,
  ]);
  if (settings.status === 'rejected') throw settings.reason;
  const weekStart = settings.value.weekStart;
  const dailyDistricts = dailyOptions.value?.districts || [];
  const legacyDistricts = legacyOptions.value || [];
  const districts = new Map([...dailyDistricts, ...legacyDistricts].map((d) => [districtValue(d), d.name]));
  let remembered;
  try { remembered = JSON.parse(sessionStorage.getItem(VIEW_STATE)); } catch {}
  const usableDate = isoDate(remembered?.from) && isoDate(remembered?.to) && remembered.from <= remembered.to;
  let mode = usableDate && modes.some(([value]) => value === remembered.mode) ? remembered.mode : 'week';
  const [start, end] = mode === 'custom' ? [remembered.from, remembered.to]
    : periodOf(usableDate ? remembered.from : seoulToday(), mode, weekStart);
  const initialLabel = mode === 'month' ? '조회월' : '주 기준일';
  const anchor = h('input', { type: mode === 'month' ? 'month' : 'date',
    value: mode === 'month' ? start.slice(0, 7) : start, 'aria-label': initialLabel });
  const anchorLabel = h('span', { text: initialLabel });
  const from = h('input', { type: 'date', value: start, required: true, 'aria-label': '시작일' });
  const to = h('input', { type: 'date', value: end, required: true, 'aria-label': '종료일' });
  const district = select([['', '권한 내 모든 구역'], ...districts], districts.has(remembered?.district) ? remembered.district : '',
    { 'aria-label': '구역' });
  const read = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const today = h('button', { type: 'button', class: 'btn ghost dashboard-current-period',
    text: mode === 'month' ? '이번 달' : '이번 주', onclick: () => setPeriod(seoulToday()) });
  const caption = h('strong', { text: start + ' — ' + end });
  const appliedScope = h('span', { class: 'dashboard-period-scope' });
  const error = h('div');
  const daily = canReadDaily ? h('div', { 'aria-live': 'polite' }) : null;
  const { root: board, panes } = workbench();
  let requestId = 0;
  let lastCaption = '';

  const districtFor = (row) => {
    if (districtValue(row)) return row;
    const matches = legacyDistricts.filter((option) => option.name === row.name);
    return matches.length === 1 ? matches[0] : null;
  };
  const chooseDistrict = (row) => {
    const option = districtFor(row);
    const value = option && districtValue(option);
    return value && districts.has(value) && district.value !== value ? () => {
      district.value = value;
      district.focus({ preventScroll: true });
      void load();
    } : null;
  };

  function renderSummary(data, currentDays, comparison, requestMode, details) {
    const performance = panes.get('performance');
    const activity = panes.get('activity');
    const goals = panes.get('goals');
    const { from, to, regionCode, districtCode } = data.period;
    const drill = (day) => programLink('regionData', '이 날짜의 구역별 데이터',
      { from: day, to: day, regionCode, districtCode, classification2: 'all' });
    const trend = h('div', { class: 'dashboard-chart-body' }, dailyTrend(currentDays, [], null, {}, drill));
    const changes = h('div', { class: 'dashboard-change-results' },
      h('p', { class: 'muted', text: comparison ? '직전 기간과 비교하는 중입니다.' : '집계된 조회일이 없습니다.' }));
    const currentDay = seoulToday();
    const reportDate = from <= currentDay && currentDay <= to ? currentDay : to;
    const comparisonCaption = comparison
      ? `${comparison.from} ~ ${comparison.to} 비교 · 절대 증감 기준 상위 3개 구역`
      : '조회 기간과 직전 기간의 변화';
    const reportLink = programLink('districtDailyReport', '구역별 보고', { date: reportDate, regionCode, districtCode,
      period: requestMode === 'custom' ? 'day' : requestMode });
    const trendLink = programLink('regionData', '구역별 8주 추이', { view: 'trend', anchor: offsetDate(reportDate, 1), regionCode, districtCode });
    const holder = h('details', { class: 'panel dashboard-extra-panel' },
      h('summary', {}, h('span', { text: '대상자 보유 현황' }),
        h('small', { text: `전체 ${number(data.totals.people)}명 · 탈락 ${number(data.totals.dropped)}명` })),
      h('div', { class: 'panel-body' }, stageCards(data.stages, data.totals.people)));
    const trendPanel = panel('일별 찾기 흐름', '날짜별 점을 선택하면 해당 날짜의 구역별 데이터로 이동합니다.', trend,
      'dashboard-trend-panel', trendLink);
    const districtPanel = panel('구역별 찾기 현황', '찾기 건수 순', districtComparison(data.districts, chooseDistrict),
      'dashboard-district-panel', reportLink);

    clear(performance);
    clear(activity);
    clear(goals);
    if (details.status === 'fulfilled' && details.value) {
      const panels = performancePanels(details.value, requestMode, (period) => {
        if (mode === 'custom') {
          const dates = dateInputs.querySelectorAll('input[type="date"]');
          dates[0].value = period.from;
          dates[1].value = period.to;
          void load();
        } else setPeriod(period.from);
      }, (code, label) => programLink('classData', label, { className: code, from, to, regionCode, districtCode }), comparison);
      performance.append(panels.score, panel('구역별 찾기 증감', comparisonCaption, changes, 'dashboard-change-panel'),
        h('div', { class: 'workbench-trend-grid dashboard-overview-trends' }, trendPanel, panels.trend),
        panels.path, panels.classTable);
      activity.append(...activityPanels(details.value, requestMode === 'month' ? '전월' : requestMode === 'week' ? '전주' : '직전 기간',
        programLink('regionalActivity', '지역활동기록 보기', { mode: 'range', from, to, regionCode, districtCode })));
      goals.append(...goalPanels(details.value, programLink('goals', '목표 입력'),
        (row, label) => programLink('regionData', label, { from, to, regionCode: row.regionCode, districtCode: row.districtCode })));
    } else {
      performance.append(scoreBoard(data.totals, ['findings', 'people', 'dropped']),
        panel('구역별 찾기 증감', comparisonCaption, changes, 'dashboard-change-panel'), trendPanel);
      activity.append(scoreBoard(data.totals, ['activities', 'minutes', 'findings']));
      if (ctx.me?.devMemory) {
        goals.append(notice('info', '구역 목표 비교는 DB에 저장한 기간 목표를 사용합니다.'));
      } else {
        const retry = () => h('div', { class: 'dashboard-retry' }, notice('error', '대시보드 상세 집계를 불러오지 못했습니다.'),
          h('button', { type: 'button', class: 'btn small', text: '다시 조회', onclick: () => void load() }));
        performance.append(retry()); activity.append(retry()); goals.append(retry());
      }
    }
    performance.append(districtPanel, holder);
    activity.append(panel('구역별 활동 현황', '활동 건수는 전체 분류, 시간은 노방 기록 구간 합계',
      districtTable(data.districts, ['activities', 'minutes']), '', programLink('memberData', '개인별 분석', { from, to, regionCode, districtCode })));
    if (daily) performance.append(daily);

    return (prior, failure) => {
      if (failure) {
        clear(changes).append(h('p', { class: 'muted', text: '직전 기간을 조회하지 못했습니다.' }));
        trend.append(h('p', { class: 'muted dashboard-week-ranges', text: '현재 기간의 일별 찾기만 표시합니다.' }));
        return;
      }
      const previous = prior.days || [];
      const byDistrict = new Map(prior.districts.map((row) => [districtIdentity(row), row.findings]));
      const ranked = data.districts.filter((row) => byDistrict.has(districtIdentity(row))).map((row) => ({
        ...row, prior: byDistrict.get(districtIdentity(row)), delta: row.findings - byDistrict.get(districtIdentity(row))
      })).filter((row) => Number.isFinite(row.delta)).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
      const link = (row) => {
        const option = districtFor(row);
        return option ? programLink('regionData', row.name, { from, to, regionCode: option.regionCode,
          districtCode: option.districtCode, classification2: 'all' }) : null;
      };
      const tiles = ranked.filter((row) => row.delta !== 0).slice(0, 3);
      const changeColumns = [{ label: '구역', render: (row) => link(row) || row.name },
        { key: 'findings', label: '조회 기간' }, { key: 'prior', label: comparison.label },
        { label: '증감', render: (row) => deltaText(row.delta) + '건' }];
      clear(changes).append(tiles.length ? h('div', { class: 'dashboard-delta-tiles' }, tiles.map((row) =>
        h('article', { 'data-direction': row.delta > 0 ? 'up' : 'down' },
          h('div', {}, link(row) || h('strong', { text: row.name }),
            h('strong', { class: 'dashboard-delta-value', text: deltaText(row.delta) + '건' })),
          h('p', { text: `${comparison.label} ${number(row.prior)}건 → 조회 기간 ${number(row.findings)}건` }))))
        : h('p', { class: 'muted', text: '구역별 찾기 건수가 직전 기간과 같습니다.' }),
        ranked.length > tiles.length ? h('details', { class: 'dashboard-reading-detail' },
          h('summary', { text: '전체 구역 비교' }), reportGrid('전체 구역 비교', changeColumns, ranked)) : null);
      const inspection = { index: trend.querySelector('input[type="range"]')?.value, open: trend.querySelector('details')?.open };
      const focused = trend.contains(document.activeElement) ? document.activeElement : null;
      const focusSelector = focused?.matches('[data-chart-day]') ? `[data-chart-day="${focused.dataset.chartDay}"]`
        : focused?.matches('input[type="range"], summary, .table-wrap') ? focused.localName === 'div' ? '.table-wrap' : focused.localName : null;
      clear(trend).append(dailyTrend(currentDays, previous, comparison, inspection, drill));
      if (focusSelector) [...trend.querySelectorAll(focusSelector)].find((element) => element.getClientRects().length)?.focus({ preventScroll: true });
    };
  }

  async function load() {
    const id = ++requestId;
    const query = new URLSearchParams({ from: from.value, to: to.value });
    if (district.value) {
      const [regionCode, districtCode] = district.value.split('|');
      query.set('regionCode', regionCode);
      query.set('districtCode', districtCode);
    }
    const requestMode = mode;
    caption.textContent = '조회 중 · ' + from.value + ' — ' + to.value;
    read.disabled = true;
    board.setAttribute('aria-busy', 'true');
    clear(error);
    if (!lastCaption) {
      for (const pane of panes.values()) clear(pane).append(notice('info', '대시보드 집계를 불러오는 중입니다.'));
    }
    const snapshot = daily ? loadDaily(id) : null;
    try {
      const [base, details] = await Promise.allSettled([
        ctx.api.get(path + '/data/summary?' + query), ctx.me?.devMemory ? null :
          ctx.api.get(path + '/data/workbench?' + query + '&unit=' + encodeURIComponent(requestMode))]);
      if (base.status === 'rejected') throw base.reason;
      const data = base.value;
      if (id !== requestId) return;
      lastCaption = data.period.from + ' — ' + data.period.to;
      caption.textContent = lastCaption;
      appliedScope.textContent = (districts.get(district.value) || '권한 내 모든 구역') + ' · 모든 분류 합계';
      try { sessionStorage.setItem(VIEW_STATE, JSON.stringify({ mode: requestMode, from: data.period.from, to: data.period.to,
        district: district.value })); } catch {}
      const today = seoulToday();
      const currentDays = data.days.filter(({ day }) => day <= today);
      const comparison = comparisonFor(data.period, requestMode, weekStart, today);
      const update = renderSummary(data, currentDays, comparison, requestMode, details);
      if (comparison && currentDays.length) {
        const params = new URLSearchParams(query);
        params.set('from', comparison.from);
        params.set('to', comparison.to);
        void ctx.api.get(path + '/data/summary?' + params).then(
          (prior) => { if (id === requestId) update(prior, false); },
          () => { if (id === requestId) update(null, true); });
      }
    } catch (failure) {
      if (id === requestId) {
        caption.textContent = lastCaption || from.value + ' — ' + to.value;
        clear(error).append(notice('error', errorMessage(failure)), h('div', { class: 'dashboard-retry actions' },
          lastCaption ? h('span', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' }) : null,
          h('button', { type: 'button', class: 'btn small', text: '다시 조회', onclick: () => void load() })));
        if (!lastCaption) for (const pane of panes.values()) clear(pane);
      }
    } finally {
      if (id === requestId) {
        read.disabled = false;
        board.setAttribute('aria-busy', 'false');
      }
    }
    await snapshot;
  }

  async function loadDaily(id) {
    if (dailyOptions.status === 'rejected') {
      clear(daily).append(panel('전도 일보 집계', '', notice('error', errorMessage(dailyOptions.reason))));
      return;
    }
    const selected = district.value ? dailyDistricts.find((row) => districtValue(row) === district.value)
      : dailyDistricts.length === 1 ? dailyDistricts[0] : null;
    if (!selected) {
      const message = !dailyDistricts.length ? '조회할 수 있는 구역이 없습니다.'
        : district.value ? '선택한 구역의 전도 일보를 조회할 수 없습니다.' : '구역을 선택하면 전도 일보 집계를 볼 수 있습니다.';
      clear(daily).append(panel('전도 일보 집계', '', h('p', { class: 'muted', text: message })));
      return;
    }
    const today = seoulToday();
    const date = from.value <= today && today <= to.value ? today : to.value;
    const params = new URLSearchParams({ date, regionCode: selected.regionCode, districtCode: selected.districtCode });
    clear(daily).append(panel('전도 일보 집계', '', notice('info', '전도 일보 집계를 조회하는 중입니다.')));
    try {
      const summary = await ctx.api.get(dailyPath + '/data/summary?' + params);
      if (id === requestId) clear(daily).append(dailySnapshot(summary, selected.name,
        programLink('dailyEvangelism', '전도일보 열기', { date: summary.date, regionCode: selected.regionCode,
          districtCode: selected.districtCode, tab: 'report' })));
    } catch (failure) {
      if (id === requestId) clear(daily).append(panel('전도 일보 집계', selected.name, notice('error', errorMessage(failure))));
    }
  }

  function setPeriod(date, shift = 0) {
    if (!date || mode === 'custom') return;
    [from.value, to.value] = periodOf(date, mode, weekStart, shift);
    anchor.value = mode === 'month' ? from.value.slice(0, 7) : from.value;
    void load();
  }

  const periodNav = h('div', { class: 'dashboard-period-navigation', hidden: mode === 'custom' },
    h('button', { type: 'button', class: 'btn icon', 'aria-label': '이전 기간', text: '‹', onclick: () => setPeriod(from.value, -1) }),
    h('label', { class: 'dashboard-anchor' }, anchorLabel, anchor),
    h('button', { type: 'button', class: 'btn icon', 'aria-label': '다음 기간', text: '›', onclick: () => setPeriod(from.value, 1) }),
    today);
  const dateInputs = h('div', { class: 'dashboard-period-navigation dashboard-custom-period', hidden: mode !== 'custom' },
    field('시작일', from), field('종료일', to));
  const modeButtons = modes.map(([key, label]) => h('button', {
    type: 'button', class: 'btn', 'aria-pressed': String(key === mode), text: label,
    onclick: () => {
      if (mode === key) return;
      mode = key;
      for (const [index, button] of modeButtons.entries()) button.setAttribute('aria-pressed', String(modes[index][0] === mode));
      periodNav.hidden = mode === 'custom';
      dateInputs.hidden = mode !== 'custom';
      from.disabled = to.disabled = mode !== 'custom';
      anchor.type = mode === 'month' ? 'month' : 'date';
      const label = mode === 'month' ? '조회월' : '주 기준일';
      anchorLabel.textContent = label;
      anchor.setAttribute('aria-label', label);
      today.textContent = mode === 'month' ? '이번 달' : '이번 주';
      if (mode !== 'custom') setPeriod(from.value || seoulToday());
    },
  }));
  from.disabled = to.disabled = mode !== 'custom';
  anchor.addEventListener('change', () => setPeriod(mode === 'month' && anchor.value ? anchor.value + '-01' : anchor.value));
  district.addEventListener('change', () => void load());
  const filters = h('form', { class: 'filters overview-filters', 'aria-label': '대시보드 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); },
  }, h('div', { class: 'dashboard-period-bar' },
    h('div', { class: 'dashboard-period-switch', role: 'group', 'aria-label': '집계 단위' }, modeButtons),
    periodNav, dateInputs, h('div', { class: 'dashboard-scope' }, district, read)),
  h('div', { class: 'dashboard-period-caption' }, h('span', { role: 'status' }, caption), appliedScope));
  ctx.container.append(h('div', { class: 'dashboard-root dashboard-analysis' }, filters, error, board));
  await load();
}
