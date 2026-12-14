import { h } from '../js/ui.js';
import { icon } from '../js/icons.js';
import { reportNumber } from './report-view.js';

const rates = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

function metric(value, key) {
  if (!Number.isFinite(value)) return '—';
  return key === 'rate' ? rates.format(value) + '%' : reportNumber(value);
}

function reportTable(data, definition) {
  const { title, key, groups, week } = definition;
  const stageReport = groups.some(([, , measures]) => measures?.some(([name]) => name === 'cumulative'));
  const isMultiRegion = new Set(data.rows.map((row) => row.regionCode)).size > 1;
  const { from, to } = data.periods[definition.period];
  const range = [from === to ? from : `${from} ~ ${to}`, week].filter(Boolean).join(' · ');
  const descriptionId = `district-table-${key}-details`;

  function metricCell(row, [group, , measures]) {
    const value = row[key]?.[group];
    const amountKey = stageReport ? 'cumulative' : 'actual';
    const amount = measures ? metric(value?.[amountKey], amountKey) : metric(value);
    const supporting = measures?.filter(([name]) => name !== amountKey);
    return h('td', {},
      h('strong', { class: amount === '—' ? 'muted' : '', text: amount }),
      supporting?.length ? h('span', { class: 'district-table-measures' },
        supporting.map(([name, label]) => h('span', {},
          h('span', { class: name === 'rate' ? 'district-table-rate-label' : null, text: `${label} ` }),
          h('span', { class: 'district-table-detail-value', text: metric(value?.[name], name) })))) : null);
  }

  function rowCells(row, isTotal) {
    return h('tr', {},
      h('th', { scope: 'row', class: 'district-table-district' },
        row.districtName || (isTotal ? '합계' : row.districtCode),
        !isTotal && isMultiRegion && row.regionName ? h('small', { text: row.regionName }) : null),
      groups.map((group) => metricCell(row, group)));
  }

  const attribution = key === 'day'
    ? '영따는 일일 실적을 교사 구역, 주·월간 실적을 인도자 구역으로 집계합니다.'
    : null;
  return h('section', { id: `district-table-${key}`, class: 'panel district-table-sheet' },
    h('header', {},
      h('h3', { tabindex: '-1', text: title }), h('p', { class: 'muted', text: range })),
    stageReport ? h('p', { id: descriptionId, class: 'district-table-note', text: '큰 숫자는 주간 누적 결과입니다.' }) : null,
    h('div', { class: 'table-wrap district-table-scroll', role: 'region', tabindex: '0', 'aria-label': title },
      h('table', { class: 'data', 'aria-label': title, 'aria-describedby': stageReport || attribution ? descriptionId : null },
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col', class: 'district-table-district', text: '구역' }),
          groups.map(([, label]) => h('th', { scope: 'col', text: label })))),
        h('tbody', {}, data.rows.map((row) => rowCells(row, false))),
        data.total ? h('tfoot', {}, rowCells(data.total, true)) : null)),
    attribution ? h('p', { id: descriptionId, class: 'district-table-note district-table-attribution', text: attribution }) : null);
}

export function createDistrictTables(data, definitions, { open = false, onToggle } = {}) {
  if (!document.getElementById('district-daily-tables-style')) {
    document.head.append(h('link', {
      id: 'district-daily-tables-style', rel: 'stylesheet', href: '/assets/css/district-daily-tables.css',
    }));
  }
  const tables = h('details', { class: 'panel district-tables-disclosure', open },
    h('summary', {}, h('span', { text: '표로 보기' }), icon('chevron')),
    h('div', { class: 'district-tables-grid' }, definitions.map((definition) => reportTable(data, definition))));
  if (onToggle) tables.addEventListener('toggle', () => onToggle(tables.open));
  return tables;
}
