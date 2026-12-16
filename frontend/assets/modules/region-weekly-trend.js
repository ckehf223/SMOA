import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { districtKey } from './business-ui.js';
import { calendarPeriod, reportGrid } from './report-view.js';
import { districtTrendCard } from './region-trend-chart.js';

const METRICS = [['count', '신규 건수'], ['rate', '기간 실적 비율'], ['stock', '주차 말 보유 건수']];
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const todayInSeoul = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const axis = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = (date) => date.slice(5).replace('-', '/');

function format(value, metric) {
  return Number.isFinite(value) ? number.format(value) + (metric === 'rate' ? '%' : '건') : '—';
}

function svg(tag, attributes, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function chart(weeks, series, metric, ceiling, compact = false) {
  const width = compact ? 336 : 660;
  const height = compact ? 176 : 215;
  const left = 42;
  const right = width - 22;
  const top = 13;
  const bottom = height - 29;
  const x = (index) => left + (right - left) * index / (weeks.length - 1);
  const y = (value) => bottom - (bottom - top) * value / ceiling;
  const grid = Array.from({ length: 5 }, (_, index) => {
    const tick = ceiling * index / 4;
    return [svg('line', { class: 'region-trend-gridline', x1: left, y1: y(tick), x2: right, y2: y(tick) }),
      svg('text', { x: left - 5, y: y(tick) + 4, 'text-anchor': 'end' }, axis.format(tick) + (metric === 'rate' ? '%' : ''))];
  }).flat();
  const labels = weeks.flatMap((week, index) => !compact || index % 2 === 0 || index === weeks.length - 1
    ? [svg('text', { x: x(index), y: bottom + 19, 'text-anchor': 'middle' }, shortDate(week.from))] : []);
  const latest = weeks.at(-1);
  if (latest.partial) grid.push(svg('line', { class: 'region-trend-partial',
    x1: x(weeks.length - 1), x2: x(weeks.length - 1), y1: top, y2: bottom }));
  const paths = series.flatMap(({ label, measures, prior }, seriesIndex) => {
    const tone = seriesIndex ? 'secondary' : 'primary';
    const segments = [[]];
    for (const [index, value] of measures.entries()) {
      if (Number.isFinite(value?.[metric])) segments.at(-1).push([x(index), y(value[metric])]);
      else if (segments.at(-1).length) segments.push([]);
    }
    const lines = segments.filter((segment) => segment.length > 1).map((segment) => svg('polyline',
      { class: `region-trend-line ${tone}`, points: segment.map((point) => point.join(',')).join(' ') }));
    const dots = measures.flatMap((value, index) => Number.isFinite(value?.[metric]) ? [svg('circle',
      { class: `region-trend-dot ${tone}`, cx: x(index), cy: y(value[metric]), r: 3.5 },
      svg('title', {}, `${label} · ${weeks[index].from} ~ ${weeks[index].to} · ${format(value[metric], metric)}`))] : []);
    if (Number.isFinite(prior?.[metric])) {
      const marker = svg('circle', { class: `region-trend-dot prior ${tone}`,
        cx: x(weeks.length - 1), cy: y(prior[metric]), r: 6 },
      svg('title', {}, `${label} · 전주 같은 요일 · ${format(prior[metric], metric)}`));
      return [...lines, ...dots, marker];
    }
    return [...lines, ...dots];
  });
  return svg('svg', { class: `region-trend-chart ${compact ? 'compact' : 'wide'}`, viewBox: `0 0 ${width} ${height}`,
    role: 'img', 'aria-label': series.map((line) => line.label).join(', ') + ' 8주 추이. 정확한 수치는 아래 표에서 확인할 수 있습니다.' },
  ...grid, ...labels, ...paths);
}

function ceilingFor(series, metric) {
  const values = series.flatMap((line) => [...line.measures, line.prior]).map((value) => value?.[metric])
    .filter(Number.isFinite);
  const maximum = Math.max(0, ...values);
  const step = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(1, maximum / 4))));
  return Math.max(4, 4 * Math.ceil(maximum / (4 * step)) * step);
}

function cell(measure, metric) {
  if (!Number.isFinite(measure?.[metric])) return '—';
  return h('span', { class: 'region-trend-cell' }, format(measure[metric], metric),
    metric === 'stock' && measure.stockSource === 'snapshot' ? h('small', { text: '스냅샷' }) : null);
}

