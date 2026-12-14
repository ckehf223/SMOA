import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { action, input } from './business-ui.js';
import { calendarPeriod, reportNumber, reportScopeFromQuery } from './report-view.js';
import { icon } from '../js/icons.js';
import { createDistrictTables } from './district-daily-tables.js';
import { districtVisualDefinitions, districtVisuals } from './district-daily-visuals.js';

const API = '/api/programs/districtDailyReport/data/report';
const target = ['target', '목표'];
const actual = ['actual', '결과'];
const rate = ['rate', '달성률'];
const progress = [target, actual, rate];
const stageProgress = [['daily', '일일'], ['cumulative', '주간 누적 결과'], target, rate];
const performance = [
  ['findB', '찾B', [actual]],
  ['findA', '찾A', progress],
  ['yukTta', '육따(합A)', progress],
  ['youngTta', '영따', [target, actual]],
  ['gospelNew', '복음방 신규', [target, actual]],
  ['gospelHolding', '복음방 보유', progress],
];
const dailyPerformance = [...performance.slice(0, 2), ['hapB', '합B', progress], ...performance.slice(2)];
const holdings = [
  ['findB', '찾B'], ['findA', '찾A'], ['hapB', '합B'], ['hapA', '합A'],
  ['youngTta', '영따'], ['gospelB', '복B'], ['gospelA', '복A'], ['gospelD', '복D'],
];
const REPORTS = [
  { title: '일일 신규 데이터', key: 'day', period: 'day', groups: dailyPerformance },
  { title: '주간 현황', key: 'week', period: 'week', week: '일~토', groups: performance },
  { title: '월간 현황', key: 'month', period: 'month', groups: performance },
  { title: '현재 단계별 보유', key: 'holdings', period: 'day', groups: holdings },
  { title: '찾B·만픽', key: 'findBManpik', period: 'findBWeek', week: '일~토',
    groups: [['findB', '찾B', stageProgress], ['manpik', '만픽', stageProgress]] },
  { title: '찾A·합B', key: 'findAHapB', period: 'findAWeek', week: '월~일',
    groups: [['findA', '찾A', stageProgress], ['hapB', '합B', stageProgress]] },
];
const seoulDay = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const comparisonPeriods = [['day', '일일'], ['week', '주간'], ['month', '월간']];
const VISUALS = districtVisualDefinitions(REPORTS);
const metric = value => Number.isFinite(value) ? reportNumber(value) : '—';
const periodMetrics = period => (period === 'day' ? dailyPerformance : performance)
  .filter(([key]) => key !== 'gospelHolding').map(([key, title]) => [key, title]);

function overview(data, choices, reportView) {
  const selected = data.districts.find((row) => row.regionCode === choices.regionCode && row.districtCode === choices.districtCode);
  const region = data.districts.find((row) => row.regionCode === choices.regionCode);
  const label = [data.date, region?.regionName || '권한 내 모든 지역', selected?.name].filter(Boolean).join(' · ');
  const jump = select([['', '보고 바로가기'], ...VISUALS.map(({ key, title }) => [key, title])], '',
    { name: 'reportJump', class: 'district-report-jump', 'aria-label': '보고 바로가기' });
  jump.addEventListener('change', () => {
    const section = reportView.querySelector(`#district-report-${jump.value}`);
    if (!section) return;
    section.scrollIntoView({ block: 'start' });
    section.querySelector('h3').focus({ preventScroll: true });
    jump.value = '';
  });
  const values = VISUALS[0].groups;
  return h('section', { class: 'panel district-report-overview' },
    h('div', { class: 'district-report-overview-head' }, h('div', { class: 'district-report-section-title' },
      h('h3', { text: '일일 결과' }), h('p', { text: label })), jump),
    h('dl', { class: 'district-report-kpis' }, values.map(([key, name]) => h('div', { 'data-metric': key },
      h('dt', { text: name }), h('dd', { text: metric(data.total?.day?.[key]?.actual) })))));
}

