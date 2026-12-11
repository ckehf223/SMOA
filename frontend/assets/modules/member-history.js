import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { reportCards, reportExport, reportNumber, reportPeriod, reportTable } from './report-view.js';

import { ageFilters, currentWeek, dimensionSelects, introducerSelect, periodLabel, reportQuery, reportSelection, resetConditions } from './performance-filters.js';

const todayInKorea = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const dateRange = periodLabel;
const hourText = (hour) => hour == null ? '시간 미입력' : `${String(hour).padStart(2, '0')}시`;

function districtSelect(districts) {
  return select([['', '전체 구역'], ...districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name])], '');
}

function appendDistrict(params, input) {
  if (!input.value) return;
  const [region, district] = JSON.parse(input.value);
  params.set('regionCode', region);
  params.set('districtCode', district);
}

async function showResults(button, results, status, fetchData, render) {
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = '자료를 불러오는 중입니다.';
  results.setAttribute('aria-busy', 'true');
  try {
    status.textContent = await render(await fetchData());
  } catch (error) {
    status.textContent = errorMessage(error);
    results.querySelector(':scope > .notice.error')?.remove();
    results.prepend(notice('error', status.textContent));
  } finally {
    button.disabled = false;
    results.setAttribute('aria-busy', 'false');
  }
}