export function weeklyTrend(ctx, state) {
  const savedPeriod = ctx.viewState?.get('trend.period', {}) || {};
  const savedScope = ctx.viewState?.get('trend.scope', {}) || {};
  Object.assign(state, {
    anchor: savedPeriod.anchor ?? state.anchor,
    includeCurrent: savedPeriod.window === 'current' || savedPeriod.window === undefined && state.includeCurrent,
    metric: savedPeriod.metric ?? state.metric,
    region: savedScope.region ?? state.region, district: savedScope.district ?? state.district,
    compare: savedScope.compare ?? state.compare, stage: savedScope.stage ?? state.stage,
  });
  const today = todayInSeoul();
  const parsedAnchor = /^\d{4}-\d{2}-\d{2}$/.test(state.anchor || '') ? new Date(state.anchor + 'T00:00:00Z') : null;
  const validAnchor = parsedAnchor && Number.isFinite(parsedAnchor.getTime()) && parsedAnchor.toISOString().slice(0, 10) === state.anchor;
  const initialAnchor = validAnchor && state.anchor <= today ? state.anchor : today;
  const anchor = h('input', { type: 'date', max: today, value: initialAnchor, required: true, 'aria-label': '조회 기준일' });
  const window = select([['complete', '완료된 8주'], ['current', '진행 중인 주 포함']], state.includeCurrent ? 'current' : 'complete',
    { 'aria-label': '조회 범위' });
  const region = select([['', '전체 지역']], '', { 'aria-label': '지역' });
  const district = select([['', '전체 구역']], '', { 'aria-label': '구역' });
  const compare = select([['', '비교 안 함']], '', { 'aria-label': '비교 구역' });
  const stage = select([['findings', '찾B']], 'findings', { 'aria-label': '단계' });
  const metric = select(METRICS, state.metric || 'count', { 'aria-label': '지표' });
  const rememberedPeriod = ctx.viewState?.bind('trend.period', { anchor, window, metric });
  let rememberedScope;
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const program = ctx.programId === 'stagePerformance' ? 'stagePerformance' : 'regionData';
  const download = ctx.permissions.export ? h('button', { type: 'button', class: 'btn', disabled: true, onclick: async () => {
    const query = new URLSearchParams({ anchor: data.anchor, includeCurrent: String(state.includeCurrent), stage: stage.value });
    if (state.region) query.set('regionCode', state.region);
    for (const [prefix, item] of [['primary', state.district], ['compare', state.compare]]) if (item) {
      const [r, d] = JSON.parse(item);
      query.set(prefix + 'Region', r);
      query.set(prefix + 'District', d);
    }
    try { await ctx.api.download('/api/programs/' + program + '/export/weekly-trend.xlsx?' + query, '구역별 8주 추이.xlsx'); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  } }, icon('download'), '조회 엑셀') : null;
  const status = h('div');
  const results = h('div', { class: 'region-trend-results' });
  const shiftWeek = (direction) => {
    const date = new Date((anchor.value || today) + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + direction * 7);
    anchor.value = date.toISOString().slice(0, 10);
    if (anchor.value > today) anchor.value = today;
    void load();
  };
  const nextWeek = h('button', { type: 'button', class: 'btn small', text: '다음 주', disabled: true,
    onclick: () => shiftWeek(1) });
  const filters = h('form', { class: 'panel region-trend-filters', 'aria-label': '8주 추이 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); } },
  field('조회 기준일', anchor), field('조회 범위', window), field('지역', region), field('구역', district),
  field('비교 구역', compare), field('단계', stage), field('지표', metric),
  h('div', { class: 'region-trend-actions' },
    h('button', { type: 'button', class: 'btn small', text: '이전 주', onclick: () => shiftWeek(-1) }),
    nextWeek,
    h('button', { type: 'button', class: 'btn small', text: '금주', onclick: () => { anchor.value = today; void load(); } }),
    h('button', { type: 'button', class: 'btn ghost', text: '조건 초기화', onclick: () => {
      anchor.value = todayInSeoul();window.value = 'complete';metric.value = 'count';
      region.value = district.value = compare.value = '';stage.value = 'findings';
      Object.assign(state, { anchor: anchor.value, includeCurrent: false, metric: 'count', region: '', district: '', compare: '', stage: 'findings' });
      rememberedPeriod?.capture();rememberedScope?.capture();
      ctx.viewState?.set('trend.scope', { region: '', district: '', compare: '', stage: 'findings' });
      void load();
    } }), submit, download));
  const root = h('section', { class: 'region-weekly-trend', 'aria-label': '구역별 8주 추이' });
  if (ctx.filterHost) ctx.filterHost.append(h('div', { class: 'region-weekly-trend report-view' }, filters));
  else root.append(filters);
  if (ctx.analysisNavigation) root.append(ctx.analysisNavigation);
  root.append(status, results);
  let data;
  let loadId = 0;
  const label = (option) => state.region === option.regionCode ? option.name : `${option.regionName} / ${option.name}`;

  function options(control, choices, value) {
    const chosen = choices.some(([key]) => key === value) ? value : choices[0][0];
    clear(control).append(...select(choices, chosen).children);
    control.value = chosen;
  }

  function refreshDistricts() {
    const items = data.districts.filter((option) => !state.region || option.regionCode === state.region);
    const choices = items.map((option) => [districtKey(option), label(option)]);
    options(district, [['', '전체 구역'], ...choices], state.district);
    state.district = district.value;
    const comparisonOptions = (data.compareDistricts || data.districts).map(option => [districtKey(option), label(option)]);
    options(compare, [['', '비교 안 함'], ...comparisonOptions.filter(([key]) => key !== state.district)], state.compare);
    state.compare = compare.value;
    return items;
  }

  function load(...args) { return preserveScrollPosition(root, () => loadData(...args)); }
  async function loadData() {
    if (!filters.checkValidity()) { filters.reportValidity();return; }
    rememberedPeriod?.capture();
    const id = ++loadId;
    const applied = { anchor: anchor.value, includeCurrent: window.value === 'current', region: data ? region.value : state.region || '' };
    const query = new URLSearchParams({ anchor: applied.anchor, includeCurrent: String(applied.includeCurrent) });
    if (applied.region) query.set('regionCode', applied.region);
    if (state.compare) {
      const [regionCode, districtCode] = JSON.parse(state.compare);
      query.set('compareRegion', regionCode);
      query.set('compareDistrict', districtCode);
    }
    submit.disabled = true;
    if (download) download.disabled = true;
    results.setAttribute('aria-busy', 'true');
    clear(status).append(notice('info', '8주 추이를 불러오는 중입니다.'));
    try {
      const next = await ctx.api.get('/api/programs/' + program + '/data/weekly-trend?' + query);
      if (id !== loadId || !root.isConnected) return;
      data = next;
      nextWeek.disabled = calendarPeriod('week', data.weekStart, applied.anchor)[0]
        >= calendarPeriod('week', data.weekStart, today)[0];
      Object.assign(state, applied);
      const regions = [...new Map(data.districts.map((option) => [option.regionCode, option.regionName]))];
      options(region, [['', '전체 지역'], ...regions], state.region);
      options(stage, data.stages.map(({ key, label }) => [key, label]), state.stage);
      refreshDistricts();
      rememberedScope = ctx.viewState?.bind('trend.scope', { region, district, compare, stage });
      Object.assign(state, { region: region.value, district: district.value, compare: compare.value, stage: stage.value });
      render();
      rememberedScope?.capture();
      if (download) download.disabled = false;
      clear(status);
    } catch (error) {
      if (id !== loadId || !root.isConnected) return;
      clear(status).append(notice('error', errorMessage(error)));
      if (data) status.append(h('p', { class: 'muted', text: '아래에는 이전 조회 결과를 표시합니다.' }));
      status.append(h('button', { type: 'button', class: 'btn', text: '다시 조회', onclick: () => void load() }));
    } finally {
      if (id === loadId) {
        submit.disabled = false;
        results.removeAttribute('aria-busy');
      }
    }
  }

  function render() {
    const items = refreshDistricts();
    if (!items.length) {
      clear(results).append(notice('info', '조회 권한이 있는 활성 구역이 없습니다.'));
      return;
    }
    state.stage = stage.value;
    state.metric = metric.value;
    const { weeks, comparison } = data;
    const makeSeries = (key) => {
      const option = (data.compareDistricts || data.districts).find((row) => districtKey(row) === key);
      const measure = (week) => key
        ? week?.districts.find((row) => districtKey(row) === key)?.stages[stage.value] : week?.total[stage.value];
      return { label: option ? label(option) : '전체 구역', measures: weeks.map(measure), prior: measure(comparison) };
    };
    const series = [makeSeries(state.district), ...(state.compare ? [makeSeries(state.compare)] : [])];
    const mini = state.district ? series : items.map((option) => makeSeries(districtKey(option)));
    if (!state.district && state.compare && !items.some(option => districtKey(option) === state.compare)) mini.push(series[1]);
    const scale = ceilingFor(series, metric.value);
    const smallScale = ceilingFor(mini, metric.value);
    const hasPlottableData = series.some((line) => [...line.measures, line.prior]
      .some((value) => Number.isFinite(value?.[metric.value])));
    const latest = weeks.at(-1);
    const metricLabel = METRICS.find(([key]) => key === metric.value)[1];
    const stageLabel = data.stages.find((option) => option.key === stage.value).label;
    const stageIndex = data.stages.findIndex((option) => option.key === stage.value);
    const explanation = {
      count: '구역과 단계 날짜가 확인된 신규 기록을 집계합니다.',
      rate: stageIndex ? `같은 기간의 ${stageLabel} 신규 건수를 ${data.stages[stageIndex - 1].label} 신규 건수로 나눕니다. 분모가 0이면 —로 표시합니다.`
        : '찾B의 비율은 신규 건수가 있으면 100%, 0건이면 —로 표시합니다.',
      stock: '단계 일자로 확인한 보유입니다. 날짜 없는 대상자와 기준일에 이미 탈락한 대상자는 제외합니다. 기준일 스냅샷이 확인된 수치에는 스냅샷을 표시합니다.',
    }[metric.value];
    const tableRows = weeks.map((week, index) => ({ label: `${week.from} ~ ${week.to}${week.partial ? ' · 진행 중' : ''}`,
      values: series.map((line) => line.measures[index]) }));
    if (comparison) tableRows.push({ label: `전주 같은 요일 · ${comparison.from} ~ ${comparison.to}`,
      values: series.map((line) => line.prior) });
    const table = reportGrid('주차별 수치', [{ label: '주차', key: 'label' }, ...series.map((line, index) => ({
      label: line.label, render: (row) => cell(row.values[index], metric.value),
    }))], tableRows);
    const legends = series.map((line, index) => h('span', { class: index ? 'secondary' : 'primary', text: line.label }));
    if (comparison) legends.push(h('span', { class: 'prior', text: '전주 같은 요일' }));
    const metricTitle = stageLabel + ' · ' + metricLabel;
    const range = weeks[0].from + ' ~ ' + latest.to;
    const figures = mini.map((line) => districtTrendCard({
      weeks, line, metric: metric.value, ceiling: smallScale, metricTitle, range,
      latest: cell(line.measures.at(-1), metric.value), canExport: ctx.permissions.export,
      onError: (error) => ctx.toast(errorMessage(error), 'error'),
    }));
    clear(results).append(
      h('section', { class: 'panel region-trend-multiples', 'aria-label': '구역별 주간 그래프' },
        h('header', { class: 'region-trend-gallery-head' },
          h('div', {}, h('h3', { text: '구역별 8주 추이' }), h('p', { text: metricTitle + ' · ' + range })),
          h('div', { class: 'region-trend-gallery-keys' },
            figures.some((figure) => figure.querySelector('.region-trend-regression')) ? h('span', { text: '완료 주 추세' }) : null,
            latest.partial ? h('span', { class: 'region-trend-key-partial', text: '진행 중인 주' }) : null)),
        h('div', { class: 'region-trend-small-grid' }, figures)),
      h('section', { class: 'panel region-trend-summary', 'aria-label': '구역별 주간 비교' },
        h('h3', { text: metricTitle + ' 비교' }),
        h('p', { class: 'muted', text: range + ' · 매주 ' + DAYS[data.weekStart] + '요일 시작' }),
        h('p', { class: 'muted', text: explanation }), hasPlottableData ? [
          h('div', { class: 'region-trend-legend' }, legends), chart(weeks, series, metric.value, scale),
          chart(weeks, series, metric.value, scale, true),
        ] : notice('info', '선택한 지표로 그릴 수 있는 주차별 값이 없습니다.'), table));

  }

  region.addEventListener('change', () => void load());
  district.addEventListener('change', () => { state.district = district.value; if (data) render(); });
  compare.addEventListener('change', () => { state.compare = compare.value; void load(); });
  for (const control of [stage, metric]) control.addEventListener('change', () => { if (data) render(); });
  void load();
  return root;
}
