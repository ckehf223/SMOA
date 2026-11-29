import { h, select } from '../js/ui.js';

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
const sorts = new Map();
const numeric = /^([+-]?[\d,]+(?:\.\d+)?)(?:\s*(?:건|명|회|개|%p?|점|분|인시간))?(?=$|\s*[·/])/;
function value(cell) {
  const text = cell.textContent.trim();
  if (!text || ['—', '미입력', '미설정', '산출 불가'].includes(text)) return null;
  const duration = text.match(/^(?:(\d[\d,]*)시간)\s*(?:(\d[\d,]*)분)?$/);
  if (duration) return Number(duration[1].replaceAll(',', '')) * 60 + Number((duration[2] || '0').replaceAll(',', ''));
  const amount = text.match(numeric);
  return amount ? Number(amount[1].replaceAll(',', '')) : text;
}

export function prepareReportGrid(wrap, title, columns) {
  const table = wrap.querySelector('table');
  const head = table.tHead.rows[0], body = table.tBodies[0];
  if (!body.rows.length || body.rows[0].cells.length !== head.cells.length || head.cells.length < 2) return null;
  const originals = [...body.rows];
  const header = [...head.cells], natural = columns.map((_, i) => i);
  table.dataset.originalColumns = header.map(th => th.textContent.trim()).join('|');
  const route = location.hash.split('?')[0];
  const key = JSON.stringify([route, title, columns.map(c => c.label)]);
  const storageKey = 'smoa.report.columns.' + key;
  let order = natural.slice(), widths = {};
  if (columns.length >= 6) {
    try {
      const pref = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (Array.isArray(pref.order) && pref.order.length === natural.length && natural.every(i => pref.order.includes(i)))
        order = pref.order;
      widths = Object.fromEntries(Object.entries(pref.widths || {}).filter(([i, n]) => natural.includes(Number(i)) && Number.isInteger(n) && n >= 72 && n <= 640));
    } catch {}
  }
  const pinned = new Set(originals.filter(row => row.cells.length !== columns.length ||
    /^(합계|총계|전체 합계|조회 합계|조회 범위 합계|구역 소계|소계)$/.test(row.cells[0].textContent.trim())));
  for (const row of pinned) row.setAttribute('data-report-pinned', '');
  const cells = new Map([head, ...originals].map(row => [row, [...row.cells]]));
  for (const th of header) th.scope = 'col';
  function applyOrder() {
    for (const [row, original] of cells) if (original.length === order.length) row.append(...order.map(i => original[i]));
    let group = table.querySelector('colgroup');
    if (group) group.remove();
    if (Object.keys(widths).length) {
      group = h('colgroup', {}, order.map(i => h('col', widths[i] ? { width: widths[i] } : {})));
      table.prepend(group);
    }
  }
  function save() {
    try {
      if (order.every((v, i) => v === i) && !Object.keys(widths).length) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify({ order, widths }));
    } catch {}
    applyOrder();
  }
  function sort(index, direction) {
    if (direction) sorts.set(key, { index, direction });
    else sorts.delete(key);
    const rows = originals.filter(row => !pinned.has(row));
    if (direction) rows.sort((a, b) => {
      const x = value(cells.get(a)[index]), y = value(cells.get(b)[index]);
      if (x == null || y == null) return x == null ? y == null ? 0 : 1 : -1;
      return direction * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(x, y));
    });
    let pos = 0;
    body.append(...originals.map(row => pinned.has(row) ? row : rows[pos++]));
    header.forEach((th, i) => {
      const active = direction && index === i;
      if (active) th.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
      th.querySelector('button').title = columns[i].label + (active ? direction === 1 ? ' 내림차순 정렬' : ' 기본 순서 복원' : ' 오름차순 정렬');
    });
  }
  header.forEach((th, index) => {
    th.replaceChildren(h('button', { type: 'button', class: 'report-column-sort', text: columns[index].label,
      'aria-label': columns[index].label + ' 정렬', onclick: () => {
      const old = sorts.get(key);
      sort(index, old?.index !== index ? 1 : old.direction === 1 ? -1 : 0);
    } }));
  });
  applyOrder();
  const previous = sorts.get(key);
  sort(previous?.index ?? 0, previous?.direction ?? 0);
  if (columns.length < 6) return null;
  const choice = select(columns.map((c,i) => [String(i), c.label]), '0', { 'aria-label': '조정할 열' });
  const message = h('small', { role: 'status' });
  const button = (text, run) => h('button', { type: 'button', class: 'btn small', text, onclick: run });
  const step = delta => {
    const index = Number(choice.value), pos = order.indexOf(index), next = pos + delta;
    if (next < 0 || next >= order.length) return;
    [order[pos], order[next]] = [order[next], order[pos]];
    save(); sync();
  };
  const left = button('앞으로', () => step(-1)), right = button('뒤로', () => step(1));
  function resize(amount) {
    const i = Number(choice.value);
    widths[i] = Math.min(640, Math.max(72, (widths[i] || Math.round(header[i].getBoundingClientRect().width) || 130) + amount));
    save(); sync();
  }
  function sync() {
    const i = Number(choice.value), pos = order.indexOf(i);
    left.disabled = pos === 0; right.disabled = pos === order.length - 1;
    message.textContent = columns[i].label + ' · ' + (pos + 1) + '번째 열' + (widths[i] ? ' · ' + widths[i] + 'px' : '');
  }
  const reset = button('기본 표로 복원', () => { order = natural.slice(); widths = {}; sort(0, 0); save(); sync(); });
  choice.addEventListener('change', sync);
  sync();
  return h('details', { class: 'report-grid-settings' }, h('summary', { text: '표 설정', 'aria-label': title + ' 표 설정' }),
    h('div', {}, choice, left, right, button('좁게', () => resize(-32)), button('넓게', () => resize(32)), reset, message));
}
