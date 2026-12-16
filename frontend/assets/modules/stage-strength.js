import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { readTablePageSize, tablePageSizeSelect, tablePagination } from '../js/table-viewport.js';
import { calendarPeriod, reportCards, reportNumber, reportPeriod, reportTable, useReportLayout } from './report-view.js';

const decimal = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const count = (value) => Number.isFinite(value) ? `${reportNumber(value)}건` : '—';
const decimalCount = (value) => Number.isFinite(value) ? `${decimal.format(value)}건` : '—';
const percentage = (value) => Number.isFinite(value) ? `${decimal.format(value)}%` : '—';
const deviation = (value) => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${percentage(value)}` : '—';
const workers = (value) => `${reportNumber(value)}명`;
const direction = (value) => value > 0 ? 'above' : value < 0 ? 'below' : null;
const defaultDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const groupKey = (row, grouping) => grouping === 'class' ? 'class:' + (row.className || '')
  : 'district:' + (row.regionCode || '') + '|' + (row.districtCode || '');

function tierList(groups) {
  if (!groups.length) return h('p', { class: 'muted', text: '해당 없음' });
  return h('ul', { class: 'stage-strength-tier' }, groups.map(({ row, stage }) =>
    h('li', {}, h('strong', { text: row.label }), h('span', { text: `${count(stage.count)} · ${deviation(stage.deviation)}` }))));
}

function benchmarkPanel(rows, data, stageIndex, rankCount) {
  const benchmark = data.benchmarks[stageIndex];
  const ranked = rows.filter((row) => row.benchmarkEligible)
    .map((row) => ({ row, stage: row.stages[stageIndex] }))
    .sort((first, second) => second.stage.count - first.stage.count);
  const label = data.grouping === 'class' ? '반' : '구역';
  const leaders = ranked.filter(({ stage }) => stage.deviation > 0).slice(0, rankCount);
  const followers = ranked.filter(({ stage }) => stage.deviation < 0).reverse().slice(0, rankCount);
  return h('section', { class: 'panel stage-strength-panel' },
    h('h2', { text: `${benchmark.label} 강약 비교` }),
    h('p', { class: 'muted', text: `${reportNumber(benchmark.groups)}개 ${label}의 신규 건수를 기준으로 비교합니다.` }),
    h('div', { class: 'stage-strength-benchmarks' },
      h('article', {}, h('h3', { text: `${label} 평균` }), h('strong', { text: decimalCount(benchmark.average) }),
        h('p', { class: 'muted', text: `활동자 100명당 ${decimalCount(benchmark.per100)}` })),
      h('article', { 'data-strength': 'above' }, h('h3', { text: `평균보다 높은 ${label}` }), tierList(leaders)),
      h('article', { 'data-strength': 'below' }, h('h3', { text: `평균보다 낮은 ${label}` }), tierList(followers))));
}

function extrema(row) {
  const compared = row.stages.filter((stage) => Number.isFinite(stage.deviation))
    .sort((first, second) => second.deviation - first.deviation);
  return { label: row.label, strong: compared[0], weak: compared.length > 1 ? compared.at(-1) : null };
}

function strengthLabel(stage) {
  return stage ? `${stage.label} · ${count(stage.count)} · ${deviation(stage.deviation)}` : '—';
}

function renderResults(host, data, stageIndex, visibleKey, rankCount, openBasis, rankingControls) {
  const shown = visibleKey === '' ? data.rows : data.rows.filter((row) => groupKey(row, data.grouping) === visibleKey);
  const stage = data.total.stages[stageIndex];
  const groups = [...shown, data.total];
  const groupLabel = data.grouping === 'class' ? '반' : '구역';
  const columns = [{ key: 'label', label: groupLabel }, { label: '고유 활동자', render: (row) => workers(row.workers) },
    ...data.total.stages.map((metric, index) => ({ label: metric.label, render: (row) => {
      const cell = row.stages[index];
      const button = cell.count ? h('button', { class: 'stage-strength-count', type: 'button', text: count(cell.count),
        'aria-label': `${row.label} ${cell.label} ${count(cell.count)} 산정 내역`,
        onclick: (event) => openBasis(data, row, cell, event.currentTarget) }) : h('strong', { text: count(cell.count) });
      return h('span', { class: 'stage-strength-cell', 'data-strength': direction(cell.deviation) },
        button, h('small', { text: percentage(cell.rate), title: '직전 단계 대비 기간 실적 비율' }),
        row === data.total ? null : h('small', { class: 'stage-strength-deviation', text: deviation(cell.deviation), title: '조직 평균 건수 대비 차이' }));
    } }))];
  clear(host).append(
    reportTable('기간별 단계향상률 취합', columns, groups, '조회 조건에 해당하는 자료가 없습니다.',
      '구역별·반별 신규 건수와 직전 단계 대비 비율을 비교합니다. 건수를 선택하면 산정 내역이 열립니다.'),
    h('p', { class: 'muted stage-strength-basis-note', text: '같은 기간의 단계 실적 비율은 100%를 넘을 수 있습니다. 분모가 0건인 항목은 —로 표시합니다.' }),
    rankingControls,
    reportCards([[stage.label + ' 신규 실적', count(stage.count), null, 'flow'], ['권한 범위 고유 활동자', workers(data.total.workers), null, 'people'],
      ['활동자 100명당', decimalCount(stage.per100), null, 'activity']], '단계별 조회 요약'),
    benchmarkPanel(data.rows, data, stageIndex, rankCount),
    reportTable(`${groupLabel}별 강점과 보완 단계`, [
      { key: 'label', label: groupLabel },
      { label: '평균 대비 가장 높은 단계', render: ({ strong }) => strengthLabel(strong) },
      { label: '평균 대비 가장 낮은 단계', render: ({ weak }) => strengthLabel(weak) },
    ], shown.map(extrema), '비교할 조직 자료가 없습니다.'),
    reportTable(`${stage.label} 활동자 100명당 실적`, [
      { key: 'label', label: groupLabel },
      { label: '신규 건수', render: (row) => count(row.stages[stageIndex].count) },
      { label: '고유 활동자', render: (row) => workers(row.workers) },
      { label: '활동자 100명당 건수', render: (row) => decimalCount(row.stages[stageIndex].per100) },
    ], shown, '비교할 조직 자료가 없습니다.', '같은 사람의 활동시간 기록이 여러 건이어도 한 명으로 집계합니다.'));
}

function showBasis(ctx, host, base, data, row, cell, trigger) {
  const query = new URLSearchParams({ from: data.period.from, to: data.period.to, stage: cell.key });
  if (row.regionCode || data.period.regionCode) {
    query.set('regionCode', row.regionCode || data.period.regionCode);
    query.set('districtCode', row.districtCode || data.period.districtCode);
  }
  if (row !== data.total && data.grouping === 'district' && !row.districtCode) query.set('withoutDistrict', 'true');
  if (typeof row.className === 'string') query.set('className', row.className);
  const pageSizeKey = 'stagePerformance.strengthBasis';
  let pageSize = readTablePageSize(pageSizeKey, 50);

  const heading = h('h2', { id: 'stage-strength-basis-title', tabindex: '-1', text: `${row.label} · ${cell.label} 산정 내역` });
  const content = h('div', { class: 'stage-strength-basis-content', 'aria-live': 'polite' });
  const sizeControl = tablePageSizeSelect(pageSizeKey, pageSize, (size) => {
    pageSize = size;
    void load(1);
  });
  const close = h('button', { type: 'button', class: 'btn', text: '닫기', onclick: () => dialog.close() });
  const dialog = h('dialog', { class: 'panel stage-strength-dialog', 'aria-labelledby': heading.id,
    onclose: () => { dialog.remove(); if (trigger.isConnected) trigger.focus(); } },
    h('header', {}, heading, h('div', { class: 'actions' }, sizeControl, close)), content);
  let request = 0;
  host.append(dialog);
  dialog.showModal();
  heading.focus();
  void load(1);

  function load(...args) { return preserveScrollPosition(dialog, () => loadData(...args)); }
  async function loadData(page, refocus = content.querySelector('nav')?.contains(document.activeElement)) {
    const id = ++request;
    query.set('page', page);
    query.set('size', pageSize);
    clear(content).append(notice('info', '산정 내역을 불러오는 중입니다.'));
    try {
      const basis = await ctx.api.get(`${base}/data/strength-basis?${query}`);
      if (id !== request || !dialog.isConnected) return;
      const pages = Math.max(1, Math.ceil(basis.total / basis.size));
      if (page > pages) return load(pages, refocus);
      const grid = reportTable('단계에 포함된 대상자', [{ key: 'date', label: '단계 날짜' }, { key: 'name', label: '대상자' },
        { key: 'district', label: '구역' }, { key: 'className', label: '반' }], basis.rows, '산정 내역이 없습니다.');
      const viewport = grid.querySelector('.table-wrap');
      viewport.dataset.tablePaging = 'external';
      viewport.id = 'stage-strength-basis-results';
      const pager = tablePagination({ page, pages, label: '산정 내역 페이지', controls: viewport.id, onPage: load });
      clear(content).append(
        h('p', { class: 'muted', text: `${data.period.from} ~ ${data.period.to} · ${count(basis.total)} · 대상자 단계 날짜` }),
        grid, pager);
      if (refocus && (document.activeElement === document.body || document.activeElement === dialog)) {
        (pager.querySelector('[aria-current="page"]') || heading).focus({ preventScroll: true });
      }
    } catch (error) {
      if (id === request && dialog.isConnected) {
        const retry = h('button', { type: 'button', class: 'btn small', text: '다시 조회', onclick: () => load(page, true) });
        clear(content).append(notice('error', errorMessage(error)), retry);
        if (refocus && (document.activeElement === document.body || document.activeElement === dialog)) retry.focus({ preventScroll: true });
      }
    }
  }
}

function previousMonths(today, count) {
  const date = new Date(today + 'T00:00:00Z');
  date.setUTCDate(0);
  const to = date.toISOString().slice(0, 10);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - (count - 1));
  return [date.toISOString().slice(0, 10), to];
}

export async function mountStageStrength(ctx, container) {
  const root = h('div', { class: 'stage-strength' });
  useReportLayout(root);
  if (!document.querySelector('link[href="/assets/css/stage-strength.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/stage-strength.css' }));
  }
  const base = '/api/programs/stagePerformance';
  const calendar = await ctx.api.get('/api/auth/calendar');
  const [start, end] = calendarPeriod('month', calendar.weekStart, defaultDate());
  const from = h('input', { type: 'date', value: start, required: true });
  const to = h('input', { type: 'date', value: end, required: true });
  const grouping = select([['district', '구역별'], ['class', '반별']], 'district', { 'aria-label': '비교 단위' });
  const remembered = ctx.viewState?.bind('strength.filters', { from, to, grouping });
  const display = ctx.viewState?.get('strength.display', {}) || {};
  const queryPanel = h('div', { class: 'stage-strength-result' });
  const status = h('p', { class: 'muted', role: 'status' });
  const search = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const download = h('button', { type: 'button', class: 'btn', disabled: true, onclick: async () => {
    const query = new URLSearchParams(applied);
    if (selectedGroup) query.set('displayGroup', selectedGroup);
    try { await ctx.api.download(`${base}/export/strength.xlsx?${query}`, 'stage-strength.xlsx'); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  } }, icon('download'), '조회 엑셀');
  const range = reportPeriod(from, to, calendar);
  const displayGroup = h('div', { class: 'stage-strength-scope' });
  const shortcuts = h('div', { class: 'stage-strength-quick-periods', role: 'group', 'aria-label': '완료된 월로 조회' },
    h('span', { text: '완료된 월' }), [1, 3, 6].map((months) => h('button', {
      type: 'button', class: 'btn small', text: `${months}개월`, 'aria-pressed': 'false',
      onclick: () => {
        [from.value, to.value] = previousMonths(defaultDate(), months);
        from.dispatchEvent(new Event('input', { bubbles: true }));
        to.dispatchEvent(new Event('input', { bubbles: true }));
        filters.requestSubmit();
      }
    })));
  range.append(shortcuts);
  const filters = h('form', { class: 'panel stage-strength-controls', 'aria-label': '단계 강약 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); } }, range, field('비교 단위', grouping), displayGroup,
    h('div', { class: 'report-filter-actions' }, h('button', { type: 'button', class: 'btn ghost', text: '조건 초기화', onclick: () => {
      if (search.disabled) return;
      [from.value, to.value] = calendarPeriod('month', calendar.weekStart, defaultDate());grouping.value = 'district';
      selectedStage = 'findings';selectedGroup = '';ranks = '2';
      if (displayControls) { displayControls.stage.value = selectedStage;displayControls.group.value = selectedGroup;displayControls.rank.value = ranks; }
      displayBinding?.capture();ctx.viewState?.set('strength.display', { stage: selectedStage, group: selectedGroup, rank: ranks });
      remembered?.capture();void load();
    } }), search, ctx.permissions.export ? download : null));
  let applied = '';
  let selectedStage = display.stage || 'findings';
  let selectedGroup = display.group || '';
  let ranks = ['2', '3', '5'].includes(display.rank) ? display.rank : '2';
  let displayBinding, displayControls;
  grouping.addEventListener('change', () => { selectedGroup = ''; filters.requestSubmit(); });
  if (ctx.filterHost) ctx.filterHost.append(h('div', { class: 'stage-strength report-view' }, filters));
  else root.append(filters);
  root.append(status, queryPanel);
  container.append(root);
  await load();

  function load(...args) { return preserveScrollPosition(root, () => loadData(...args)); }
  async function loadData() {
    if (search.disabled) return;
    if (!filters.checkValidity()) { filters.reportValidity();return; }
    remembered?.capture();
    const query = new URLSearchParams({ from: from.value, to: to.value, grouping: grouping.value });
    search.disabled = true;
    grouping.disabled = true;
    download.disabled = true;
    status.textContent = '단계 강약을 불러오는 중입니다.';
    queryPanel.setAttribute('aria-busy', 'true');
    try {
      const data = await ctx.api.get(`${base}/data/strength?${query}`);
      if (!root.isConnected) return;
      const compare = select(data.total.stages.map((item) => [item.key, item.label]), selectedStage, { 'aria-label': '비교할 단계' });
      const label = data.grouping === 'class' ? '반' : '구역';
      if (!data.rows.some((row) => groupKey(row, data.grouping) === selectedGroup)) selectedGroup = '';
      const visible = select([['', `전체 ${label}`], ...data.rows.map((item) => [groupKey(item, data.grouping), item.label])], selectedGroup, { 'aria-label': `표시 ${label}` });
      displayGroup.replaceChildren(field(`표시 ${label}`, visible));
      const rank = select(['2', '3', '5'].map((value) => [value, `상위·하위 각 ${value}개`]), ranks);
      displayControls = { stage: compare, group: visible, rank };
      displayBinding = ctx.viewState?.bind('strength.display', displayControls);
      const rankingControls = h('div', { class: 'stage-strength-display-controls' },
        field('비교할 단계', compare), field('강점·보완 표시 수', rank));
      const results = h('div', { class: 'stage-strength-result' });
      const render = () => {
        selectedStage = compare.value;
        selectedGroup = visible.value;
        ranks = rank.value;
        const stageIndex = Math.max(0, data.total.stages.findIndex((item) => item.key === selectedStage));
        const focus = rankingControls.contains(document.activeElement) ? document.activeElement : null;
        renderResults(results, data, stageIndex, visible.value, Number(rank.value),
          (summary, row, cell, trigger) => showBasis(ctx, root, base, summary, row, cell, trigger), rankingControls);
        focus?.focus({ preventScroll: true });
      };
      for (const control of [compare, visible, rank]) control.addEventListener('change', render);
      clear(queryPanel).append(results);
      render();
      applied = query.toString();
      [...shortcuts.querySelectorAll('button')].forEach((button, index) => {
        const [first, last] = previousMonths(defaultDate(), [1, 3, 6][index]);
        button.setAttribute('aria-pressed', String(data.period.from === first && data.period.to === last));
      });
      download.disabled = false;
      status.textContent = `${data.period.from} ~ ${data.period.to} · ${reportNumber(data.rows.length)}개 ${label}`;
    } catch (error) {
      if (root.isConnected) status.textContent = errorMessage(error);
    } finally {
      search.disabled = false;
      grouping.disabled = false;
      queryPanel.removeAttribute('aria-busy');
    }
  }
}
