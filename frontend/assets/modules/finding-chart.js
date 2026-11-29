import { h } from '../js/ui.js';

function svg(tag, attrs, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [attribute, value] of Object.entries(attrs)) node.setAttribute(attribute, value);
  node.append(...children);
  return node;
}

export function findingChart(rows, title, hourly = false) {
  if (!rows.length) return h('p', { class: 'muted', text: '표시할 기록이 없습니다.' });
  let peak = 1;
  rows.forEach(row => { peak = Math.max(peak, row.total, hourly ? row.workers : 0); });
  const ceiling = Math.max(4, Math.ceil(peak / 4) * 4);
  const drawing = compact => {
    const width = compact ? 304 : 640, left = compact ? 28 : 45, right = width - 12, top = 14, bottom = compact ? 120 : 154;
    const step = (right - left) / rows.length;
    const x = i => left + (i + .5) * step;
    const y = n => bottom - (bottom - top) * n / ceiling;
    const marks = [];
    for (let i = 0; i <= 4; i++) {
      const v = ceiling * i / 4;
      marks.push(svg('line', { x1: left, x2: right, y1: y(v), y2: y(v), class: 'finding-gridline' }),
        svg('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end' }, String(v)));
    }
    if (!hourly) marks.push(svg('polyline', { points: rows.map((r, i) => x(i) + ',' + y(r.total)).join(' '), class: 'finding-trend-stroke' }));
    rows.forEach((r, i) => {
      const label = hourly ? r.hour + '시' : r.date;
      const desc = label + ' · 찾기 ' + r.total + '건' + (hourly ? ' · 활동자 ' + r.workers + '명' : '');
      if (hourly) {
        const bar = step * .32;
        marks.push(svg('g', {}, svg('title', {}, desc),
          svg('rect', { x: x(i) - bar, y: y(r.workers), width: bar, height: bottom - y(r.workers), class: 'finding-worker-bar' }),
          svg('rect', { x: x(i), y: y(r.total), width: bar, height: bottom - y(r.total), class: 'finding-result-bar' })));
      } else if (rows.length <= 62) marks.push(svg('circle', { cx: x(i), cy: y(r.total), r: 2.7, class: 'finding-result-bar' }, svg('title', {}, desc)));
      const stride = Math.ceil(rows.length / (compact ? 4 : 7));
      if (i % stride === 0 || i === rows.length - 1 && i % stride >= stride / 2) marks.push(
        svg('text', { x: x(i), y: bottom + 20, 'text-anchor': 'middle' }, hourly ? label : label.slice(5).replace('-', '/')));
    });
    return svg('svg', { class: compact ? 'finding-chart-small' : 'finding-chart-wide', viewBox: '0 0 ' + width + ' ' + (bottom + 26), role: 'img', 'aria-label': title }, ...marks);
  };
  return h('figure', { class: 'finding-chart' }, drawing(false), drawing(true),
    hourly ? h('figcaption', {}, h('span', { class: 'finding-workers-key', text: '활동자 수(명)' }),
      h('span', { class: 'finding-results-key', text: '찾기 건수(건)' })) : null);
}