function districtComparison(data, settings, viewState, onControls) {
  const period = select(comparisonPeriods, settings.period);
  const measure = select(periodMetrics(period.value), settings.metric);
  const controls = { period, metric: measure };
  function updateMeasures(value) {
    const choices = periodMetrics(period.value);
    measure.replaceChildren(...select(choices, choices.some(([key]) => key === value) ? value : 'findB').children);
  }
  const remembered = viewState?.bind('district-report.chart', controls, {
    afterRestore: saved => updateMeasures(saved.metric),
  });
  Object.assign(settings, { period: period.value, metric: measure.value });
  onControls?.(controls, remembered);
  const rangeText = h('p');
  const graphic = h('div', { class: 'district-comparison-graphic' });
  const scaleText = h('p', { class: 'district-comparison-scale muted', role: 'status' });
  const multiRegion = new Set(data.rows.map((row) => row.regionCode)).size > 1;
  const displayName = (row) => multiRegion
    ? [row.regionName, row.districtName || row.districtCode].filter(Boolean).join(' / ')
    : row.districtName || row.districtCode;

  function render() {
    settings.period = period.value;
    settings.metric = measure.value;
    const selected = data.periods[settings.period];
    rangeText.textContent = selected.from === selected.to ? selected.from : `${selected.from} ~ ${selected.to}`;
    const values = data.rows.map((row) => {
      const amount = row[settings.period]?.[settings.metric]?.actual;
      return { name: displayName(row), amount: Number.isFinite(amount) ? amount : null };
    }).sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
    const known = values.filter(({ amount }) => amount !== null);
    if (!known.length) {
      graphic.replaceChildren(h('p', { class: 'notice', text: '선택한 항목의 구역별 집계가 없습니다.' }));
      scaleText.textContent = '';
      return;
    }
    const peak = known[0].amount;
    const bars = values.map(({ name, amount }) => h('li', {},
      h('span', { class: 'district-comparison-name', text: name }),
      amount === null
        ? h('span', { class: 'district-comparison-unknown', 'aria-hidden': 'true' })
        : h('meter', { min: 0, max: Math.max(1, peak), optimum: Math.max(1, peak), value: amount, 'aria-hidden': 'true' }),
      h('strong', { class: 'district-comparison-value', 'aria-label': amount === null ? '미집계' : null,
        text: amount === null ? '—' : metric(amount) + '건' })));
    graphic.replaceChildren(h('ul', { class: 'district-comparison-bars', 'aria-label': measure.selectedOptions[0].textContent + ' 실적' }, bars));
    const missing = values.length - known.length;
    scaleText.textContent = [peak > 0 ? `막대 최댓값 ${metric(peak)}건` : '집계된 구역의 결과 0건',
      missing ? `— 미집계 ${missing}개 구역` : null].filter(Boolean).join(' · ');
  }

  period.addEventListener('change', () => {
    updateMeasures(measure.value);
    render();
    remembered?.capture();
  });
  measure.addEventListener('change', render);
  render();
  return h('section', { class: 'panel district-comparison', 'aria-labelledby': 'district-comparison-title' },
    h('header', { class: 'district-comparison-head' },
      h('div', { class: 'district-report-section-title' }, h('h3', { id: 'district-comparison-title', text: '구역별 실적 비교' }), rangeText),
      h('div', { class: 'district-comparison-filters' }, field('기간', period), field('항목', measure))),
    graphic, scaleText);
}

