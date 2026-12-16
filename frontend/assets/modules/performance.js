import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { reportCards, reportExport, reportNumber, reportPeriod, reportTable, useReportLayout } from './report-view.js';
import { ageFilters, cohortTable, currentWeek, dimensionSelects, initialScope, introducerSelect, periodLabel, reportQuery, reportSelection, resetConditions } from './performance-filters.js';
import { mountFindingDetail, mountFullTime } from './member-history.js';
import { classGoalMatrix } from './class-goal-matrix.js';
import { styleStatusTabs } from './status-tabs.js';

const countText = (value) => Number.isFinite(value) ? `${reportNumber(value)}건` : '—';
const ratio = (count, baseline) => Number.isFinite(count) && Number.isFinite(baseline) && baseline > 0 ? (100 * count) / baseline : null;
const percent = (value) => value === null ? '—' : `${value.toFixed(1)}%`;
const duration = (minutes) => Number.isFinite(minutes)
  ? `${reportNumber(Math.floor(minutes / 60))}시간 ${minutes % 60}분` : '—';

const stageCompare = (data) => data.metrics.slice(1).map((metric, index) => {
  const previous = data.metrics[index];
  const denominator = data.total[previous.key];
  return { stage: metric.label, prior: previous.label, previous: denominator, current: data.total[metric.key],
    rate: percent(ratio(data.total[metric.key], denominator)) };
});

function stageCell(metric, prior, values, total) {
  const count = values[metric.key];
  if (!prior) return reportNumber(count);
  const value = ratio(count, values[prior.key]);
  const overall = ratio(total[metric.key], total[prior.key]);
  const delta = value === null || overall === null ? null : Math.round((value - overall) * 10) / 10;
  const direction = delta > 0 ? 'over' : delta < 0 ? 'under' : null;
  return h('span', { class: 'report-heat-value', 'data-delta': direction },
    h('strong', { text: countText(count) }),
    h('small', { text: percent(value) }),
    direction ? h('small', { text: `${delta > 0 ? '+' : ''}${delta.toFixed(1)}%p` }) : null);
}

function performanceBars(items, showDistrict = false, max = null) {
  const maximum = max ?? Math.max(1, ...items.map((row) => Number.isFinite(row.value) ? row.value : 0));
  return h('ul', { class: 'performance-bars' }, items.map(({ label, district, value, format, rate }) =>
    h('li', {},
      h('div', { class: 'performance-bar-name' }, h('strong', { text: label }),
        showDistrict ? h('small', { text: district }) : null),
      h('progress', { class: 'performance-bar-track', max: maximum, value: Number.isFinite(value) ? value : 0,
        'aria-hidden': 'true' }),
      h('strong', { class: 'performance-bar-value', text: format(value) }),
      rate === undefined ? null : h('span', { class: 'performance-bar-rate', text: percent(rate),
        title: '직전 단계 신규 건수 대비 비율' }))));
}

function stageOverview(data) {
  const items = data.metrics.map((metric, index) => ({
    label: metric.label, value: data.total[metric.key], format: countText,
    rate: index ? ratio(data.total[metric.key], data.total[data.metrics[index - 1].key]) : null,
  }));
  return h('section', { class: 'performance-insight panel' },
    h('header', { class: 'performance-insight-head' },
      h('div', {}, h('h2', { text: '단계별 신규 실적' }),
        h('p', { text: '건수는 같은 기간의 단계별 신규 기록입니다. 비율은 직전 단계 건수 기준입니다.' })),
      h('span', { class: 'performance-legend', text: '신규 건수 / 직전 단계 대비' })),
    performanceBars(items),
    h('p', { class: 'performance-help', text: '직전 단계 건수가 0이거나 집계되지 않은 비율은 —로 표시합니다. 단계마다 집계 대상이 달라 100%를 넘을 수 있습니다.' }));
}

