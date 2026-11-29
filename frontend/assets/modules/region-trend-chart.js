import { h } from '../js/ui.js';

const WIDTH = 388;
const HEIGHT = 205;
const LEFT = 36;
const RIGHT = 376;
const TOP = 23;
const BOTTOM = 169;
const FONT = '"Malgun Gothic", "Noto Sans CJK KR", system-ui, sans-serif';
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
const BOOK_THEME = {
  text: '#162c43', muted: '#425c73', grid: '#d4dde6', bar: '#7097bc',
  latest: '#255981', trend: '#936039', paper: '#ffffff',
};
const SCREEN_THEME = {
  text: 'var(--text)', muted: 'var(--muted)', grid: 'var(--line)',
  bar: 'var(--trend-card-bar)', latest: 'var(--trend-first)',
  trend: 'var(--trend-second)', paper: 'var(--panel)',
};

function svg(tag, attrs, ...children) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

const shortDate = (date) => date.slice(5).replace('-', '/');

function trendLine(points, ceiling) {
  const samples = points.filter((point) => !point.week.partial && Number.isFinite(point.value));
  if (samples.length < 2) return null;
  const meanX = samples.reduce((sum, point) => sum + point.x, 0) / samples.length;
  const meanY = samples.reduce((sum, point) => sum + point.value, 0) / samples.length;
  const variance = samples.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  const slope = samples.reduce((sum, point) => sum + (point.x - meanX) * (point.value - meanY), 0) / variance;
  const at = (x) => meanY + slope * (x - meanX);
  let start = samples[0].x;
  let end = samples.at(-1).x;
  if (slope !== 0) {
    const lower = meanX - meanY / slope;
    const upper = meanX + (ceiling - meanY) / slope;
    start = Math.max(start, Math.min(lower, upper));
    end = Math.min(end, Math.max(lower, upper));
  }
  return start < end ? [[start, at(start)], [end, at(end)]] : null;
}

function buildPlot(weeks, measures, metric, ceiling) {
  const step = (RIGHT - LEFT) / weeks.length;
  const points = weeks.map((week, index) => ({
    week, value: measures[index]?.[metric], snapshot: metric === 'stock' && measures[index]?.stockSource === 'snapshot',
    x: LEFT + step * (index + 0.5),
  }));
  return { points, metric, ceiling, step, trend: trendLine(points, ceiling) };
}

function drawPlot(model, theme, label) {
  const { points, metric, ceiling, step, trend } = model;
  const y = (value) => BOTTOM - (BOTTOM - TOP) * value / ceiling;
  const valueText = (value) => Number.isFinite(value) ? number.format(value) + (metric === 'rate' ? '%' : '') : '—';
  const accessibleValue = (value) => valueText(value) + (Number.isFinite(value) && metric !== 'rate' ? '건' : '');
  const levels = Array.from({ length: 5 }, (_, index) => {
    const value = ceiling * index / 4;
    return [svg('line', { x1: LEFT, y1: y(value), x2: RIGHT, y2: y(value), stroke: theme.grid, 'stroke-dasharray': index ? '2 4' : 'none' }),
      svg('text', { x: LEFT - 5, y: y(value) + 3.5, fill: theme.muted, 'text-anchor': 'end', 'font-size': 10.5 },
        compact.format(value) + (metric === 'rate' ? '%' : ''))];
  }).flat();
  const bars = [], labels = [];
  for (const [index, point] of points.entries()) {
    const { week, value, x, snapshot } = point;
    const valid = Number.isFinite(value);
    const recent = index === points.length - 1;
    const top = valid ? Math.min(BOTTOM - 1.5, y(value)) : BOTTOM;
    const accent = recent ? theme.latest : theme.bar;
    const width = step * 0.51;
    const details = accessibleValue(value) + (week.partial ? ' · 진행 중' : '') + (snapshot ? ' · 스냅샷' : '');
    bars.push(svg('g', { class: 'region-trend-week-bar', 'data-value': valid ? value : 'missing' },
      svg('title', {}, week.from + ' ~ ' + week.to + ' · ' + details),
      svg('rect', { x: x - step / 2, y: TOP - 12, width: step, height: BOTTOM - TOP + 35, fill: 'transparent' }),
      ...(valid ? [svg('rect', {
        x: x - width / 2, y: top, width, height: BOTTOM - top, rx: 2,
        fill: accent, 'fill-opacity': week.partial ? '.35' : '1',
        stroke: week.partial ? accent : 'none', 'stroke-dasharray': week.partial ? '3 2' : 'none',
      })] : [])));
    const displayed = valueText(value) + (snapshot ? '*' : '');
    labels.push(svg('text', {
      x, y: top - 5, 'text-anchor': 'middle', fill: valid ? theme.text : theme.muted, 'font-size': 14,
      'font-weight': recent ? 800 : 600, ...(displayed.length > 5 ? { textLength: step - 5, lengthAdjust: 'spacingAndGlyphs' } : {}),
    }, displayed));
    labels.push(svg('text', {
      x, y: BOTTOM + 15, 'text-anchor': 'middle', fill: recent ? theme.text : theme.muted, 'font-size': 12,
      'font-weight': recent ? 700 : 500,
    }, shortDate(week.from)));
    if (week.partial) labels.push(svg('text', {
      x, y: BOTTOM + 28, 'text-anchor': 'middle', fill: theme.muted, 'font-size': 9,
    }, '진행 중'));
  }
  const trendMarker = trend ? svg('line', {
    class: 'region-trend-regression', x1: trend[0][0], x2: trend[1][0], y1: y(trend[0][1]), y2: y(trend[1][1]),
    stroke: theme.trend, 'stroke-width': 2.2, 'stroke-dasharray': '5 4', 'stroke-linecap': 'round',
    'pointer-events': 'none',
  }) : null;
  const annotations = points.map((p) => shortDate(p.week.from) + ' ' + accessibleValue(p.value) + (p.week.partial ? ' 진행 중' : '')).join(', ');
  return svg('svg', {
    class: 'region-trend-bar-chart', width: WIDTH, height: HEIGHT,
    viewBox: '0 0 ' + WIDTH + ' ' + HEIGHT, role: 'img', 'aria-label': label + ' · ' + annotations,
    'font-family': FONT,
  }, ...levels, ...bars, ...(trendMarker ? [trendMarker] : []), ...labels);
}

