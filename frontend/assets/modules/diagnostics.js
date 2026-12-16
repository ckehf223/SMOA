import { preserveScrollPosition } from '../js/scroll-position.js';
import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { styleStatusTabs } from './status-tabs.js';
import { icon } from '../js/icons.js';
import { reportCards, reportGrid, reportNumber, useReportLayout } from './report-view.js';
import { diagnosticActivity } from './diagnostic-activity.js';
import { demographicsView, periodReview, staffingView } from './diagnostic-groups.js';

const BASE = '/api/programs/diagnostics';
const col = (key, label) => ({ key, label });
const button = (text, onclick) => h('button', { class: 'btn', type: 'button', text, onclick });
const periodNames = ['선택 기간', '직전 기간', '두 기간 전'];
const percent = (rate) => Number.isFinite(rate) ? `${(100 * rate).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%` : '—';
const count = (value) => Number.isFinite(value) ? `${reportNumber(value)}건` : '—';
const share = (part, whole) => Number.isFinite(part) && whole > 0 ? part / whole : null;
const dateRange = (period) => `${period.from} ~ ${period.to}`;

function section(title, ...content) {
  return h('section', { class: 'panel' }, h('h3', { text: title }), content);
}

export async function mount(ctx) {
  useReportLayout(ctx.container);
  if (!document.querySelector('link[href="/assets/css/analysis-detail.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/analysis-detail.css' }));
  }
  ctx.container.classList.add('detail-analysis', 'diagnostics-analysis');
  const districts = await ctx.api.get(`${BASE}/options`);
  if (!ctx.container.isConnected) return;
  const now = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date());
  const saved = ctx.viewState?.get('diagnostics.filters', {}) || {};
  const kind = select([['week', '주별'], ['month', '월별']], saved.kind === 'month' ? 'month' : 'week', { 'aria-label': '기간 단위' });
  const initialMonth = kind.value === 'month';
  const anchor = h('input', { type: initialMonth ? 'month' : 'date', max: now.slice(0, initialMonth ? 7 : 10), value: now.slice(0, initialMonth ? 7 : 10), required: true });
  const anchorField = field(initialMonth ? '조회월' : '주 기준일', anchor);
  const district = select([['', '전체 구역'], ...districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name])], '',
    { 'aria-label': '구역' });
  const remembered = ctx.viewState?.bind('diagnostics.filters', { anchor, kind, district });
  const status = h('div');
  const content = h('div', { class: 'detail-results' });
  const submit = h('button', { class: 'btn primary', type: 'submit', text: '조회' });
  let lastQuery = null;
  let latest = 0;
  const selectedTab = ctx.viewState?.get('diagnostics.tab', 0);
  let active = Number.isInteger(selectedTab) && selectedTab >= 0 && selectedTab < 5 ? selectedTab : 0;
  let queryPending = false;
  let venuePending = false;
  const locationFilters = { place: '', hour: '', weekday: '', district: '', ...ctx.viewState?.get('diagnostics.location', {}) };
  let locationControls, rememberedLocation;
  function venueQuery(params, weekday, localDistrict, exporting = false) {
    const filters = new URLSearchParams(params);
    if (weekday) filters.set('weekday', weekday);
    if (localDistrict && !filters.has('regionCode')) {
      const [region, district] = JSON.parse(localDistrict);
      filters.set(exporting ? 'venueRegionCode' : 'regionCode', region);
      filters.set(exporting ? 'venueDistrictCode' : 'districtCode', district);
    }
    return filters;
  }
  const download = ctx.permissions?.export ? button('진단 엑셀', async () => {
    const filters = active === 1 ? venueQuery(lastQuery, locationFilters.weekday, locationFilters.district, true) : new URLSearchParams(lastQuery);
    if (active === 1) {
      if (locationFilters.place) filters.set('place', JSON.parse(locationFilters.place));
      if (locationFilters.hour) filters.set('hour', locationFilters.hour);
    }
    try { await ctx.api.download(`${BASE}/export/summary.xlsx?${filters}`, '통계 진단.xlsx'); }
    catch (error) { ctx.toast(errorMessage(error), 'error'); }
  }) : null;

  function updateDownload() {
    if (download) download.disabled = !lastQuery || queryPending || (active === 1 && venuePending);
  }

  function load(...args) { return preserveScrollPosition(ctx.container, () => loadData(...args)); }
  async function loadData() {
    remembered?.capture();
    const selectedDay = kind.value === 'month' ? anchor.value + '-01' : anchor.value;
    if (!anchor.value || !anchor.validity.valid) return;
    const token = ++latest;
    const params = new URLSearchParams({ anchor: selectedDay, kind: kind.value });
    if (district.value) {
      const [region, code] = JSON.parse(district.value);
      params.set('regionCode', region);
      params.set('districtCode', code);
    }
    submit.disabled = true;
    queryPending = true;
    updateDownload();
    content.setAttribute('aria-busy', 'true');
    clear(status).append(notice('info', '기간별 통계와 기록 누락을 조회하는 중입니다.'));
    try {
      const result = await ctx.api.get(`${BASE}/data/summary?${params}`);
      if (token !== latest || !ctx.container.isConnected) return;
      render(result, params);
      nextPeriod.disabled = result.periods[0].period.to >= now;
      lastQuery = params;
      clear(status);
    } catch (error) {
      if (token === latest) clear(status).append(notice('error', errorMessage(error)),
        ...(lastQuery ? [h('p', { class: 'muted', text: '아래에는 이전 조회 결과가 표시됩니다.' })] : []));
    } finally {
      if (token === latest) {
        submit.disabled = false;
        content.removeAttribute('aria-busy');
        queryPending = false;
        updateDownload();
      }
    }
  }

  function render(data, params) {
    const tabList = h('div', { role: 'group', 'aria-label': '통계 진단 보기' });
    const tabBody = h('div');
    const views = [['기간 비교', () => comparisons(data)], ['장소·시간대', () => diagnosticActivity(data.activity,
      locationFilters, async (weekday, localDistrict) => {
        const filters = venueQuery(params, weekday, localDistrict);
        return ctx.api.get(`${BASE}/data/venue?${filters}`);
      }, params.has('regionCode') ? [] : districts, (pending) => {
        venuePending = pending;
        updateDownload();
      }, ctx.viewState, (controls, binding) => { locationControls = controls;rememberedLocation = binding; })],
      ['단계 관찰', () => cohorts(data)], ['반별 인력', () => staffingView(data.staffing)],
      ['대상자 구성', () => demographicsView(data.demographics)]];
    const tabs = views.map(([label], index) => button(label, () => show(index)));
    function show(index) {
      active = index;
      ctx.viewState?.set('diagnostics.tab', active);
      venuePending = false;
      tabs.forEach((tab, i) => {
        tab.setAttribute('aria-pressed', String(index === i));
      });
      clear(tabBody).append(views[index][1]());
      updateDownload();
    }
    tabList.append(...tabs);
    styleStatusTabs(tabList);
    const selected = districts.find((row) => row.regionCode === params.get('regionCode') && row.districtCode === params.get('districtCode'));
    const [current, prior] = data.periods;
    clear(content).append(tabList, h('div', { class: 'detail-scope diagnostic-period-caption' }, h('strong', { text: current ? dateRange(current.period) : '선택 기간' }),
      h('span', { text: `${selected?.name || '전체 구역'} · ${params.get('kind') === 'month' ? '월별' : '주별'}` })),
    tabBody, ...(current ? [summaryCards(current, prior)] : []));
    show(active);
  }

  function shift(direction) {
    const month = kind.value === 'month';
    const date = new Date((anchor.value ? month ? anchor.value + '-01' : anchor.value : now) + 'T00:00:00Z');
    if (direction === 0) date.setTime(Date.parse(now + 'T00:00:00Z'));
    else if (month) date.setUTCMonth(date.getUTCMonth() + direction);
    else date.setUTCDate(date.getUTCDate() + direction * 7);
    const day = date.toISOString().slice(0, 10);
    anchor.value = (day > now ? now : day).slice(0, month ? 7 : 10);
    void load();
  }
  const currentPeriod = button(initialMonth ? '이번 달' : '이번 주', () => shift(0));
  const shiftButton = (glyph, name, direction) => h('button', {
    class: 'btn diagnostic-shift', type: 'button', 'aria-label': name, onclick: () => shift(direction),
  }, icon(glyph));
  const nextPeriod = shiftButton('chevron', '다음 기간', 1);
  const unitButtons = Array.from(kind.options, option => button(option.text, () => {
    if (kind.value === option.value) return;
    kind.value = option.value;
    kind.dispatchEvent(new Event('change'));
  }));
  const displayUnit = () => unitButtons.forEach((item, i) => item.setAttribute('aria-pressed', String(i === kind.selectedIndex)));
  displayUnit();
  let lastDay = kind.value === 'week' ? anchor.value : now;
  kind.addEventListener('change', () => {
    const value = anchor.value || now;
    const month = kind.value === 'month';
    if (month) lastDay = value;
    anchor.type = month ? 'month' : 'date';
    anchor.max = now.slice(0, month ? 7 : 10);
    anchor.value = month ? value.slice(0, 7) : lastDay.startsWith(value) ? lastDay : value.slice(0, 7) + '-01';
    anchorField.querySelector('.field-label').textContent = month ? '조회월' : '주 기준일';
    currentPeriod.textContent = month ? '이번 달' : '이번 주';
    displayUnit();
    void load();
  });
  for (const control of [anchor, district]) control.addEventListener('change', () => void load());
  ctx.container.append(h('form', { class: 'panel detail-filters diagnostics-filters', 'aria-label': '통계 진단 조회 조건', onsubmit: (event) => {
    event.preventDefault(); void load();
  } }, h('div', { class: 'diagnostic-period-group' },
    h('div', { class: 'diagnostic-period-unit', role: 'group', 'aria-label': '기간 단위' }, unitButtons),
    h('div', { class: 'diagnostic-anchor-row' }, shiftButton('back', '이전 기간', -1), anchorField, nextPeriod, currentPeriod)),
    h('div', { class: 'diagnostic-period-scope' }, field('구역', district), h('div', { class: 'detail-actions' },
      button('조건 초기화', () => {
        kind.value = 'week';district.value = '';lastDay = now;anchor.type = 'date';anchor.max = now;anchor.value = now;
        anchorField.querySelector('.field-label').textContent = '주 기준일';currentPeriod.textContent = '이번 주';displayUnit();
        Object.assign(locationFilters, { place: '', hour: '', weekday: '', district: '' });
        if (locationControls) for (const control of Object.values(locationControls)) control.value = '';
        rememberedLocation?.capture();ctx.viewState?.set('diagnostics.location', { place: '', hour: '', weekday: '', district: '' });
        remembered?.capture();void load();
      }), submit, download))), status, content);
  await load();
}