function rankingOverview(data, group, viewState) {
  const available = data.metrics.filter(({ key }) => ['findings', 'manpik', 'activities', 'minutes'].includes(key));
  const metric = select(available.map(({ key, label }) => [key, key === 'minutes' ? '노방 시간' : label]),
    viewState?.get('overview.metric', available[0]?.key) || available[0]?.key, { 'aria-label': '비교 지표' });
  const body = h('div');
  const render = () => {
    const key = metric.value;
    viewState?.set('overview.metric', key);
    const format = key === 'minutes' ? duration : countText;
    const ranked = data.rows.filter((row) => Number.isFinite(row.values[key]) && row.values[key] > 0)
      .toSorted((a, b) => b.values[key] - a.values[key]);
    const cutoff = ranked[Math.min(ranked.length, 5) - 1]?.values[key];
    const items = ranked.filter((row) => row.values[key] >= cutoff).map((row) => ({
      label: row.group, district: row.district, value: row.values[key], format,
    }));
    clear(body).append(items.length ? performanceBars(items.slice(0, 8), group !== '반')
      : notice('info', '선택한 지표에 실적이 기록된 항목이 없습니다.'));
    if (items.length > 8) body.append(h('details', { class: 'performance-ratio-details' },
      h('summary', { text: `동률 ${reportNumber(items.length - 8)}개 더 보기` }),
      performanceBars(items.slice(8), group !== '반', items[0].value)));
  };
  metric.addEventListener('change', render);
  render();
  return h('section', { class: 'performance-insight panel' },
    h('header', { class: 'performance-insight-head' }, h('div', {}, h('h2', { text: `주요 ${group} 실적` }),
      h('p', { text: '상위 5개와 같은 수치의 항목을 함께 표시합니다.' })), field('비교 지표', metric)), body);
}

function classParticipation(detail) {
  const cardGrid = h('div', { class: 'class-participation-cards' }, detail.engagement.map(row =>
    h('article', {}, h('h3', { text: row.className }), h('div', { class: 'class-card-rate' },
      h('small', { text: '전체 활동자율' }), h('strong', { text: percent(ratio(row.active, row.roster)) })),
    h('dl', {}, [['현재 명부', row.roster], ['전체 활동자', row.active], ['적극적 활동자', row.proactive],
      ['노방 참여', row.street], ['소셜링 참여', row.social]].map(([label, value]) =>
      h('div', {}, h('dt', { text: label }), h('dd', { text: reportNumber(value) + '명' })))))));
  return h('div', { class: 'class-participation' },
    h('section', { class: 'performance-insight panel' }, h('header', { class: 'performance-insight-head' },
      h('div', {}, h('h2', { text: '반별 활동 기록 참여' }),
      h('p', { text: '현재 명부에서 기간 내 지역활동기록 상태 1~3을 기록한 구성원을 한 번씩 셉니다.' }))),
    detail.engagement.length ? cardGrid : h('p', { class: 'muted', text: '해당하는 반 명부가 없습니다.' })),
    h('details', { class: 'performance-ratio-details' }, h('summary', { text: '반별 활동 기록 표로 보기' }), reportTable('반별 활동 기록 참여', [
      { key: 'className', label: '반' }, { key: 'roster', label: '현재 명부' }, { key: 'active', label: '전체 활동자' },
      { key: 'proactive', label: '적극적 활동자' }, { key: 'street', label: '노방 참여' }, { key: 'social', label: '소셜링 참여' },
      { label: '전체 활동자율', render: (row) => percent(ratio(row.active, row.roster)) },
    ], detail.engagement, '해당하는 반 명부가 없습니다.')));
}

function classGoalTable(detail, choices, selectedClass, metrics) {
  const { stages, rows, hasGoals } = classGoalMatrix(detail.goals, choices.classes, selectedClass, metrics);
  const columns = ['목표', '실적', '달성률'];
  const table = h('table', { class: 'data class-goal-table', 'data-grid-pin-first': '' },
    h('thead', {},
      h('tr', {}, h('th', { scope: 'col', rowspan: 2, text: '반' }),
        stages.map(stage => h('th', { scope: 'colgroup', colspan: 3, text: stage }))),
      h('tr', {}, stages.flatMap(stage => columns.map(label =>
        h('th', { scope: 'col', 'aria-label': stage + ' ' + label, text: label }))))),
    h('tbody', {}, rows.length ? rows.map(row => h('tr', {},
      h('th', { scope: 'row', text: row.className }), row.cells.flatMap(cell => [
        h('td', { text: countText(cell.target) }), h('td', { text: countText(cell.actual) }),
        h('td', { class: cell.rate >= 100 ? 'class-goal-achieved' : null, text: percent(cell.rate) }),
      ]))) : h('tr', {}, h('td', { colspan: 1 + stages.length * 3, text: '조회 조건에 해당하는 1·2·3반이 없습니다.' }))));
  return h('section', { class: 'report-block class-goal-block', 'aria-label': '반별 목표 달성' },
    h('h3', { text: '반별 목표 달성' }),
    h('p', { text: '기간이 일치하는 목표와 같은 반의 전체 분류·직업 실적을 비교합니다. 미설정 목표는 —로 표시합니다.' }),
    !hasGoals ? h('p', { class: 'muted', text: '선택한 기간과 구역에 등록된 반별 목표가 없습니다.' }) : null,
    h('p', { class: 'muted report-scroll-hint', text: '표를 옆으로 밀어 다른 단계 보기' }),
    h('div', { class: 'table-wrap', role: 'region', 'aria-label': '반별 목표 달성 표', tabindex: 0 }, table));
}

