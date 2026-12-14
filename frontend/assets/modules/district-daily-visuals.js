import { h } from '../js/ui.js';
import { reportNumber } from './report-view.js';

const rates = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const COLORS = { ink: '#15291a', grid: '#d8ddda', green: '#a9d08e', pale: '#e2efda',
  white: '#ffffff', gray: '#f2f3f2', yellow: '#fff09b', rate: '#fff2a4' };
const FONT = '"Malgun Gothic", "Noto Sans CJK KR", system-ui, sans-serif';

function svg(tag, attrs, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function number(value, kind) {
  if (!Number.isFinite(value)) return '—';
  return kind === 'rate' ? rates.format(value) + '%' : reportNumber(value);
}

function shortDate(day) {
  return Number(day.slice(5, 7)) + '월 ' + Number(day.slice(8)) + '일';
}

function reportImage(data, definition) {
  const { key, title, groups } = definition;
  const paired = key === 'findBManpik' || key === 'findAHapB';
  const mini = key === 'findBSummary';
  const multipleRegions = new Set(data.rows.map(row => row.regionCode)).size > 1;
  const firstWidth = multipleRegions ? 116 : 82;
  const columns = groups.flatMap(([group, label, measures]) =>
    measures.map(([kind, caption]) => ({ group, label, kind, caption })));
  const cellWidth = mini ? 232 : paired ? 58 : 46;
  const width = firstWidth + cellWidth * columns.length;
  const rowHeight = 22;
  const titleHeight = 34, groupHeight = 32, measureHeight = 24;
  const bodyTop = titleHeight + groupHeight + measureHeight;
  const footerY = bodyTop + (data.rows.length + 1) * rowHeight;
  const height = footerY + 25;
  const { from, to } = data.periods[definition.period];
  const period = from === to ? shortDate(from) : shortDate(from) + ' ~ ' + shortDate(to);
  const regions = [...new Set(data.rows.map(row => row.regionName).filter(Boolean))];
  const region = regions.length === 1 ? regions[0] : '전체 지역';
  const month = Number(data.date.slice(5, 7));
  const captions = { day: shortDate(data.date) + ' 신규데이터', week: month + '월 개강 현황',
    month: month + '월 전도 현황 통계' };
  const caption = captions[key] ? region + ' ' + captions[key] : title;
  const shapes = [];
  const annotations = [];
  function cell(x, y, w, height, text, fill = COLORS.white, bold = false, color = COLORS.ink) {
    shapes.push(svg('rect', { x, y, width: w, height, fill, stroke: COLORS.grid, 'stroke-width': 0.7 }));
    const size = 12;
    const limits = String(text).length * size * 0.6 > w - 6 ? { textLength: w - 8, lengthAdjust: 'spacingAndGlyphs' } : {};
    shapes.push(svg('text', { x: x + w / 2, y: y + height / 2 + 4, fill: color,
      'text-anchor': 'middle', 'font-size': size, 'font-weight': bold ? 700 : 400, ...limits }, String(text)));
  }
  cell(0, 0, width, titleHeight, caption, paired ? COLORS.yellow : COLORS.white, true);
  cell(0, titleHeight, firstWidth, groupHeight + measureHeight, region, COLORS.white, true);
  let offset = firstWidth;
  for (const [index, [, label, measures]] of groups.entries()) {
    const groupWidth = measures.length * cellWidth;
    cell(offset, titleHeight, groupWidth, groupHeight, label, index % 2 ? COLORS.green : COLORS.pale, true);
    for (const [sub, [, caption]] of measures.entries()) {
      cell(offset + sub * cellWidth, titleHeight + groupHeight, cellWidth, measureHeight, caption, COLORS.white, true);
    }
    offset += groupWidth;
  }
  function row(item, index, total) {
    const y = bodyTop + index * rowHeight;
    const name = total ? '총합' : [multipleRegions ? item.regionName : null, item.districtName || item.districtCode].filter(Boolean).join(' ');
    cell(0, y, firstWidth, rowHeight, name, total ? COLORS.green : COLORS.gray, true);
    const values = [];
    columns.forEach(({ group, label, kind, caption }, column) => {
      const value = item[key]?.[group]?.[kind];
      const formatted = number(value, kind);
      values.push(label + ' ' + caption + ' ' + formatted);
      const fill = total ? COLORS.green : paired && kind === 'rate' ? COLORS.rate : COLORS.white;
      cell(firstWidth + column * cellWidth, y, cellWidth, rowHeight, formatted, fill, total,
        paired && kind === 'rate' && Number.isFinite(value) ? '#b93c25' : COLORS.ink);
    });
    annotations.push(name + ' ' + values.join(', '));
  }
  data.rows.forEach((item, index) => row(item, index, false));
  if (data.total) row(data.total, data.rows.length, true);
  cell(0, footerY, width, 25, (definition.week ? '주간 기준 ' + definition.week + ' · ' : '') + period,
    paired ? COLORS.green : COLORS.pale, true);
  return svg('svg', { class: 'district-report-image', viewBox: '0 0 ' + width + ' ' + height,
    width, height, role: 'img', 'aria-label': caption + ' · ' + period + ' · ' + annotations.join(' / '),
    'font-family': FONT, 'data-report-image': key },
    svg('title', {}, caption), ...shapes);
}

function enlarge(image, heading, trigger, container) {
  const close = h('button', { class: 'btn small', type: 'button', text: '닫기', onclick: () => dialog.close() });
  const dialog = h('dialog', { class: 'district-report-image-dialog', 'aria-label': heading + ' 확대',
    onclose: () => { dialog.remove(); trigger.focus({ preventScroll: true }); } },
    h('header', {}, h('h3', { text: heading }), close),
    h('div', { class: 'district-report-image-scroll', tabindex: 0, role: 'region', 'aria-label': heading },
      image.cloneNode(true)));
  container.append(dialog);
  dialog.showModal();
  close.focus();
}

export function districtVisuals(data, definitions) {
  const gallery = h('div', { class: 'district-report-images' });
  for (const definition of definitions) {
    const image = reportImage(data, definition);
    const button = h('button', { class: 'district-report-image-button', type: 'button',
      'aria-label': definition.title + ' 이미지 확대', onclick: () => enlarge(image, definition.title, button, gallery) }, image);
    gallery.append(h('figure', { class: 'district-report-image-card', id: 'district-report-' + definition.key,
      'data-report': definition.key },
      h('figcaption', {}, h('h3', { tabindex: -1, text: definition.title }),
        h('span', { class: 'muted', text: '확대' })), button));
  }
  return gallery;
}
