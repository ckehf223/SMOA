import { preserveScrollPosition } from '../js/scroll-position.js';
import { badge, clear, errorMessage, field, h, notice, select, table } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { calendarPeriod, reportGrid, useReportLayout, weekNavigation } from './report-view.js';
import { dimensionSelects, introducerSelect, reportQuery } from './performance-filters.js';

const number = new Intl.NumberFormat('ko-KR');
const percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 1 });
const value = (n) => n == null ? '—' : number.format(n);
const rate = (n) => n == null ? '—' : percent.format(n);
const seoulToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

export async function mountStageFlow(ctx, districts) {
  const path = '/api/programs/stages';
  const [options, codes] = await Promise.all([ctx.api.get(path + '/data/filter-options'), ctx.api.get(path + '/data/stage-codes')]);
  const root = h('div', { class: 'stage-flow stack' });
  useReportLayout(root);
  if (!document.querySelector('link[href="/assets/css/stage-flow.css"]')) {
    document.head.append(h('link', { rel: 'stylesheet', href: '/assets/css/stage-flow.css' }));
  }
  const today = seoulToday();
  const from = h('input', { type: 'date', value: today, max: today });
  const to = h('input', { type: 'date', value: today, max: today });
  const district = select([['', '권한 내 전체 구역'],
    ...districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name])], '');
  const term = h('input', { type: 'search', name: 'search', maxlength: 120, placeholder: '대상자·인도자·장소 검색' });
  const basis = select([['stage', '단계별 상신일'], ['registered', '찾기 등록일'], ['transition', '일보 단계 변경일']], 'stage', { name: 'basis' });
  const { classification, className, employment } = dimensionSelects(options, { classification: '' });
  const introducer = introducerSelect(options, districts, { district, className, employment });
  const stageOptions = codes.map(({ value, label }) => [value, label]);
  const stage = select([['', '전체 단계'], ['NEW', '접수 대기'], ...stageOptions.filter(([id]) => id !== 'NEW')], '', { name: 'stage' });
  const state = select([['', '전체 상태'], ['active', '진행'], ['dropped', '탈락']], '', { name: 'status' });
  const place = h('input', { type: 'text', name: 'findingPlace', maxlength: 120, placeholder: '장소 일부 입력' });
  const before = select([['', '전체 출발 단계'], ...stageOptions], '', { name: 'fromStage' });
  const after = select([['', '전체 도착 단계'], ...stageOptions], '', { name: 'toStage' });
  const status = h('div');
  const output = h('div', { class: 'stack' });
  const search = h('button', { type: 'submit', class: 'btn primary' }, icon('search'), '조회');
  let lastQuery = null;
  let requestId = 0;
  const download = ctx.permissions.export ? h('button', {
    type: 'button', class: 'btn', disabled: true, onclick: async () => {
      try {
        await ctx.api.download(path + '/export/period.xlsx?' + lastQuery, '단계 이동 분석.xlsx');
      } catch (error) {
        ctx.toast(errorMessage(error), 'error');
      }
    },
  }, icon('download'), '현황 엑셀') : null;
  if (ctx.pageActions && download) ctx.pageActions.replaceChildren(download);
  const updateLimits = () => {
    from.max = to.value || today;
    to.min = from.value;
    to.setCustomValidity('');
  };
  const periods = [['어제', 'yesterday'], ['오늘', 'today'], ['금주', 'week'], ['금월', 'month'], ['전체', 'all']];
  const shortcuts = h('div', { class: 'report-presets', role: 'group', 'aria-label': '빠른 기간 선택' },
    ...weekNavigation(from, to, { ...options, today, maxDate: today }),
    periods.map(([label, key]) => h('button', { type: 'button', class: 'btn small', text: label, onclick: () => {
      const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      let range = key === 'today' ? [today, today] : key === 'yesterday' ? [yesterday, yesterday] : calendarPeriod(key, options.weekStart, today);
      from.value = range[0];
      to.value = range[1] > today ? today : range[1];
      updateLimits();
      for (const input of [from, to]) input.dispatchEvent(new Event('input', { bubbles: true }));
      form.requestSubmit();
    } })));
  const more = h('details', { class: 'stage-flow-more' }, h('summary', {}, icon('filter'), '상세 조건'),
    h('div', { class: 'stage-flow-fields' }, field('구역', district), introducer.element, field('반', className),
      field('직업 구분', employment), field('현재 단계', stage), field('진행 상태', state), field('찾기 장소', place),
      field('이동 전 단계', before), field('이동 후 단계', after)),
    h('p', { class: 'muted', text: '이동 전·후 단계는 일보에서 기록한 단계 변경 이력으로 조회합니다.' }));
  const form = h('form', { class: 'panel stage-flow-form', 'aria-label': '단계 이동 분석 조회 조건', onsubmit: (event) => {
    event.preventDefault();
    void load();
  } }, h('div', { class: 'stage-flow-primary' }, field('통합 검색', term), field('기간 기준', basis),
    h('fieldset', { class: 'report-period' }, h('legend', { text: '조회 기간' }),
      h('div', { class: 'report-date-pair' }, field('시작일', from), h('span', { 'aria-hidden': 'true', text: '—' }), field('종료일', to))),
    field('분류2', classification), search), more,
    h('div', { class: 'record-period-bar' }, shortcuts, h('button', { type: 'button', class: 'btn small ghost', text: '조건 초기화', onclick: () => {
      for (const el of [term, district, className, employment, classification, stage, state, place, before, after]) el.value = '';
      basis.value = 'stage';
      from.value = today;
      to.value = today;
      introducer.refresh('');
      updateLimits();
      for (const input of [from, to]) input.dispatchEvent(new Event('input', { bubbles: true }));
      form.requestSubmit();
    } }), ctx.pageActions ? null : download));
  root.append(form, status, output);
  ctx.container.append(root);
  from.addEventListener('input', updateLimits);
  to.addEventListener('input', updateLimits);
  updateLimits();
  for (const control of [from, to, district, term, basis, classification, introducer.member, className, employment,
    stage, state, place, before, after]) control.addEventListener('change', () => {
    if (form.checkValidity()) void load();
  });
  await load();

  function load(...args) { return preserveScrollPosition(ctx.container, () => loadData(...args)); }
  async function loadData() {
    let query;
    try {
      query = reportQuery({ from, to, district, className, employment, classification, member: introducer.member });
    } catch (error) {
      to.setCustomValidity(error.message);
      to.reportValidity();
      return;
    }
    for (const el of [term, basis, stage, state, place, before, after]) if (el.value.trim()) query.set(el.name, el.value.trim());
    const current = ++requestId;
    if (download) download.disabled = true;
    search.disabled = true;
    clear(status).append(notice('info', '단계별 기록을 조회하는 중입니다.'));
    output.setAttribute('aria-busy', 'true');
    try {
      const report = await ctx.api.get(path + '/data/period?' + query);
      if (!output.isConnected || current !== requestId) return;
      render(report);
      clear(status);
      lastQuery = query.toString();
      if (download) download.disabled = false;
    } catch (error) {
      if (output.isConnected && current === requestId) {
        clear(output);
        clear(status).append(notice('error', errorMessage(error)));
      }
    } finally {
      if (current === requestId) {
        search.disabled = false;
        output.removeAttribute('aria-busy');
      }
    }
  }

  function render(report) {
    const inventoryTones = new Map(report.inventory.map((row, index) => [row.stage, index % 5]));
    const inventory = reportGrid('기간별 단계 현황', [
      { label: '단계', render: (row) => badge(row.stage, 'workflow-stage stage-tone-' + inventoryTones.get(row.stage)) },
      { label: '기간 목표', render: (row) => value(row.target) },
      { label: '신규 진입', render: (row) => value(row.entered) },
      { label: '달성률', render: (row) => rate(row.achievement) },
      { label: '유지 보유', render: (row) => report.from ? value(row.retained) : '시작일 필요' },
      { label: '기간 말 보유', render: (row) => value(row.stock) },
    ], report.inventory);
    const progress = table([
      { label: '출발 → 도착 단계', render: (row) => row.from + ' → ' + row.to },
      { label: '출발 인원', render: (row) => value(row.started) },
      { label: '향상 인원', render: (row) => value(row.reached) },
      { label: '향상률', render: (row) => h('strong', { text: rate(row.rate) }) },
    ], report.progression);
    clear(output).append(
      h('section', { class: 'panel stage-result', 'aria-label': '기간별 단계 현황' },
        h('header', {}, h('h3', { text: '기간별 단계 현황' }),
          h('p', { class: 'muted', text: (report.from || '전체 시작') + ' ~ ' + report.to })),
        inventory,
        h('p', { class: 'muted', text: '기간 말 보유는 종료일의 마지막 확인 단계입니다. 유지 보유는 시작일 전에 그 단계에 도달했고 종료일까지 실제 탈락이 기록되지 않은 인원입니다.' }),
        report.undated ? h('p', { class: 'muted', text: '단계 일자를 확인할 수 없는 대상자 ' + value(report.undated) + '명은 보유 계산에서 제외했습니다.' }) : null),
      h('section', { class: 'panel stage-result', 'aria-label': '단계별 향상률' },
        h('header', {}, h('h3', { text: '단계별 향상률' }),
          h('p', { class: 'muted', text: '선택 기간에 출발 단계에 도달한 인원 중 ' + report.observedThrough + '까지 다음 단계에 도달한 비율입니다.' })),
        progress));
  }
}
