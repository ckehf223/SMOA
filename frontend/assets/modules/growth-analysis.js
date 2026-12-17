import { clear, errorMessage, field, h, notice, select } from '../js/ui.js';
import { ageFilters, dimensionSelects, introducerSelect, scopeQuery, resetConditions } from './performance-filters.js';
import { calendarPeriod } from './report-view.js';
import { growthTrend } from './growth-trend.js';
import { growthReport } from './growth-view.js';

export async function mountGrowth(ctx) {
  const href = '/assets/css/growth-analysis.css';
  if (!document.querySelector(`link[href="${href}"]`)) document.head.append(h('link', { rel: 'stylesheet', href }));
  const { choices, districts } = ctx.performanceOptions;
  const selection = ctx.performanceSelection || {};
  const [today] = calendarPeriod('today');
  const anchor = h('input', { type: 'date', name: 'anchor', required: true, max: today,
    value: selection.to && selection.to < today ? selection.to : today });
  const district = select([['', '전체 구역'], ...districts.map(d => [JSON.stringify([d.regionCode, d.districtCode]), d.name])],
    selection.district ?? JSON.stringify([selection.regionCode, selection.districtCode]), { name: 'district' });
  const ages = ageFilters(selection);
  const { className, employment, classification } = dimensionSelects(choices, selection);
  const controls = { district, className, employment, classification, ageFrom: ages.ageFrom,
    ageTo: ages.ageTo, ageUnknown: ages.ageUnknown };
  const introducer = ctx.programId === 'memberData' ? introducerSelect(choices, districts, controls, selection.member) : null;
  if (introducer) controls.member = introducer.member;
  ages.element.querySelector('small')?.remove();
  const advanced = h('div', { class: 'growth-advanced', hidden: !(classification.value || employment.value
    || ages.ageFrom.value || ages.ageTo.value || ages.ageUnknown.checked) },
    field('직업구분', employment), field('분류2', classification), ages.element);
  const toggle = h('button', { type: 'button', class: 'btn', 'aria-expanded': String(!advanced.hidden),
    text: '상세 조건', onclick: () => {
      advanced.hidden = !advanced.hidden;
      toggle.setAttribute('aria-expanded', String(!advanced.hidden));
    } });
  const submit = h('button', { type: 'submit', class: 'btn primary', text: '조회' });
  const reset = resetConditions(controls, introducer, () => { anchor.value = today; void load(); });
  const form = h('form', { class: 'panel growth-filters', 'aria-label': '성장 분석 조회 조건',
    onsubmit: event => { event.preventDefault(); void load(); } },
    h('div', { class: 'growth-basic' }, field('기준일', anchor), field('구역', district), field('반', className),
      introducer?.element, h('div', { class: 'growth-actions' }, toggle, reset, submit)), advanced);
  ctx.filterHost.append(form);
  let period = 'trend';
  let metric = ctx.viewState?.get('growth.metric', 'findings');
  const periods = [['trend','종합 분석'], ['week', '단계 · 전주'], ['month', '단계 · 전월']].map(([key, label]) => h('button', {
    type: 'button', text: label, value: key, 'aria-pressed': String(key === period),
    onclick: () => {
      if (period === key || !form.reportValidity()) return;
      period = key;
      periods.forEach(button => button.setAttribute('aria-pressed', String(button.value === period)));
      void load();
    },
  }));
  const status = h('div', { role: 'status', class: 'growth-status' });
  const output = h('div', { class: 'growth-results' });
  const dates = h('div', { class: 'growth-dates' });
  ctx.container.append(h('div', { class: 'growth-analysis' },
    h('div', { class: 'growth-toolbar' }, h('div', { class: 'growth-period', role: 'group', 'aria-label': '비교 기간' }, periods), dates),
    status, output));

  let request;
  ctx.signal?.addEventListener('abort', () => request?.abort(), { once: true });
  form.addEventListener('change', event => {
    if (event.target !== anchor && !Object.values(controls).includes(event.target)) return;
    if (form.checkValidity()) void load();
    else {
      request?.abort();
      request = null;
      submit.disabled = false;
      clear(dates);
      clear(output);
      status.textContent = '기준일과 상세 조건을 확인해 주세요.';
    }
  });
  await load();

  async function load() {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    submit.disabled = true;
    clear(dates);
    clear(output);
    status.textContent = period==='trend'?'활동 기록·시간·사후보고, 찾기 장소·요일·시간대와 단계별 실적을 비교하고 있습니다.':'두 기간의 실적을 비교하고 있습니다.';
    try {
      const query = scopeQuery(controls);
      query.set('period', period);
      query.set('anchor', anchor.value);
      const scope = [controls.member?.value ? null : district, className, controls.member, employment, classification]
        .filter(control => control?.value).map(control => control.selectedOptions[0].textContent);
      if (ages.ageUnknown.checked) scope.push('나이 미상');
      else if (ages.ageFrom.value || ages.ageTo.value) scope.push(`${ages.ageFrom.value || 0}~${ages.ageTo.value || 120}세`);
      const data = await ctx.api.get(`/api/programs/${ctx.programId}/data/growth?${query}`, { signal });
      if (signal.aborted || !form.isConnected) return;
      if(period==='trend'){
        status.textContent=[scope.join(' · '),data.current.to===today&&'오늘은 현재까지 입력된 기록을 포함합니다.',
          (classification.value||ages.ageFrom.value||ages.ageTo.value||ages.ageUnknown.checked)&&'분류2·나이 조건은 단계별 도달과 찾기 분포에만 적용됩니다.'].filter(Boolean).join(' · ');
        output.append(growthTrend(data,ctx.programId));
        return;
      }
      const { current, previous } = data;
      const days = 1 + (Date.parse(current.to) - Date.parse(current.from)) / 86400000;
      const prior = period === 'week' ? '전주' : '전월';
      const range = ({ from, to }) => from === to ? from : from + ' ~ ' + to.slice(from.slice(0, 4) === to.slice(0, 4) ? 5 : 0);
      dates.append(h('strong', { text: range(current) }), h('span', { text: prior + ' ' + range(previous) }),
        h('span', { text: `각 ${days}일` }));
      status.textContent = [scope.join(' · '), current.to < data.anchor && '전월이 더 짧아 두 달의 집계 일수를 전월에 맞췄습니다.',
        current.to === today && '오늘 실적은 현재까지 입력된 건수입니다.'].filter(Boolean).join(' · ');
      if (!current.rows.length && !previous.rows.length) {
        output.append(notice('info', '두 기간에 기록된 단계 실적이 없습니다. 기준일이나 조회 조건을 바꿔 보세요.'));
        return;
      }
      output.append(growthReport(data, ctx.programId, metric, key => {
        metric = key;
        ctx.viewState?.set('growth.metric', key);
      }));
    } catch (error) {
      if (signal.aborted || !form.isConnected) return;
      status.textContent = '';
      output.append(notice('error', errorMessage(error)));
    } finally {
      if (!signal.aborted) submit.disabled = false;
    }
  }
}