export async function mount(ctx) {
  if (!document.getElementById('district-daily-report-style')) {
    document.head.append(h('link', { id: 'district-daily-report-style', rel: 'stylesheet', href: '/assets/css/district-daily-report.css' }));
  }
  ctx.container.classList.add('district-daily-report');
  const initial = ctx.initialQuery || new URLSearchParams();
  const scope = reportScopeFromQuery(new URLSearchParams({
    ...ctx.viewState?.get('district-report.period', {}), ...ctx.viewState?.get('district-report.scope', {}),
    ...Object.fromEntries(initial),
  }));
  const date = input('date', scope.date || seoulDay(), { type: 'date', required: true });
  const rememberedDate = ctx.viewState?.bind('district-report.period', { date });
  const region = select([['', '권한 내 모든 지역']], '', { name: 'regionCode' });
  const district = select([['', '전체 구역']], '', { name: 'districtCode', disabled: true });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회');
  const today = action('오늘', () => {
    date.value = seoulDay();
    date.dispatchEvent(new Event('input',{bubbles:true}));
    void load();
  }, 'ghost');
  const yesterday = action('어제', () => {
    date.value=calendarPeriod('yesterday',0,seoulDay())[0];
    date.dispatchEvent(new Event('input',{bubbles:true}));
    void load();
  }, 'ghost');
  const ariaStatus = h('div', { role: 'status' });
  const reports = h('div');
  const initialPeriod = initial.get('period');
  const chart = { period: comparisonPeriods.some(([value]) => value === initialPeriod) ? initialPeriod : 'day', metric: 'findB',
    ...ctx.viewState?.get('district-report.chart', {}) };
  let districtOptions = [];
  let rememberedScope, rememberedChart, chartControls;
  let tablesOpen = false;
  let tableView;

  function updateDistricts(value = '') {
    const choices = districtOptions.filter((row) => row.regionCode === region.value);
    district.replaceChildren(...select([['', '전체 구역'], ...choices.map((row) => [row.districtCode, row.name])], value).children);
    district.value = choices.some((row) => row.districtCode === value) ? value : '';
    district.disabled = !region.value || !choices.length;
  }

  async function load(override = null) {
    if (!form.checkValidity()) { form.reportValidity();return; }
    rememberedDate?.capture();
    const choices = { date: date.value, regionCode: override?.regionCode ?? region.value,
      districtCode: override?.districtCode ?? district.value };
    const params = new URLSearchParams(Object.entries(choices).filter(([, value]) => value));
    submit.disabled = today.disabled = yesterday.disabled = date.disabled = region.disabled = district.disabled = true;
    reports.setAttribute('aria-busy', 'true');
    ariaStatus.replaceChildren(notice('info', '구역별 보고를 조회하는 중입니다.'));
    try {
      const data = await ctx.api.get(API + '?' + params);
      date.value = data.date;
      districtOptions = data.districts;
      const regions = [...new Map(districtOptions.map((row) => [row.regionCode, row.regionName || row.regionCode]))];
      region.replaceChildren(...select([['', '권한 내 모든 지역'], ...regions], choices.regionCode).children);
      region.value = regions.some(([code]) => code === choices.regionCode) ? choices.regionCode : '';
      updateDistricts(choices.districtCode);
      rememberedScope = ctx.viewState?.bind('district-report.scope', { regionCode: region, districtCode: district }, {
        afterRestore(saved) { updateDistricts(saved.districtCode || ''); },
      });
      rememberedScope?.capture();
      clear(ariaStatus);
      if (data.rows.length) {
        tablesOpen = tableView?.open ?? tablesOpen;
        tableView = createDistrictTables(data, REPORTS, { open: tablesOpen });
        const visuals = districtVisuals(data, VISUALS);
        clear(reports).append(overview(data, choices, visuals), visuals,
          districtComparison(data, chart, ctx.viewState,
            (controls, binding) => { chartControls = controls;rememberedChart = binding; }), tableView);
      } else clear(reports).append(h('section', { class: 'panel' }, h('h3', { text: '조회할 구역이 없습니다' }),
        h('p', { class: 'muted', text: '지역과 구역 조건을 확인하고 다시 조회하세요.' })));
    } catch (error) {
      ariaStatus.replaceChildren(h('section', { class: 'panel' }, h('h3', { text: '구역별 보고를 불러오지 못했습니다' }),
        notice('error', errorMessage(error)), reports.hasChildNodes()
          ? h('p', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' }) : null,
        action('다시 조회', () => load(choices))));
    } finally {
      submit.disabled = today.disabled = yesterday.disabled = date.disabled = region.disabled = false;
      updateDistricts(choices.districtCode);
      reports.setAttribute('aria-busy', 'false');
    }
  }

  const dateField = field('기준일', date);
  dateField.classList.add('district-report-date');
  const form = h('form', { class: 'panel district-report-filters', 'aria-label': '구역별 조회 조건', onsubmit: (event) => {
    event.preventDefault();
    if (!submit.disabled) void load();
  } }, dateField, field('지역', region), field('구역', district), h('div', { class: 'district-report-filter-actions' },
    action('조건 초기화', () => {
      if (submit.disabled) return;
      date.value = seoulDay();region.value = '';updateDistricts();
      Object.assign(chart, { period: 'day', metric: 'findB' });
      if (chartControls) { chartControls.period.value = 'day';chartControls.metric.value = 'findB'; }
      rememberedDate?.capture();rememberedScope?.capture();rememberedChart?.capture();
      ctx.viewState?.set('district-report.scope', { regionCode: '', districtCode: '' });
      ctx.viewState?.set('district-report.chart', { period: 'day', metric: 'findB' });
      void load();
    }, 'ghost'), yesterday, today, submit));
  region.addEventListener('change', () => updateDistricts());
  clear(ctx.container).append(form, ariaStatus, reports);
  await load(scope);
}