function leaders(data, selectMember) {
  const stages = data.metrics.filter((m) => ['findings', 'findA', 'habB', 'bokshin', 'cardReceived'].includes(m.key));
  const cards = stages.map((m) => {
    const top = Math.max(0, ...data.rows.map((r) => r.values[m.key]));
    const tied = top ? data.rows.filter((r) => r.values[m.key] === top) : [];
    return h('article', {}, h('h3', { text: m.label }),
      top ? h('p', {}, h('strong', { text: reportNumber(top) }), '건', tied.length > 1 ? h('small', { text: '공동 1위' }) : null)
        : h('p', { class: 'muted', text: '실적 없음' }),
      tied.map((row) => h('button', { class: 'report-group-link', type: 'button',
        text: row.group + ' · ' + row.district, onclick: () => selectMember(row.selection) })));
  });
  return h('section', { class: 'panel performance-insight' }, h('header', { class: 'performance-insight-head' },
    h('div', {}, h('h2', { text: '단계별 최다 창출자' }), h('p', { text: '조회 조건에 해당하는 인도자의 단계별 신규 건수입니다.' }))),
    h('div', { class: 'performance-leader-cards' }, cards));
}

function renderOverview(results, data, group, districtName, classification, className, chooseMember, viewState) {
  const total = { district: '전체', values: data.total };
  const columns = [];
  if (group) columns.push({ label: group, render: (row) => row === total
    ? h('strong', { class: 'report-total', text: '합계' }) : chooseMember ? h('button', { class: 'btn small', type: 'button', text: row.group, onclick: () => chooseMember(row.selection) }) : row.group });
  columns.push({ label: '구역', render: (row) => row === total && !group
    ? h('strong', { class: 'report-total', text: row.district }) : row.district });
  const counts = data.metrics.map((metric, index) => ({
    label: metric.label,
    render: (row) => group ? reportNumber(row.values[metric.key])
      : stageCell(metric, data.metrics[index - 1], row.values, data.total),
  }));
  const visible = data.rows.length ? [...data.rows, total] : [];
  const cards = group ? [
    ['찾B', countText(data.total.findings), null, 'target'],
    ['만픽', countText(data.total.manpik), null, 'flow'],
    ['활동 건수', countText(data.total.activities), null, 'activity'],
    ['노방 활동 시간', duration(data.total.minutes), null, 'clock'],
  ] : data.metrics.slice(0, 4).map(({ key, label }) => [label, countText(data.total[key]), null, 'flow']);
  const stageColumns = data.metrics.filter((metric) => !['activities', 'minutes', 'matched'].includes(metric.key))
    .map((metric) => ({ label: metric.label, render: (row) => reportNumber(row.values[metric.key]) }));
  const activityColumns = [
    { label: '활동 건수', render: (row) => reportNumber(row.values.activities) },
    { label: '노방 순활동시간', render: (row) => duration(row.values.minutes) },
    { label: '본인 활동 중 찾기', render: (row) => reportNumber(row.values.matched) },
    { label: '시간당 찾기', render: (row) => row.values.minutes ? (row.values.matched * 60 / row.values.minutes).toFixed(2) + '건' : '—' },
  ];
  const stages = reportTable(group ? '기간 내 단계별 실적' : '기간별 단계 실적과 비율', [...columns, ...(group ? stageColumns : counts)], visible,
    '선택 조건에 해당하는 실적이 없습니다.', group
      ? '찾은 날짜와 저장된 단계 날짜를 기준으로 집계합니다.' + (group === '반' ? ' 담당 구역이 포함된 반 전체를 조회할 수 있습니다. 구역을 선택하면 해당 구역만 집계합니다.' : '')
      : '각 칸에 신규 건수, 직전 단계 대비 비율, 조회 범위 전체 비율과의 차이를 표시합니다.');
  const participation = group && reportTable(group === '반' ? '반별 참여 데이터' : '개인별 참여와 실적',
    [...columns, ...activityColumns], visible, '선택 조건에 해당하는 활동이 없습니다.',
    '활동 건수는 선택한 분류의 기록입니다. 노방 순활동시간은 한 사람의 겹치는 구간을 합산하며, 시간당 찾기는 본인 활동 중 찾기를 순활동시간으로 나눈 값입니다.');
  clear(results).append(
    h('div', { class: 'performance-result-scope' },
      h('strong', { text: periodLabel(data.period) }),
      h('span', { text: [districtName, '분류2 ' + (classification || '전체'), className ? '반 ' + className : null].filter(Boolean).join(' · ') })),
    ...(group ? group === '반' ? [stages, participation, cohortTable(data, group)] : [participation, stages, cohortTable(data, group)] : [stages]),
    reportCards(cards, '기간 실적 요약'),
    data.rows.length ? group ? rankingOverview(data, group, viewState) : stageOverview(data)
      : notice('info', '선택 조건에 해당하는 실적이나 활동 기록이 없습니다.'));
  if (!group && data.rows.length) results.append(h('details', { class: 'performance-ratio-details' },
    h('summary', { text: '비율 산출 건수 보기' }), reportTable('전체 단계별 실적 비율', [
    { key: 'prior', label: '직전 단계' }, { key: 'stage', label: '비교 단계' },
    { label: '직전 건수', render: (row) => reportNumber(row.previous) },
    { label: '비교 건수', render: (row) => reportNumber(row.current) },
    { key: 'rate', label: '실적 비율' },
  ], stageCompare(data), undefined, '같은 조회 기간의 두 단계 건수를 비교합니다.')));
}

