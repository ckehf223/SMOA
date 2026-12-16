import { clear, errorMessage, field, h, notice, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { column, districtKey, districtSelect, input, mountData } from './business-ui.js';
import { reportGrid, reportNumber, reportPeriod, reportTable, useReportLayout } from './report-view.js';
import { ageFilters, cohortTable, currentWeek, dimensionSelects, initialScope, periodLabel } from './performance-filters.js';
import { weeklyTrend } from './region-weekly-trend.js';
import { styleStatusTabs } from './status-tabs.js';

const percent = (count, total) => Number.isFinite(count) && total > 0 ? `${(100 * count / total).toFixed(1)}%` : '—';
const rate = (count, minutes) => Number.isFinite(count) && minutes > 0 ? (count * 60 / minutes).toFixed(2) : '—';
const hours = (minutes) => !Number.isFinite(minutes) ? '—' : minutes < 60 ? `${minutes}분`
  : `${reportNumber(Math.floor(minutes / 60))}시간 ${minutes % 60}분`;
const change = (count) => Number.isFinite(count) ? (count > 0 ? '+' : '') + reportNumber(count) + '건' : '—';
const direction = (count) => count > 0 ? 'up' : count < 0 ? 'down' : 'even';
const districtName = (row) => [row.regionName || row.regionCode, row.districtName || row.districtCode].join(' / ');
const districtOrder = new Intl.Collator('ko', { numeric: true });
function periodCards(total) {
  const rosterNote = (workers) => `명부 ${reportNumber(total.members)}명 중 ${reportNumber(workers)}명`;
  const efficiency = total.minutes > 0 ? rate(total.matched, total.minutes) + '건' : '—';
  const metrics = [
    ['노방 참여율', percent(total.street, total.members), rosterNote(total.street), 'people'],
    ['소셜링 참여율', percent(total.socialing, total.members), rosterNote(total.socialing), 'people'],
    ['노방·소셜링 합산 참여율', percent(total.combined, total.members), `고유 참여자 ${reportNumber(total.combined)}명`, 'activity'],
    ['노방 1인·1시간당 찾기', efficiency, `순활동 ${hours(total.minutes)} · 연결 ${reportNumber(total.matched)}건`, 'clock'],
  ];
  return h('section', { class: 'region-kpis', 'aria-label': '조회 범위 핵심 지표' },
    metrics.map(([title, value, detail, glyph]) => h('article', { class: 'region-kpi' },
      h('div', { class: 'region-kpi-heading' }, h('h3', { text: title }), icon(glyph)),
      h('strong', { text: value }), h('small', { text: detail }))));
}

function districtColumn(container, selectedKey, available, total, districtLabel = (row) => row.name) {
  return column('name', '구역', (row) => {
    if (row === total) return h('strong', { class: 'report-total', text: row.name });
    const key = districtKey(row);
    const label = districtLabel(row);
    if (!key || key === selectedKey || !available.has(key)) return label;
    return h('button', { type: 'button', class: 'report-group-link', text: label,
      'aria-label': `${row.name} 조회`, onclick: () => {
        const scope = container.querySelector('select[name="scope"]');
        if (!scope || scope.disabled) return;
        scope.value = key;
        scope.form.requestSubmit();
      } });
  });
}

function findingChange(row, peak) {
  return h('span', { class: 'region-change-cell', 'data-direction': direction(row.change) },
    h('span', { class: 'region-change-track', 'aria-hidden': 'true' },
      row.change ? h('progress', { max: peak, value: Math.abs(row.change) }) : null),
    h('strong', { text: change(row.change) }));
}

function findingSummary(data, district, districtLabel) {
  const comparing = Boolean(data.previousFrom && data.previousTo);
  const rows = data.items.filter((row) => row.findings > 0 || comparing && row.previous > 0)
    .sort((left, right) => Math.abs(right.change ?? 0) - Math.abs(left.change ?? 0)
      || right.findings - left.findings || districtOrder.compare(districtLabel(left), districtLabel(right)));
  const peak = Math.max(1, ...rows.map((row) => Math.abs(row.change ?? 0)));
  const title = comparing ? '구역별 찾기 증감' : '구역별 찾기 비중';
  const description = comparing ? '직전 같은 일수와 비교해 찾기 건수가 많이 달라진 구역부터 표시합니다.'
    : '조회 범위의 전체 찾기에서 각 구역이 차지하는 비중입니다.';
  const columns = [
    district, column('findings', '조회 기간', (row) => `${reportNumber(row.findings)}건`),
    ...(comparing ? [column('previous', '직전 기간', (row) => `${reportNumber(row.previous)}건`),
      column('change', '증감', (row) => findingChange(row, peak))] : []),
    column('share', '현재 비중', (row) => percent(row.findings, data.total.findings)),
  ];
  return h('section', { class: 'region-summary-panel', 'aria-label': title },
    h('header', { class: 'region-summary-heading' }, h('h3', { text: title }), h('p', { text: description })),
    h('div', { class: 'region-summary-layout' },
      h('div', { class: 'region-summary-total' },
        h('span', { text: '조회 기간 찾기' }),
        h('strong', { class: 'region-summary-number' }, reportNumber(data.total.findings), h('small', { text: '건' })),
        comparing
          ? h('strong', { class: 'region-summary-net', 'data-direction': direction(data.total.change), text: '직전보다 ' + change(data.total.change) })
          : null,
        comparing
          ? h('span', { class: 'region-summary-baseline' }, `직전 ${reportNumber(data.total.previous)}건`, h('br'),
            `${data.previousFrom} ~ ${data.previousTo}`)
          : h('span', { class: 'region-summary-baseline', text: '시작일과 종료일을 선택하면 직전 기간과 비교합니다.' })),
      rows.length ? h('div', { class: 'region-summary-results' }, reportGrid(title, columns, rows)) : h('p', { class: 'region-summary-empty',
        text: comparing ? '두 기간 모두 조회 조건에 해당하는 찾기 기록이 없습니다.' : '조회 조건에 해당하는 찾기 기록이 없습니다.' })));
}

function efficiencyTable(data, series, title) {
  const columns = data[series];
  const indices = columns.flatMap((row, i) => series === 'weekdays' || row.minutes || row.streetFindings ? [i] : []);
  const groups = [...data.districtHours, { name: data.total.name, [series]: columns }];
  const peak = Math.max(0, ...groups.flatMap((group) => group[series]
    .filter((hour) => hour.minutes).map((hour) => (60 * hour.matched) / hour.minutes)));
  return reportTable(title, [
    column('name', '구역'),
    ...indices.map((index) => column('time', columns[index].time, (district) => {
      const hour = district[series][index];
      const level = hour.minutes && peak ? Math.ceil((60 * hour.matched / hour.minutes) / peak * 4) : 0;
      return h('span', { class: 'report-heat-value', 'data-level': String(level) },
        h('strong', { text: rate(hour.matched, hour.minutes) }),
        hour.minutes ? h('small', { text: hours(hour.minutes) }) :
          hour.streetFindings ? h('small', { text: `찾기 ${reportNumber(hour.streetFindings)}건` }) : null);
    })),
  ], indices.length ? groups : [], '시간이 기록된 노방 활동이나 찾기 실적이 없습니다.',
  '활동시간에 연결된 찾기를 노방 순활동 인시간으로 나눕니다. 진할수록 효율이 높습니다.');
}

const intervalCols = [
  column('time', '기간'), column('findings', '찾기'), column('streetFindings', '노방 찾기'),
  column('minutes', '노방 순활동', (row) => hours(row.minutes)), column('matched', '노방 활동 중 찾기'),
  column('efficiency', '시간당 찾기', (row) => rate(row.matched, row.minutes)),
];

function weeklyRows(days, weekStart) {
  const weeks = [];
  for (const day of days) {
    const start = new Date(day.time + 'T00:00:00Z');
    start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - weekStart + 7) % 7);
    const key = start.toISOString().slice(0, 10);
    if (weeks.at(-1)?.key !== key) {
      weeks.push({ key, from: day.time, to: day.time, findings: 0, streetFindings: 0, minutes: 0, matched: 0 });
    }
    const week = weeks.at(-1);
    week.to = day.time;
    for (const count of ['findings', 'streetFindings', 'minutes', 'matched']) week[count] += day[count];
  }
  return weeks.map((week) => ({ ...week, time: `${week.from} ~ ${week.to}` }));
}

