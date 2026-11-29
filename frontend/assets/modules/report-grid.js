import { h } from '../js/ui.js';
import { programPreferenceRoute } from '../js/app-route.js';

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
  const header = [...head.cells];
  const labels = columns.map(column => column.label);
  const key = JSON.stringify([programPreferenceRoute(), title, labels]);
  table.dataset.reportColumnsKey = 'smoa.report.columns.' + key;
  table.dataset.originalColumns = header.map(th => th.textContent.trim()).join('|');
  for (const th of header) th.scope = 'col';
  if (!body.rows.length || body.rows[0].cells.length !== header.length || header.length < 2) return;
  const originals = [...body.rows];
  const pinned = new Set(originals.filter(row => row.cells.length !== columns.length ||
    /^(합계|총계|전체 합계|조회 합계|조회 범위 합계|구역 소계|소계)$/.test(row.cells[0].textContent.trim())));
  for (const row of pinned) row.setAttribute('data-report-pinned', '');
  // Sorting follows the source column even after the user moves its cells.
  const cells = new Map(originals.map(row => [row, [...row.cells]]));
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
      th.querySelector('.report-column-sort').title = labels[i] + (active ? direction === 1 ? ' 내림차순 정렬' : ' 기본 순서 복원' : ' 오름차순 정렬');
    });
  }
  header.forEach((th, index) => {
    th.replaceChildren(h('button', { type: 'button', class: 'report-column-sort', text: labels[index],
      'aria-label': labels[index] + ' 정렬', onclick: () => {
      const old = sorts.get(key);
      sort(index, old?.index !== index ? 1 : old.direction === 1 ? -1 : 0);
    } }));
  });
  const previous = sorts.get(key);
  sort(previous?.index ?? 0, previous?.direction ?? 0);
}