async function preparePerformance(ctx) {
  useReportLayout(ctx.container);
  if (!document.querySelector('link[href="/assets/css/performance-analysis.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/performance-analysis.css' }));
  }
  ctx.container.classList.add('performance-analysis');
  const base = '/api/programs/' + ctx.programId;
  const [districts, choices] = await Promise.all([ctx.api.get(base + '/options'), ctx.api.get(base + '/data/filter-options')]);
  return { ...ctx, performanceOptions: { districts, choices }, performanceSelection: initialScope(ctx.initialQuery, districts, choices) };
}

export async function mountFindingEfficiency(ctx) {
  const prepared = await preparePerformance(ctx);
  await mountFindingDetail(prepared, prepared.container);
}

export async function mount(ctx) {
  ctx = await preparePerformance(ctx);
  const member = ctx.programId === 'memberData';
  const classView = ctx.programId === 'classData';
  const tabs = [{ id: 'summary', label: member ? '개인별 분석' : classView ? '반별 분석' : '단계별 실적', open: mountOverview }];
  if (member || classView) tabs.push({ id: 'growth', label: '성장 분석', open: async (tab) => {
    const selection = { ...tab.performanceSelection };
    const { mountGrowth } = await import('./growth-analysis.js');
    if (!tab.signal?.aborted) await mountGrowth({ ...tab, performanceSelection: selection });
  } });
  if (member || classView) tabs.push({ id: 'findings', label: '찾기효율분석', open: (tab) => mountFindingDetail(tab, tab.container) });
  if (member) tabs.push({ id: 'full-time', label: '전일자 전도현황', open: (tab) => mountFullTime(tab, tab.container) });
  if (!member && !classView) tabs.unshift({ id: 'strength', label: '단계 강약 분석', open: async (tab) => {
    const { mountStageStrength } = await import('./stage-strength.js');
    await mountStageStrength(tab, tab.container);
  } }, { id: 'weekly-trend', label: '구역별 8주 추이', open: async (tab) => {
    const { weeklyTrend } = await import('./region-weekly-trend.js');
    if (!document.querySelector('link[href="/assets/css/region-weekly-trend.css"]'))
      document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/region-weekly-trend.css' }));
    useReportLayout(tab.container);
    tab.container.append(weeklyTrend(tab, {}));
  } });
  await mountTabs(ctx, tabs);
}