function paintPlot(ctx, model, width) {
  // Draw the same shapes as the SVG directly to the canvas. Nothing needs to be loaded as an image.
  const plot = drawPlot(model, BOOK_THEME, '');
  ctx.save();
  ctx.scale(width / WIDTH, width / WIDTH);
  for (const shape of plot.querySelectorAll('line, rect, text')) {
    const get = (name) => shape.getAttribute(name);
    const px = (name) => Number(get(name));
    const fill = get('fill');
    const stroke = get('stroke');
    ctx.globalAlpha = 1;
    ctx.setLineDash((get('stroke-dasharray') || '').split(' ').map(Number).filter(Boolean));
    ctx.lineWidth = px('stroke-width') || 1;
    ctx.lineCap = get('stroke-linecap') || 'butt';
    if (shape.localName === 'text') {
      ctx.font = (get('font-weight') || '400') + ' ' + px('font-size') + 'px ' + FONT;
      ctx.textAlign = { end: 'right', middle: 'center' }[get('text-anchor')] || 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = fill;
      ctx.fillText(shape.textContent, px('x'), px('y'), px('textLength') || WIDTH);
      continue;
    }
    ctx.beginPath();
    if (shape.localName === 'rect') {
      const size = [px('x'), px('y'), px('width'), px('height')];
      if (px('rx')) ctx.roundRect(...size, px('rx'));
      else ctx.rect(...size);
      if (fill !== 'transparent') {
        ctx.fillStyle = fill;
        ctx.globalAlpha = Number(get('fill-opacity') || 1);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    } else {
      ctx.moveTo(px('x1'), px('y1'));
      ctx.lineTo(px('x2'), px('y2'));
    }
    if (stroke && stroke !== 'none') {
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  ctx.restore();
}

async function saveJpeg(model, title, metricTitle, range) {
  const width = 620;
  const height = 417;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('이 브라우저에서 JPG를 만들 수 없습니다.');
  ctx.scale(2, 2);
  ctx.fillStyle = BOOK_THEME.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = BOOK_THEME.latest;
  ctx.fillRect(0, 0, width, 5);
  ctx.fillStyle = BOOK_THEME.text;
  ctx.font = '700 27px ' + FONT;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 26, 39, width - 52);
  ctx.fillStyle = BOOK_THEME.muted;
  ctx.font = '500 15px ' + FONT;
  ctx.fillText(metricTitle + ' · ' + range, 26, 71, width - 52);
  const plottedWidth = width - 36;
  ctx.save();
  ctx.translate(18, 88);
  paintPlot(ctx, model, plottedWidth);
  ctx.restore();
  let notes = 'SMOA · 구역별 8주 추이';
  if (model.trend) notes += '   – – 완료 주 추세';
  if (model.points.some((point) => point.snapshot)) notes += '   * 기준일 스냅샷';
  ctx.font = '500 12px ' + FONT;
  ctx.fillText(notes, 26, 397, width - 52);
  const file = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
  if (!file || file.type !== 'image/jpeg') throw new Error('JPG 파일을 저장하지 못했습니다.');
  const name = [title, metricTitle, range].join('_').replace(/[^\p{L}\p{N}._ -]+/gu, '_').trim().slice(0, 160) + '.jpg';
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function districtTrendCard({ weeks, line, metric, ceiling, metricTitle, range, latest, canExport, onError }) {
  const model = buildPlot(weeks, line.measures, metric, ceiling);
  const action = canExport ? h('button', {
    type: 'button', class: 'btn small region-trend-jpg', text: 'JPG 저장', 'aria-label': line.label + ' JPG 저장',
  }) : null;
  if (action) action.addEventListener('click', async () => {
    action.disabled = true;
    try { await saveJpeg(model, line.label, metricTitle, range); }
    catch (error) { onError(error); }
    finally { action.disabled = false; }
  });
  const note = model.points.some((point) => point.snapshot) ? '* 기준일 스냅샷' : null;
  return h('figure', { class: 'region-trend-card' },
    h('figcaption', {}, h('h4', { text: line.label }), h('span', { class: 'region-trend-latest' }, latest)),
    drawPlot(model, SCREEN_THEME, line.label + ' ' + metricTitle),
    action || note ? h('div', { class: 'region-trend-card-footer' }, h('small', { text: note }), action) : null);
}
