import { h } from '../js/ui.js';
import { reportNumber } from './report-view.js';

const priority = new Set(['findB', 'findA', 'hapB']);
const rateFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const order = ['day', 'dayOther', 'week', 'month', 'holdings', 'findBManpik', 'findAHapB'];
const progressKeys = new Set(['findBManpik', 'findAHapB']);

function format(value, unit) {
  if (!Number.isFinite(value)) return '—';
  return unit === 'rate' ? rateFormat.format(value) + '%' : reportNumber(value);
}

function label(row, multipleRegions) {
  const name = row.districtName || row.districtCode;
  return h('div', { class: 'district-visual-row-title' }, h('strong', { text: name }),
    multipleRegions && row.regionName ? h('small', { text: row.regionName }) : null);
}

function visualReport(data, definition) {
  const { title, key, groups, week } = definition;
  const source = definition.source || key;
  const period = data.periods[definition.period];
  const range = period.from === period.to ? period.from : period.from + ' ~ ' + period.to;
  const multipleRegions = new Set(data.rows.map(row => row.regionCode)).size > 1;
  const stageReport = progressKeys.has(key);
  const valueKey = stageReport ? 'cumulative' : 'actual';
  const peak = key === 'day' ? Math.max(1, ...data.rows.flatMap(row =>
    groups.map(([name]) => row.day?.[name]?.actual).filter(Number.isFinite))) : null;
  const labelId = 'district-visual-title-' + key;

  function row(item, total = false) {
    const name = total ? h('div', { class: 'district-visual-row-title' }, h('strong', { text: '합계' })) : label(item, multipleRegions);
    const metrics = groups.map(([group, name, measures]) => {
      const value = item[source]?.[group];
      const amount = measures ? value?.[valueKey] : value;
      const supporting = measures?.filter(([name]) => name !== valueKey) || [];
      return h('div', { class: 'district-visual-metric', 'data-metric': group },
        h('dt', { text: name }),
        h('dd', {}, h('strong', { class: 'district-visual-number', text: format(amount) }),
          peak !== null && !total && Number.isFinite(amount) ? h('meter', {
            'aria-hidden': 'true', min: 0, max: peak, optimum: peak, value: amount,
          }) : null,
          supporting.length ? h('span', { class: 'district-visual-support' },
            supporting.map(([kind, detail]) => h('span', { text: (kind === 'rate' ? '달성 ' : detail + ' ') + format(value?.[kind], kind) })))
            : null));
    });
    return h(total ? 'div' : 'li', { class: total ? 'district-visual-row district-visual-total' : 'district-visual-row' },
      name, h('dl', { class: 'district-visual-metrics' }, metrics));
  }

  return h('figure', { class: 'panel district-visual-sheet', id: 'district-report-' + key,
    'data-report': key, 'data-metric-count': groups.length, 'aria-labelledby': labelId },
    h('figcaption', { class: 'district-visual-caption' },
      h('div', { class: 'district-report-section-title' }, h('h3', { id: labelId, tabindex: '-1', text: title }),
        h('p', { text: week ? range + ' · ' + week : range })),
      stageReport ? h('p', { class: 'district-visual-caption-note', text: '큰 숫자는 주간 누적 결과입니다.' }) : null),
    h('div', { class: 'district-visual-headers', 'aria-hidden': 'true' },
      h('span', { text: '구역' }), h('div', { class: 'district-visual-metrics' },
        groups.map(([, name]) => h('span', { text: name })))),
    h('ul', { class: 'district-visual-rows', 'aria-label': '구역별 실적' }, data.rows.map(item => row(item))),
    data.total ? row(data.total, true) : null,
    key === 'dayOther' ? h('p', { class: 'district-visual-attribution', text: '영따는 일일 실적을 교사 구역, 주·월간 실적을 인도자 구역으로 집계합니다.' }) : null);
}

export function districtVisualDefinitions(definitions) {
  const daily = definitions.find(report => report.key === 'day');
  const dailyPriority = { ...daily, title: '구역별 일일 결과', groups: daily.groups.filter(([key]) => priority.has(key)) };
  const dailyOther = { ...daily, key: 'dayOther', source: 'day', title: '일일 기타 실적', groups: daily.groups.filter(([key]) => !priority.has(key)) };
  const reports = [dailyPriority, dailyOther, ...definitions.filter(report => report !== daily)];
  return order.map(key => reports.find(report => report.key === key)).filter(Boolean);
}

export function districtVisuals(data, definitions) {
  return h('div', { class: 'district-report-visuals' }, definitions.map(definition => visualReport(data, definition)));
}
