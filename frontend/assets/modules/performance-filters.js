import { h, select } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { openMemberPicker, useMemberPickerStyles } from './member-picker.js';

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
  for (const key of ['ageFrom', 'ageTo']) {
    const raw = query.get(key);
    if (/^\d{1,3}$/.test(raw || '') && Number(raw) <= 120) selection[key] = raw;
  }
  if (query.get('ageUnknown') === 'true') {
    selection.ageUnknown = 'true';
    delete selection.ageFrom;
    delete selection.ageTo;
  }
  const member = query.get('member');
  if (member && options.members?.some((row) => row.value === member)) selection.member = member;
  return selection;
}

export function ageFilters(selected = {}) {
  const unknown = selected.ageUnknown === true || selected.ageUnknown === 'true';
  const ageFrom = h('input', { type: 'number', name: 'ageFrom', min: 0, max: 120, step: 1,
    value: unknown ? '' : selected.ageFrom ?? '', placeholder: '최소', 'aria-label': '대상자 최소 나이', disabled: unknown });
  const ageTo = h('input', { type: 'number', name: 'ageTo', min: 0, max: 120, step: 1,
    value: unknown ? '' : selected.ageTo ?? '', placeholder: '최대', 'aria-label': '대상자 최대 나이', disabled: unknown });
  const ageUnknown = h('input', { type: 'checkbox', name: 'ageUnknown', value: 'true', checked: unknown,
    onchange: () => {
      ageFrom.disabled = ageTo.disabled = ageUnknown.checked;
      if (ageUnknown.checked) ageFrom.value = ageTo.value = '';
      ageTo.setCustomValidity('');
    } });
  const validate = () => ageTo.setCustomValidity(ageFrom.value !== '' && ageTo.value !== '' && Number(ageFrom.value) > Number(ageTo.value)
    ? '최대 나이는 최소 나이와 같거나 커야 합니다.' : '');
  for (const control of [ageFrom, ageTo]) control.addEventListener('input', validate);
  const element = h('fieldset', { class: 'report-age-filter' }, h('legend', { text: '대상자 나이' }),
    h('div', { class: 'report-age-range' }, ageFrom, h('span', { 'aria-hidden': 'true', text: '~' }), ageTo),
    h('label', {}, ageUnknown, '나이 미상만'),
    h('small', { class: 'muted', text: '찾기·단계 실적에 적용 · 활동시간·명부 인원은 전체 기준' }));
  return { ageFrom, ageTo, ageUnknown, element };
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

export function introducerSelect(options, districts, controls, selected = '', label = '인도자') {
  useMemberPickerStyles();
  const { district, className, employment } = controls;
  const member = select([['', '전체 ' + label]], '', { name: 'member', hidden: true });
  let rows = [];
  const caption = h('span');
  const button = h('button', { type: 'button', class: 'btn member-picker-control', 'aria-haspopup': 'dialog', onclick: () =>
    openMemberPicker({ host: element, title: label + ' 선택', selected: member.value, trigger: button,
      loadOptions: () => rows, onSelect: row => {
        member.value = row.id; updateCaption();
        member.dispatchEvent(new Event('input', { bubbles: true }));
        member.dispatchEvent(new Event('change', { bubbles: true }));
      } }) }, caption, icon('search'));
  const element = h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'field-label', text: label }), button, member);
  function updateCaption() {
    caption.textContent = member.selectedOptions[0]?.textContent || '전체 ' + label;
    button.setAttribute('aria-label', label + ' 선택 · ' + caption.textContent);
  }
  const names = new Map(districts.map((d) => [JSON.stringify([d.regionCode, d.districtCode]), d.name]));
  function refresh(value = member.value) {
    const choices = new Map();
    rows = [];
    for (const row of options.members) {
      const pair = JSON.stringify([row.regionCode, row.districtCode]);
      if (district.value && district.value !== pair) continue;
      if (className?.value && (row.className || '__unclassified__') !== className.value) continue;
      if (employment?.value && (row.employment || '__unclassified__') !== employment.value) continue;
      choices.set(row.value, row.label + ' · ' + (names.get(pair) || '구역 미입력'));
      rows.push({ id: row.value, name: row.label, group: names.get(pair) || '구역 미입력',
        detail: [names.get(pair), row.className && (options.classes.find(c => c.value === row.className)?.label || row.className)].filter(Boolean).join(' · ') });
    }
    member.replaceChildren(h('option', { value: '', text: '전체 ' + label }), ...[...choices].map(([key, label]) =>
      h('option', { value: key, text: label })));
    member.value = choices.has(value) ? value : '';
    updateCaption();
  }
  for (const control of [district, className, employment]) control?.addEventListener('change', () => refresh());
  refresh(selected);
  return { member, element, refresh };
}

export function reportQuery({ from, to, ...scope }) {
  const filters = new URLSearchParams();
  if (from.value && to.value && from.value > to.value) {
    throw new Error('시작일은 종료일 이전으로 선택해 주세요.');
  }
  if (!from.value || !to.value) filters.set('allPeriod', 'true');
  if (from.value) filters.set('from', from.value);
  if (to.value) filters.set('to', to.value);
  return scopeQuery(scope, filters);
}

export function scopeQuery({ district, className, employment, classification, member, ageFrom, ageTo, ageUnknown }, filters = new URLSearchParams()) {
  for (const control of [className, employment, classification, member]) {
    if (control?.value) filters.set(control.name, control.value);
  }
  if (district?.value) {
    const [region, area] = JSON.parse(district.value);
    filters.set('regionCode', region);
    filters.set('districtCode', area);
  }
  if (ageUnknown?.checked) filters.set('ageUnknown', 'true');
  else {
    for (const control of [ageFrom, ageTo]) if (control?.value !== undefined && control.value !== '') {
      if (!/^\d{1,3}$/.test(control.value) || Number(control.value) > 120) throw new Error('나이는 0~120 사이의 정수로 입력해 주세요.');
      filters.set(control.name, control.value);
    }
    if (ageFrom?.value !== undefined && ageTo?.value !== undefined && ageFrom.value !== '' && ageTo.value !== ''
      && Number(ageFrom.value) > Number(ageTo.value)) throw new Error('최대 나이는 최소 나이와 같거나 커야 합니다.');
  }
  return filters;
}

export function reportSelection(controls) {
  return Object.fromEntries(Object.entries(controls)
    .filter(([, control]) => control instanceof HTMLElement)
    .map(([key, control]) => [key, control.type === 'checkbox' ? (control.checked ? 'true' : '') : control.value]));
}

export function resetConditions(controls, introducer, load, defaults = {}) {
  return h('button', { type: 'button', class: 'btn ghost', text: '조건 초기화', onclick: () => {
    if (controls.from && defaults.from !== undefined) controls.from.value = defaults.from;
    if (controls.to && defaults.to !== undefined) controls.to.value = defaults.to;
    controls.district.value = '';
    controls.className.value = '';
    controls.employment.value = '';
    controls.classification.value = '';
    for (const input of [controls.ageFrom, controls.ageTo]) if (input) { input.value = ''; input.disabled = false; input.setCustomValidity(''); }
    if (controls.ageUnknown) controls.ageUnknown.checked = false;
    introducer?.refresh('');
    void load();
  } });
}