export async function mountFullTime(ctx, container) {
  const base = `/api/programs/${ctx.programId}`;
  const today = todayInKorea();
  const district = districtSelect(await ctx.api.get(base + '/options'));
  const anchor = h('input', { type: 'date', value: today, max: today, required: true });
  const search = h('input', { type: 'search', placeholder: '이름 검색', maxlength: 100 });
  const ages = ageFilters(ctx.performanceSelection);
  const remembered = ctx.viewState?.bind('full-time.filters', { anchor, district, search,
    ageFrom: ages.ageFrom, ageTo: ages.ageTo, ageUnknown: ages.ageUnknown }, { afterRestore() {
    ages.ageFrom.disabled = ages.ageTo.disabled = ages.ageUnknown.checked;
    if (ages.ageUnknown.checked) ages.ageFrom.value = ages.ageTo.value = '';
  } });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const status = h('p', { class: 'performance-status', role: 'status' });
  const results = h('div', { class: 'performance-results' });
  const download = h('button', { type: 'button', class: 'btn', text: '엑셀 내보내기', disabled: true });
  let loadedFilters = '';
  let loadedAnchor = today;
  const form = h('form', { class: 'panel performance-filters performance-history-filters', 'aria-label': '전일자 전도현황 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); } },
  h('div', { class: 'performance-scope-filters' }, field('기준일', anchor), field('구역', district), field('이름', search), ages.element),
  h('div', { class: 'report-filter-actions' }, h('button', { type: 'button', class: 'btn ghost', text: '조건 초기화', onclick: () => {
    anchor.value = todayInKorea();district.value = '';search.value = '';
    ages.ageUnknown.checked = false;for (const age of [ages.ageFrom, ages.ageTo]) { age.value = '';age.disabled = false;age.setCustomValidity(''); }
    remembered?.capture();void load();
  } }), submit, reportExport(ctx, download, '현황 엑셀')));
  download.addEventListener('click', async () => {
    try {
      await ctx.api.download(base + '/export/full-time.xlsx?' + loadedFilters, `SMOA-전일자-전도현황-${loadedAnchor}.xlsx`);
    } catch (error) { ctx.toast(errorMessage(error), 'error'); }
  });
  (ctx.filterHost || container).append(form);
  container.append(status, results);
  await load();

  async function load() {
    if (!form.checkValidity()) { form.reportValidity();return; }
    remembered?.capture();
    const filters = new URLSearchParams({ anchor: anchor.value });
    const ageQuery = reportQuery({ from: { value: '' }, to: { value: '' }, district: { value: '' }, ...ages });
    for (const key of ['ageFrom', 'ageTo', 'ageUnknown']) if (ageQuery.has(key)) filters.set(key, ageQuery.get(key));
    appendDistrict(filters, district);
    if (search.value.trim()) filters.set('search', search.value.trim());
    await showResults(submit, results, status, () => ctx.api.get(base + '/data/full-time?' + filters), (data) => {
      clear(results).append(fullTimeTable(data));
      anchor.value = data.anchor;
      anchor.max = data.asOf;
      loadedFilters = filters.toString();
      loadedAnchor = data.anchor;
      download.disabled = false;
      return `전일자 ${reportNumber(data.totals.members)}명의 실적입니다.`;
    });
  }
}

function fullTimeTable(data) {
  const { groups, totals, stages } = data;
  const previous = stages.flatMap((stage, i) => ['findings', 'findA'].includes(stage.key) ? [[stage.label, i]] : []);
  const numberCell = (value) => h('td', { class: 'report-number', text: reportNumber(value) });
  const columns = 3 + previous.length + stages.length * 2;
  const cells = (row) => [...previous.map(([, index]) => numberCell(row.previous[index])),
    ...stages.flatMap((_, index) => [numberCell(row.current[index]), numberCell(row.holdings[index])])];
  const table = h('table', { class: 'member-history-table' },
    h('thead', {}, h('tr', {}, ['구역', '이름', '반'].map((label) => h('th', { scope: 'col', rowspan: 2, text: label })),
      h('th', { scope: 'colgroup', colspan: previous.length, text: '7일 전 같은 요일' }),
      stages.map(({ label }) => h('th', { scope: 'colgroup', colspan: 2, text: label }))),
    h('tr', {}, previous.map(([label]) => h('th', { scope: 'col', text: label })),
      stages.flatMap(({ label }) => ['신규', '보유'].map((kind) => h('th', { scope: 'col', 'aria-label': `${label} ${kind}`, text: kind }))))),
    groups.length ? groups.map((group) => h('tbody', {},
      group.rows.map((row) => h('tr', {}, h('td', { text: group.label }), h('th', { scope: 'row', text: row.name }),
        h('td', { text: row.className || '—' }), cells(row))),
      h('tr', { class: 'member-history-subtotal' }, h('th', { scope: 'rowgroup', colspan: 3,
        text: `${group.label} 소계 · ${reportNumber(group.totals.members)}명` }), cells(group.totals))))
      : h('tbody', {}, h('tr', {}, h('td', { colspan: columns, text: '조회 조건에 맞는 전일자 구성원이 없습니다.' }))),
    groups.length ? h('tfoot', {}, h('tr', { class: 'member-history-subtotal' },
      h('th', { scope: 'row', colspan: 3, text: '조회 합계' }), cells(totals))) : null);
  return h('section', { class: 'panel member-history-panel', 'aria-label': '전일자 전도현황' },
    h('header', { class: 'performance-insight-head' }, h('div', {}, h('h2', { text: '전일자 전도현황' }),
      h('p', { text: `조회 ${dateRange(data.current)} · 비교 ${dateRange(data.previous)}` })),
    h('strong', { class: 'performance-legend', text: `${reportNumber(totals.members)}명` })),
    h('div', { class: 'table-scroll', tabindex: 0, role: 'region', 'aria-label': '전일자 구역별 실적표' }, table),
    h('p', { class: 'performance-help', text: '현재 활성 전일자 명부의 구역 기준입니다. 신규는 단계 최초 도달일, 보유는 기준일까지 확인되는 단계입니다.' }));
}

export async function mountFindingDetail(ctx, container) {
  const base = `/api/programs/${ctx.programId}`;
  const { districts, choices } = ctx.performanceOptions;
  const selection = { ...ctx.performanceSelection, ...ctx.viewState?.get('findings.filters', {}) };
  const period = currentWeek(choices.weekStart);
  const district = districtSelect(districts);
  district.value = selection.district || '';
  const from = h('input', { type: 'date', value: selection.from ?? period.from });
  const to = h('input', { type: 'date', value: selection.to ?? period.to });
  const ages = ageFilters(selection);
  const controls = { ...dimensionSelects(choices, selection), district, from, to,
    ageFrom: ages.ageFrom, ageTo: ages.ageTo, ageUnknown: ages.ageUnknown };
  const { classification, className, employment } = controls;
  const introducer = ctx.programId === 'memberData' ? introducerSelect(choices, districts, controls, selection.member) : null;
  if (introducer) controls.member = introducer.member;
  const remembered = ctx.viewState?.bind('findings.filters', controls, { afterRestore(saved) {
    introducer?.refresh(saved.member || '');
    ages.ageFrom.disabled = ages.ageTo.disabled = ages.ageUnknown.checked;
    if (ages.ageUnknown.checked) ages.ageFrom.value = ages.ageTo.value = '';
  } });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const status = h('p', { class: 'performance-status', role: 'status' });
  const results = h('div', { class: 'performance-results' });
  let lastQuery = null;
  let pending = false;
  const download = h('button', { type: 'button', class: 'btn', text: '엑셀 내보내기', disabled: true, onclick: async () => {
    try { await ctx.api.download(base + '/export/finding-detail.xlsx?' + lastQuery, 'SMOA-찾기상세.xlsx'); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  } });
  const dates = reportPeriod(from, to, { weekStart: choices.weekStart, all: true });
  const form = h('form', { class: 'panel performance-filters performance-overview-filters finding-detail-filters', 'aria-label': '찾기 상세 조회 조건',
    onsubmit: (event) => { event.preventDefault(); void load(); } },
  dates, h('div', { class: 'finding-detail-lookup' }, submit), h('div', { class: 'performance-scope-filters' },
    field('구역', district), field('반', className), field('직업구분', employment), field('분류2', classification),
    introducer?.element), ages.element,
  h('div', { class: 'report-filter-actions' }, dates.querySelector('.report-presets'),
    resetConditions(controls, introducer, load, period), reportExport(ctx, download, '찾기 상세 엑셀')));
  for (const control of Object.values(controls)) control.addEventListener?.('change', () => {
    if (form.checkValidity()) void load();
  });
  (ctx.filterHost || container).append(form);
  container.append(status, results);
  await load();

  async function load(publish = true) {
    if (!form.isConnected) return;
    let filters;
    try { filters = reportQuery(controls); }
    catch (error) { status.textContent = error.message; return; }
    remembered?.capture();
    if (publish) ctx.shareSelection(reportSelection(controls));
    if (submit.disabled) { pending = true; return; }
    if (filters.has('member')) { filters.set('group', filters.get('member')); filters.delete('member'); }
    download.disabled = true;
    await showResults(submit, results, status, () => ctx.api.get(base + '/data/finding-detail?' + filters), (data) => {
      if (!form.isConnected) return '';
      lastQuery = filters.toString();
      download.disabled = false;
      clear(results).append(findingBreakdown(data), breakdownCharts(data));
      return `찾기 ${reportNumber(data.findings)}건을 조회했습니다.`;
    });
    if (pending) { pending = false; void load(false); }
  }
}

function findingScoreTable(data) {
  const block = reportTable('장소·시간대·요일별 창출 점수', [
      { key: 'place', label: '찾은 장소' }, { label: '시간대', render: row => hourText(row.hour) },
      { key: 'weekday', label: '요일' }, { key: 'findings', label: '찾B' }, { key: 'findA', label: '찾A' },
      { key: 'habB', label: '합B' }, { label: '점수', render: row => reportNumber(row.score) + '점' },
    ], data.scores || [], '조회 조건에 해당하는 찾기 기록이 없습니다.',
    '기간 동안 찾은 대상자의 첫 찾기 장소·시간대·요일에 찾B 1점, 조회 종료일까지 도달한 찾A 2점과 합B 3점을 더합니다.');
  block.classList.add('member-finding-score');
  const title = block.querySelector(':scope > h3');
  const description = block.querySelector(':scope > p');
  block.prepend(h('header', { class: 'member-finding-score-header', 'data-table-controls-host': '' },
    h('div', { class: 'member-finding-score-heading' }, title, description)));
  return block;
}

function findingBreakdown(data) {
  return h('div', {}, h('div', { class: 'performance-result-scope' }, h('strong', { text: dateRange(data.period) })),
    reportCards([['찾기 합계', `${reportNumber(data.findings)}건`], ['장소 미입력', `${reportNumber(data.missingPlaces)}건`],
      ['시간 미입력', `${reportNumber(data.missingTimes)}건`]], '찾기 입력 현황'),
    findingScoreTable(data),
    h('section', { class: 'panel member-history-panel', 'aria-label': '요일별 찾기' },
      h('header', { class: 'performance-insight-head' }, h('div', {}, h('h2', { text: '요일별 찾기' }),
        h('p', { text: '요일을 펼치면 장소별 1시간 단위 기록을 볼 수 있습니다.' }))),
      data.weekdays.map((day) => h('details', { class: 'member-history-weekday' },
        h('summary', {}, h('strong', { text: day.label }), h('span', { class: 'muted',
          text: day.places.length ? day.places.map((place) => `${place.label} ${reportNumber(place.findings)}건`).join(' · ') : '—' }),
        h('strong', { text: `${reportNumber(day.findings)}건` })),
        day.places.length ? reportTable(`${day.label} 장소·시간대`, [
          { key: 'place', label: '찾기 장소' }, { key: 'time', label: '시간대' },
          { label: '찾기 건수', render: (row) => reportNumber(row.findings) },
        ], day.places.flatMap((place) => place.hours.map(({ hour, findings }) =>
          ({ place: place.label, time: hourText(hour), findings }))))
          : h('p', { class: 'muted', text: '이 요일의 찾기 기록이 없습니다.' })))));
}

function breakdownCharts(data) {
  const bars = (title, rows) => {
    const max = Math.max(1, ...rows.map((row) => row.findings));
    return h('section', { class: 'panel performance-insight' },
      h('h3', { text: title }), rows.length ? h('ul', { class: 'performance-bars' }, rows.map(({ label, findings }) =>
        h('li', {}, h('span', { text: label }), h('progress', { class: 'performance-bar-track', value: findings, max, 'aria-hidden': 'true' }),
        h('strong', { class: 'performance-bar-value', text: reportNumber(findings) + '건' })))) : notice('info', '찾기 기록이 없습니다.'));
  };
  const grid = h('div', { class: 'performance-breakdown-grid' },
    bars('장소별 찾기', data.places), bars('전체 시간대별 찾기', data.hours.map((row) => ({ ...row, label: hourText(row.hour) }))),
    bars('대상자 나이별 찾기', data.ages),
    h('section', { class: 'panel performance-insight member-history-place-panel' }, h('h3', { text: '장소별 찾기 시간대' }),
      data.places.length ? h('div', { class: 'member-history-places' }, data.places.map((row) => h('details', { class: 'member-history-place' },
        h('summary', {}, h('strong', { text: row.label }), h('span', { text: reportNumber(row.findings) + '건' })),
        h('dl', {}, row.hours.map((item) => h('div', {}, h('dt', { text: hourText(item.hour) }),
          h('dd', { text: reportNumber(item.findings) + '건' })))))))
        : h('p', { class: 'muted', text: '조회된 장소가 없습니다.' })));
  if (!data.classTrends.length) return grid;
  const counts = data.classTrends.map((row) => {
    const top = Math.max(0, ...row.hours.map((h) => h.findings));
    const timed = row.hours.reduce((sum, h) => sum + h.findings, 0);
    return { label: row.label, peak: row.hours.filter((hour) => hour.findings === top).map((hour) => hourText(hour.hour)).join(' · ') || '—',
      value: top ? reportNumber(top) + '건' : '—', share: timed ? (top * 100 / timed).toFixed(1) + '%' : '—' };
  });
  return h('div', {}, grid, reportTable('반별 찾기 집중 시간대', [
    { key: 'label', label: '반' }, { key: 'peak', label: '최다 시간대' }, { key: 'value', label: '시간대당 찾기' },
    { key: 'share', label: '시각 입력 건수 중 비중' },
  ], counts), h('section', { class: 'panel performance-insight' }, h('h3', { text: '반별 일자별 찾기' }),
    data.classTrends.map((r) => h('details', { class: 'member-history-weekday' }, h('summary', {},
      h('strong', { text: r.label }), h('span', { text: reportNumber(r.dates.reduce((sum, row) => sum + row.findings, 0)) + '건' })),
      bars(r.label + ' 일자별 실적', r.dates)))));
}