async function mountTabs(ctx, tabs) {
  const namespace = ctx.programId + '-performance';
  const filterHost = h('div', { class: 'status-query-host' });
  const tablist = h('div', { class: 'performance-history-tabs', role: 'tablist', 'aria-label': '조회 화면' });
  const headerExports = ctx.pageActions && ctx.programId !== 'stagePerformance' && ctx.permissions?.export;
  const rememberedTab = ctx.initialQuery?.get('view') === 'growth' ? 'growth' : ctx.viewState?.get('performance.tab', tabs[0].id);
  let active = Math.max(0, tabs.findIndex(({ id }) => id === rememberedTab));
  const items = tabs.map(({ id, label, open }, index) => {
    const tabId = namespace + '-' + id;
    return { open, started: false, mountVersion: 0, actionSlot: headerExports ? h('div', { class: 'actions' }) : null,
      button: h('button', { type: 'button', class: 'btn', role: 'tab', id: tabId, text: label,
        'aria-controls': tabId + '-panel', onclick: () => { void activate(index); } }),
      filters: h('div', { class: 'status-filter-panel' }),
      panel: h('section', { role: 'tabpanel', id: tabId + '-panel', 'aria-labelledby': tabId }),
    };
  });
  tablist.append(...items.map((tab) => tab.button));
  styleStatusTabs(tablist);
  filterHost.append(...items.map(tab => tab.filters));
  if (headerExports) ctx.pageActions.append(...items.map(tab => tab.actionSlot));
  tablist.addEventListener('keydown', (event) => {
    const next = { ArrowLeft: (active + items.length - 1) % items.length, ArrowRight: (active + 1) % items.length,
      Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].button.focus();
    void activate(next);
  });
  ctx.container.append(filterHost, tablist, ...items.map((tab) => tab.panel));
  await activate(active);

  async function activate(index) {
    active = index;
    ctx.viewState?.set('performance.tab', tabs[index].id);
    items.forEach(({ button, panel, filters, actionSlot }, i) => {
      button.setAttribute('aria-selected', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
      panel.hidden = i !== index;
      filters.hidden = i !== index;
      if (actionSlot) actionSlot.hidden = i !== index;
    });
    const tab = items[index];
    const scoped = ['summary', 'findings'].includes(tabs[index].id) && ['memberData', 'classData'].includes(ctx.programId);
    const version = JSON.stringify(ctx.performanceSelection);
    if (tab.started && (!scoped || tab.selection === version)) return;
    tab.started = true;
    tab.selection = version;
    const mountVersion = ++tab.mountVersion;
    clear(tab.panel);
    clear(tab.filters);
    try {
      await tab.open({ ...ctx, container: tab.panel, filterHost: tab.filters, pageActions: tab.actionSlot, shareSelection(values) {
        if (tab.mountVersion !== mountVersion) return;
        Object.assign(ctx.performanceSelection, values);
        tab.selection = JSON.stringify(ctx.performanceSelection);
      } });
    } catch (error) {
      if (tab.mountVersion !== mountVersion) return;
      clear(tab.panel).append(notice('error', errorMessage(error)), h('button', {
        type: 'button', class: 'btn', text: '다시 불러오기', onclick: () => {
          clear(tab.panel);
          tab.started = false;
          void activate(index);
        },
      }));
    }
  }
}

async function mountOverview(ctx) {
  const base = '/api/programs/' + ctx.programId;
  const { districts, choices } = ctx.performanceOptions;
  const group = { memberData: '활동자·인도자', classData: '반' }[ctx.programId];
  const selection = { ...ctx.performanceSelection, ...ctx.viewState?.get('overview.filters', {}) };
  const dates = currentWeek(choices.weekStart);
  const from = h('input', { type: 'date', value: selection.from ?? dates.from });
  const to = h('input', { type: 'date', value: selection.to ?? dates.to });
  const district = select([['', '전체 구역'], ...districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name])],
    selection.district, { 'aria-label': '구역' });
  const ages = ageFilters(selection);
  const controls = { ...dimensionSelects(choices, selection), from, to, district,
    ageFrom: ages.ageFrom, ageTo: ages.ageTo, ageUnknown: ages.ageUnknown };
  const { classification, className, employment } = controls;
  const introducer = ctx.programId === 'memberData' ? introducerSelect(choices, districts, controls, selection.member) : null;
  if (introducer) controls.member = introducer.member;
  const remembered = ctx.viewState?.bind('overview.filters', controls, { afterRestore(saved) {
    introducer?.refresh(saved.member || '');
    ages.ageFrom.disabled = ages.ageTo.disabled = ages.ageUnknown.checked;
    if (ages.ageUnknown.checked) ages.ageFrom.value = ages.ageTo.value = '';
  } });
  const results = h('div', { class: 'performance-results' });
  const status = h('p', { class: 'performance-status', role: 'status' });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const download = h('button', { type: 'button', class: 'btn', text: '엑셀 내보내기', disabled: true,
    onclick: async () => {
      try {
        await ctx.api.download(base + '/export/summary.xlsx?' + query, ctx.programId + '.xlsx');
      } catch (error) {
        ctx.toast(errorMessage(error), 'error');
      }
    },
  });
  let query = '';
  let pending = false;
  const period = reportPeriod(from, to, { weekStart: choices.weekStart, all: true });
  const form = h('form', { class: 'panel performance-filters performance-overview-filters', 'aria-label': '성과 분석 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); } },
    period, h('div', { class: 'performance-scope-filters' },
      field('구역', district), field('반', className), field('직업구분', employment), field('분류2', classification),
      introducer?.element), ages.element,
    h('div', { class: 'report-filter-actions' }, period.querySelector('.report-presets'), resetConditions(controls, introducer, load, dates),
      submit, reportExport(ctx, download, '데이터 엑셀')));
  for (const control of Object.values(controls)) control.addEventListener?.('change', () => {
    if (form.checkValidity()) void load();
  });
  (ctx.filterHost || ctx.container).append(form);
  ctx.container.append(status, results);
  await load();

  function load(...args) { return preserveScrollPosition(ctx.container, () => loadData(...args)); }
  async function loadData(publish = true) {
    if (!form.isConnected) return;
    let filters;
    try { filters = reportQuery(controls); }
    catch (error) { status.textContent = error.message; return; }
    remembered?.capture();
    if (publish) ctx.shareSelection(reportSelection(controls));
    if (submit.disabled) { pending = true; return; }
    const selectedLabels = [employment, introducer?.member].filter((control) => control?.value)
      .map((control) => control.selectedOptions[0].textContent);
    const districtName = [district.selectedOptions[0].textContent, ...selectedLabels].join(' · ');
    const kind = classification.value ? classification.selectedOptions[0].textContent : '';
    const classLabel = className.value ? className.selectedOptions[0].textContent : '';
    submit.disabled = true;
    download.disabled = true;
    status.textContent = '실적을 불러오는 중입니다.';
    results.setAttribute('aria-busy', 'true');
    try {
      const data = await ctx.api.get(base + '/data/summary?' + filters);
      if (!form.isConnected) return;
      const canReadMembers = ctx.programId === 'classData' && ctx.me?.permissions?.memberData?.read;
      const choose = introducer ? (value) => { introducer.refresh(value); void load(); } : canReadMembers ? (value) => {
        const routed = new URLSearchParams(filters);
        routed.set('className', value || '__unclassified__');
        routed.set('classification2', filters.get('classification') || 'all');
        routed.delete('classification');
        ctx.navigate('memberData', routed);
      } : null;
      function render() {
        renderOverview(results, data, group, districtName, kind, classLabel, choose, ctx.viewState);
        const scopeHeading = results.querySelector('.performance-result-scope');
        if (introducer && !filters.has('member')) scopeHeading.after(leaders(data, choose));
        if (group) {
          const detail = data.participation;
          if (group === '반') {
            scopeHeading.after(classParticipation(detail));
            results.querySelector(':scope > .report-block').after(classGoalTable(detail, choices, className.value, data.metrics));
          }
        }
      }
      render();
      query = filters.toString();
      download.disabled = false;
      status.textContent = data.rows.length ? `${reportNumber(data.rows.length)}개 항목을 조회했습니다.` : '조회에 해당하는 기록이 없습니다.';
    } catch (error) {
      status.textContent = '';
      clear(results).append(notice('error', errorMessage(error)));
    } finally {
      results.setAttribute('aria-busy', 'false');
      submit.disabled = false;
      if (pending) { pending = false; void load(false); }
    }
  }
}
