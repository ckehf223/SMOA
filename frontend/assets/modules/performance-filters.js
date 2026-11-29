import { h, select } from '../js/ui.js';

import { calendarPeriod, reportNumber, reportTable } from './report-view.js';

export function periodLabel(period) {
  return !period.from && !period.to ? '전체 기간' : (period.from || '전체 시작') + ' ~ ' + (period.to || '전체');
}

export function currentWeek(weekStart) {
  const [from, to] = calendarPeriod('week', weekStart);
  return { from, to };
}

export function cohortTable(data, label) {
  const names = new Map(data.metrics.map((metric) => [metric.key, metric.label]));
  const heading = label === '구역' ? '단계향상률 지도' : '단계향상률';
  const rows = data.rows.length ? [...data.rows, { district: '조회 합계', group: '조회 합계', values: data.total }] : [];
  return reportTable(heading, [
    { label, render: (row) => label === '구역' ? row.district : row.group },
    ...data.transitions.map(({ from, to, advanced }) => ({
      label: names.get(from) + ' → ' + names.get(to),
      render: ({ values }) => {
        const base = values[from];
        const reached = values[advanced];
        return base ? h('span', { class: 'report-heat-value', 'data-level': String(Math.ceil(reached / base * 4)) },
          h('strong', { text: (100 * reached / base).toFixed(1) + '%' }),
          h('small', { text: reportNumber(reached) + ' / ' + reportNumber(base) + '건' })) : '—';
      },
    })),
  ], rows, undefined, '조회 기간에 출발 단계에 도달한 대상자를 기준으로 같은 날과 기간 종료 뒤의 향상까지 집계합니다.');
}

export function initialScope(query, districts, options) {
  const selection = {};
  if (!query?.get) return selection;
  const day = (value) => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? new Date(value + 'T00:00:00Z') : null;
    return t && Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === value;
  };
  const from = query.get('from'), to = query.get('to');
  if (day(from) && day(to) && from <= to) Object.assign(selection, { from, to });
  const region = query.get('regionCode'), district = query.get('districtCode');
  if (region && district && districts.some((row) => row.regionCode === region && row.districtCode === district)) {
    Object.assign(selection, { regionCode: region, districtCode: district, district: JSON.stringify([region, district]) });
  }
  if (query.get('allPeriod') === 'true') {
    if (!(day(from) && day(to) && from > to)) {
      selection.from = day(from) ? from : '';
      selection.to = day(to) ? to : '';
    }
  }
  const rawJob = query.get('employment');
  const employment = ['0', '__unlinked__'].includes(rawJob) ? '__unclassified__' : rawJob;
  if (employment && (employment === '__unclassified__' ||
      options.employments.some((row) => row.value === employment))) selection.employment = employment;
  const kind = query.get('classification2');
  if (kind === 'all') Object.assign(selection, { classification: '', classification2: 'all' });
  else if (kind) {
    const option = options.classifications.find((row) => row.value === kind || row.label === kind);
    if (option) Object.assign(selection, { classification: option.value, classification2: option.value });
  }
  const cls = query.get('className');
  if (cls === '__unclassified__') selection.className = cls;
  else if (cls) {
    const option = options.classes.find((r) => r.value === cls || r.label === cls || (/^[123]$/.test(cls) && r.value === cls + 'B'));
    if (option) selection.className = option.value;
  }
  return selection;
}

export function dimensionSelects(options, selected = {}) {
  const choices = (items, all, extra = []) => [['', all], ...items.map(({ value, label }) => [value, label]),
    ['__unclassified__', '미입력'], ...extra];
  const road = options.classifications.find((item) => item.label === '노방')?.value || '노방';
  const kinds = [...options.classifications];
  if (!kinds.some((row) => row.value === road)) kinds.push({ value: road, label: '노방' });
  const classification = select(choices(kinds, '전체 분류'), selected.classification ?? '', { name: 'classification' });
  const className = select(choices(options.classes, '전체 반'), selected.className, { name: 'className' });
  const employment = select(choices(options.employments, '전체 직업구분'),
    selected.employment, { name: 'employment' });
  return { classification, className, employment, road };
}

export function introducerSelect(options, districts, controls, selected = '') {
  const { district, className, employment } = controls;
  const member = select([['', '전체 인도자']], '', { name: 'member' });
  const names = new Map(districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name]));
  function refresh(value = member.value) {
    const choices = new Map();
    for (const row of options.members) {
      const pair = JSON.stringify([row.regionCode, row.districtCode]);
      if (district.value && district.value !== pair) continue;
      if (className.value && (row.className || '__unclassified__') !== className.value) continue;
      if (employment.value && (row.employment || '__unclassified__') !== employment.value) continue;
      choices.set(row.value, row.label + ' · ' + (names.get(pair) || '구역 미입력'));
    }
    member.replaceChildren(h('option', { value: '', text: '전체 인도자' }), ...[...choices].map(([key, label]) =>
      h('option', { value: key, text: label })));
    member.value = choices.has(value) ? value : '';
  }
  for (const control of [district, className, employment]) control.addEventListener('change', () => refresh());
  refresh(selected);
  return { member, refresh };
}

export function reportQuery({ from, to, district, className, employment, classification, member }) {
  const filters = new URLSearchParams();
  if (from.value && to.value && from.value > to.value) {
    throw new Error('시작일은 종료일 이전으로 선택해 주세요.');
  }
  if (!from.value || !to.value) filters.set('allPeriod', 'true');
  if (from.value) filters.set('from', from.value);
  if (to.value) filters.set('to', to.value);
  for (const control of [className, employment, classification, member]) {
    if (control?.value) filters.set(control.name, control.value);
  }
  if (district.value) {
    const [region, area] = JSON.parse(district.value);
    filters.set('regionCode', region);
    filters.set('districtCode', area);
  }
  return filters;
}

export function reportSelection(controls) {
  return Object.fromEntries(Object.entries(controls)
    .filter(([, control]) => control instanceof HTMLElement)
    .map(([key, control]) => [key, control.value]));
}

export function resetConditions(controls, introducer, load) {
  return h('button', { type: 'button', class: 'btn ghost', text: '조건 초기화', onclick: () => {
    controls.district.value = '';
    controls.className.value = '';
    controls.employment.value = '';
    controls.classification.value = '';
    introducer?.refresh('');
    void load();
  } });
}