function summaryCards(current, prior) {
  const q = current.quality;
  const difference = (key) => Number.isFinite(current[key]) && Number.isFinite(prior?.[key])
    ? current[key] - prior[key] : null;
  const delta = (key) => {
    const value = difference(key);
    return value == null ? null : `직전 기간 대비 ${value > 0 ? '+' : ''}${count(value)}`;
  };
  return reportCards([
    ['노방 찾기', count(current.roadFindings), delta('roadFindings')],
    ['노방 활동', count(current.roadActivities), delta('roadActivities')],
    ['찾기 시각 누락', count(q?.findingsWithoutTime), `노방 찾기 대비 ${percent(share(q?.findingsWithoutTime, current.roadFindings))}`],
    ['활동 시각 누락', count(q?.activitiesWithoutTime), `노방 활동 대비 ${percent(share(q?.activitiesWithoutTime, current.roadActivities))}`],
  ], '선택 기간 통계 진단 요약');
}

function comparisons(data) {
  const rows = data.periods.map((row, index) => ({ ...row, label: periodNames[index], range: dateRange(row.period), ...row.quality }));
  return h('div', { class: 'detail-view-stack' }, periodReview(data.periods), section('기간 비교', h('p', { class: 'muted', text: '한 기록이 여러 항목에서 누락으로 집계될 수 있습니다.' }),
    reportGrid('기간 비교', [col('label', '구분'), col('range', '조회 기간'), col('roadFindings', '노방 찾기'), col('roadActivities', '노방 활동'),
    col('findingsWithoutTime', '찾기 시각 누락'), col('findingsWithoutPlace', '찾기 장소 누락'), col('activitiesWithoutTime', '활동 시각 누락'),
    col('activitiesWithoutPlace', '활동 장소 누락'), col('activitiesWithoutWorker', '활동자 누락')], rows)));
}

function cohorts(data) {
  const rows = data.periods.flatMap((row, index) => row.cohorts.map((value) => ({ ...value, period: periodNames[index] })));
  return section('단계 관찰', h('p', { class: 'muted', text: `관찰 기준일 ${data.asOf}. 도달 비율은 기준 일수 내 도달 ÷ 관찰 완료입니다. 관찰 완료가 0이면 —로 표시합니다.` }),
    reportGrid('단계 관찰', [col('period', '기간'), col('label', '단계'), col('days', '기준 일수'), col('started', '전체'),
      col('completed', '관찰 완료'), col('observing', '관찰 중'), col('reached', '기간 내 도달'),
      { label: '도달 비율', render: (row) => percent(row.rate) }], rows),
    h('details', { class: 'detail-fold' }, h('summary', { text: '선택 기간의 구역·반별 도달 내역' }),
      reportGrid('구역·반별 도달 내역', [col('district', '구역'), col('className', '찾기 당시 반'), col('label', '단계'),
        col('started', '출발'), col('completed', '관찰 완료'), col('reached', '도달'), col('observing', '관찰 중'),
        { label: '도달률', render: r => percent(r.rate) }], data.groupCohorts.map(r => ({ ...r, ...r.cohort })))));
}