function periodDetail(days, initialWeekly, remember, weekStart) {
  const content = h('div');
  const daysButton = h('button', { type: 'button', class: 'btn small', text: '일별', onclick: () => view(false) });
  const weeksButton = h('button', { type: 'button', class: 'btn small', text: '주별', onclick: () => view(true) });
  const weekly = weeklyRows(days, weekStart);
  function view(byWeek) {
    remember(byWeek);
    daysButton.setAttribute('aria-pressed', String(!byWeek));
    weeksButton.setAttribute('aria-pressed', String(byWeek));
    const scroll = table(intervalCols, byWeek ? weekly : days);
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', byWeek ? '주별 찾기·노방 실적' : '일별 찾기·노방 실적');
    clear(content).append(scroll);
  }
  view(initialWeekly);
  return h('section', { class: 'report-block' },
    h('h3', { text: '기간별 찾기·노방 실적' }),
    h('p', { class: 'muted', text: '매주 ' + '일월화수목금토'[weekStart] + '요일부터 조회 기간에 포함된 날짜를 묶습니다.' }),
    h('div', { class: 'report-segments', role: 'group', 'aria-label': '실적 집계 단위' }, daysButton, weeksButton),
    content);
}

export async function mount(ctx) {
  useReportLayout(ctx.container);
  for (const stylesheet of ['/assets/css/analysis-detail.css', '/assets/css/region-weekly-trend.css', '/assets/css/region-overview.css']) {
    if (!document.querySelector(`link[href="${stylesheet}"]`)) {
      document.head.append(h('link', { rel: 'stylesheet', href: stylesheet }));
    }
  }
  ctx.container.classList.add('detail-analysis', 'region-analysis');
  const options = await ctx.api.get('/api/programs/regionData/data/filter-options');
  const routed = initialScope(ctx.initialQuery, options.districts, options);
  const initialView = ctx.initialQuery?.get('view') || ctx.viewState?.get('region.view', 'overview');
  const requestedRegion = ctx.initialQuery?.get('regionCode');
  const trendState = initialView === 'trend' ? {
    anchor: ctx.initialQuery?.get('anchor') || ctx.initialQuery?.get('to'),
    region: options.districts.some((row) => row.regionCode === requestedRegion) ? requestedRegion : '',
    district: districtKey(routed),
  } : {};
  const overview = h('div', { id: 'region-overview' });
  const trend = h('div', { id: 'region-trend', hidden: true });
  const growth = h('div', { id: 'region-growth', hidden: true });
  const trendFilters = h('div', { class: 'status-filter-panel' });
  const growthFilters = h('div', { class: 'status-filter-panel' });
  const exportHost = ctx.pageActions && h('div', { class: 'actions' });
  if (exportHost) ctx.pageActions.append(exportHost);
  let overviewStarted = false;
  let growthStarted = false;
  const tabs = Object.entries({ overview: '구역별 실적', trend: '구역별 8주 추이', growth: '성장 분석' })
    .map(([value, text]) => h('button', { type: 'button', class: 'btn', value, text, 'aria-controls': 'region-' + value,
      onclick: () => showAnalysis(value, true) }));
  const navigation = styleStatusTabs(h('div', { class: 'region-analysis-views', role: 'group', 'aria-label': '구역별 데이터 보기' }, tabs));
  const secondary = h('div', {}, h('div', { class: 'status-query-host' }, trendFilters, growthFilters), navigation, trend, growth);
  ctx.container.append(overview, secondary);

  async function showAnalysis(view, focus = false, selection = routed) {
    const fromTrend = !trend.hidden;
    ctx.viewState?.set('region.view', view);
    overview.hidden = view !== 'overview';
    secondary.hidden = !overview.hidden;
    trendFilters.hidden = trend.hidden = view !== 'trend';
    growthFilters.hidden = growth.hidden = view !== 'growth';
    if (exportHost) exportHost.hidden = overview.hidden;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.value === view));
    if (focus && overview.hidden) tabs.find(tab => tab.value === view).focus();
    if (view === 'trend' && !trend.firstChild) trend.append(weeklyTrend({ ...ctx, filterHost: trendFilters }, trendState));
    if (view === 'growth' && !growthStarted) {
      growthStarted = true;
      return startGrowth(fromTrend ? { district: trendState.district, to: trendState.anchor } : selection);
    }
    if (view === 'overview' && !overviewStarted) {
      overviewStarted = true;
      await mountOverview(ctx, overview, trend, trendState, options, routed, exportHost, showAnalysis);
    }
    if (focus && !overview.hidden) overview.querySelector('.region-summary-tabs [aria-pressed="true"]')?.focus();
  }

  async function startGrowth(selection) {
    clear(growthFilters);
    clear(growth).append(notice('info', '성장 분석을 불러오는 중입니다.'));
    try {
      const { mountGrowth } = await import('./growth-analysis.js');
      if (ctx.signal?.aborted) return;
      await mountGrowth({ ...ctx, container: clear(growth), filterHost: growthFilters, pageActions: null,
        performanceOptions: { districts: options.districts, choices: options }, performanceSelection: { ...selection } });
    } catch (error) {
      clear(growth).append(notice('error', errorMessage(error)), h('button', { type: 'button', class: 'btn',
        text: '다시 불러오기', onclick: () => startGrowth(selection) }));
    }
  }

  await showAnalysis(['trend', 'growth'].includes(initialView) ? initialView : 'overview');
}

function mountOverview(ctx, overview, trend, trendState, options, routed, exportHost, showAnalysis) {
  const navigation = h('div', { class: 'status-navigation-host' });
  const viewKeys = ['findings', 'participation', 'transitions', 'time'];
  const display = ctx.viewState?.get('region.overview-display', {}) || {};
  let active = Math.max(0, viewKeys.indexOf(display.view));
  let showWeekly = display.weekly === true;
  const initialPeriod = currentWeek(options.weekStart);

  const defaults = { ...initialPeriod, classification2: 'all', ...routed };
  if (!defaults.from || !defaults.to) defaults.allPeriod = 'true';
  delete defaults.classification;
  delete defaults.district;
  return mountData({ ...ctx, container: overview }, {
    navigation,
    defaults,
    resetDefaults: { ...currentWeek(options.weekStart), classification2: 'all' },
    emptyPeriodIsAll: true,
    path: '/data/overview',
    xlsx: 'region-data.xlsx',
    exportHost,
    exportLabel: '데이터 엑셀',
    fields(data, values) {
      const { className, employment, classification } = dimensionSelects(options, {
        ...values, classification: values.classification2 === 'all' ? '' : values.classification2,
      });
      classification.name = 'classification2';
      classification.options[0].value = 'all';
      const from = input('from', values.from ?? data.from ?? '', { type: 'date' });
      const to = input('to', values.to ?? data.to ?? '', { type: 'date' });
      const period = reportPeriod(from, to, { weekStart: options.weekStart, all: true });
      const presets = period.querySelector('.report-presets');
      presets.dataset.filterActions = '';
      period.append(input('allPeriod', String(!from.value || !to.value), { type: 'hidden' }));
      queueMicrotask(() => from.form?.addEventListener('formdata', (event) => {
        event.formData.set('allPeriod', String(!from.value || !to.value));
      }));
      return [period, field('구역', districtSelect(data.districts, 'scope', districtKey(values))),
        field('반', className), field('직업구분', employment), field('분류2', classification), ageFilters(values).element, presets,
      ];
    },
    render(data, values) {
      const rows = [...data.items, data.total];
      const share = (key) => (row) => Number.isFinite(row[key]) ? `${percent(row[key], row.members)} (${row[key]}명)` : '—';
      const scope = districtKey(values);
      if (!trend.firstChild) {
        trendState.district = scope;
        trendState.region = values.regionCode;
      }
      const available = new Map(data.districts.map((row) => [districtKey(row), districtName(row)]));
      const district = districtColumn(ctx.container, scope, available, data.total);
      const matchingDistricts = data.districts.filter((row) => !scope || districtKey(row) === scope);
      const shortNames = new Map(matchingDistricts.map((row) => [districtKey(row), row.districtName || row.districtCode]));
      const duplicates = new Set();
      const seenNames = new Set();
      for (const name of shortNames.values()) {
        if (seenNames.has(name)) duplicates.add(name);
        seenNames.add(name);
      }
      const districtLabel = (row) => {
        const name = shortNames.get(districtKey(row));
        return !name || duplicates.has(name) ? row.name : name;
      };
      const classification = data.classification2 === '__unclassified__' ? '미입력'
        : !data.classification2 || data.classification2 === 'all' ? '전체' : data.classification2;
      const dimension = (value, choices) => choices.find((item) => item.value === value)?.label
        ?? ({ __unclassified__: '미입력', __unlinked__: '미입력' })[value] ?? value;
      const filterSummary = [`찾기·단계 분류2 ${classification}`];
      if (values.className) filterSummary.push(`반 ${dimension(values.className, options.classes)}`);
      if (values.employment) filterSummary.push(`직업구분 ${dimension(values.employment, options.employments)}`);
      if (values.ageUnknown === 'true') filterSummary.push('대상자 나이 미상');
      else if (values.ageFrom || values.ageTo) filterSummary.push(`대상자 나이 ${values.ageFrom || '제한 없음'}~${values.ageTo || '제한 없음'}세`);
      const views = [
        ['찾기 증감', () => findingSummary(data, districtColumn(ctx.container, scope, available, data.total, districtLabel), districtLabel)],
        ['참여 현황', () => [reportTable('구역별 노방·소셜링 참여 구성', [
          district, column('members', '명부'), column('streetOnly', '노방만'),
          column('both', '두 활동 모두'), column('socialingOnly', '소셜링만'), column('neither', '두 활동 기록 없음'),
        ], rows, undefined, '명부 인원을 노방만, 소셜링만, 두 활동 모두, 기록 없음으로 나눠 집계합니다.'),
        reportTable('구역별 핵심 지표', [
          district, column('street', '노방 참여', share('street')),
          column('socialing', '소셜링 참여', share('socialing')), column('combined', '합산 참여', share('combined')),
          column('minutes', '노방 순활동', (row) => hours(row.minutes)),
          column('efficiency', '시간당 찾기', (row) => rate(row.matched, row.minutes)),
          column('findings', '찾기 실적'),
        ], rows, undefined, '참여율의 분모는 조회 범위 내 명부 인원입니다.')]],
        ['단계향상률', () => [cohortTable(data.stages, '구역'),
          reportTable('기간 내 단계별 실적', [column('district', '구역'),
          ...data.stages.metrics.map(({ key, label }) => column(key, label, (row) => reportNumber(row.values[key])))],
          [...data.stages.rows, { district: '조회 합계', values: data.stages.total }])]],
        ['시간대·기록', () => [efficiencyTable(data, 'hours', '시간대별 노방 효율'),
          efficiencyTable(data, 'weekdays', '요일별 노방 효율'),
          periodDetail(data.days, showWeekly, (byWeek) => {
            showWeekly = byWeek;ctx.viewState?.set('region.overview-display', { view: viewKeys[active], weekly: showWeekly });
          }, options.weekStart)]],
      ];
      const body = h('div');
      const buttons = views.map(([label], index) => h('button', { type: 'button', class: 'btn', text: label,
        onclick: () => show(index) }));
      function show(index) {
        active = index;
        ctx.viewState?.set('region.overview-display', { view: viewKeys[active], weekly: showWeekly });
        buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
        clear(body).append(...[views[index][1]()].flat());
      }
      show(active);
      clear(navigation).append(styleStatusTabs(h('div', { class: 'region-summary-tabs', role: 'group', 'aria-label': '구역별 분석 보기' }, buttons,
        h('button', { class: 'btn', type: 'button', text: '구역별 8주 추이', 'aria-controls': 'region-trend', 'aria-pressed': 'false',
          onclick: () => showAnalysis('trend', true) }),
        h('button', { class: 'btn', type: 'button', text: '성장 분석', 'aria-controls': 'region-growth', 'aria-pressed': 'false',
          onclick: () => showAnalysis('growth', true, {
            ...values, district: scope, classification: values.classification2 === 'all' ? '' : values.classification2,
          }) }))));
      return [
        h('div', { class: 'region-summary-scope' },
          h('strong', { text: `${periodLabel(data)} · ${available.get(scope) || '전체 구역'}` }),
          h('span', { text: filterSummary.join(' · ') })),
        periodCards(data.total),
        body,
      ];
    },
  });
}
