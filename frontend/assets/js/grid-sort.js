const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
const numeric = /^([+-]?[\d,]+(?:\.\d+)?)(?:\s*(?:건|명|회|개|%p?|점|분|인시간))?(?=$|\s*[·/])/;
const totalLabel = /^(합계|총계|전체 합계|조회 합계|조회 범위 합계|구역 소계|소계)$/;

export function pinnedGridRow(row) {
  const first = row.querySelector(':scope > [data-grid-first]') || row.cells[0];
  return row.hasAttribute('data-report-pinned') || first && (totalLabel.test(first.textContent.trim()) ||
    row.cells.length === 1 && (first.colSpan > 1 || first.classList.contains('muted')));
}

export function gridValue(cell) {
  if (!cell) return null;
  const input = cell.querySelector('input:not([type=hidden]), select, textarea');
  if (input?.type === 'checkbox' || input?.type === 'radio') return Number(input.checked);
  const text = (input?.selectedOptions?.[0]?.textContent ?? input?.value ?? cell.textContent).trim();
  if (!text || ['—', '미입력', '미설정', '산출 불가', '미기록'].includes(text)) return null;
  const duration = text.match(/^(?:(\d[\d,]*)시간)\s*(?:(\d[\d,]*)분)?$/);
  if (duration) return Number(duration[1].replaceAll(',', '')) * 60 + Number((duration[2] || '0').replaceAll(',', ''));
  const amount = text.match(numeric);
  return amount ? Number(amount[1].replaceAll(',', '')) : text;
}

export function compareGridValues(x, y, direction) {
  if (x == null || y == null) return x == null ? y == null ? 0 : 1 : -1;
  return direction * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(x, y));
}

export function createHeaderSort(table, model) {
  const positions = new WeakMap();
  const originalSort = new Map();
  let sequence = 0, selected, direction = 0;

  function apply(body) {
    const rows = [...body.rows];
    for (const row of rows) if (!positions.has(row)) positions.set(row, sequence++);
    const columns = model.headers.get(selected);
    if (!columns) return;
    const result = [];
    let blocks = [];
    function flush() {
      blocks.sort((a, b) => {
        if (direction) for (let i = 0; i < columns.length; i++) {
          const cmp = compareGridValues(a.values[i], b.values[i], direction);
          if (cmp) return cmp;
        }
        return positions.get(a.rows[0]) - positions.get(b.rows[0]);
      });
      for (const block of blocks) result.push(...block.rows);
      blocks = [];
    }
    for (let i = 0; i < rows.length;) {
      const start = i;
      let end = i + 1;
      // Move vertically merged rows together, and sort grouped headers by their leaves in order.
      while (i < end) {
        for (const cell of rows[i].cells)
          end = Math.max(end, cell.rowSpan ? Math.min(rows.length, i + cell.rowSpan) : rows.length);
        i++;
      }
      const group = rows.slice(start, end);
      if (group.some(row => pinnedGridRow(row) || row.classList.contains('member-history-subtotal'))) {
        flush();
        result.push(...group);
        continue;
      }
      const cells = [...group[0].cells];
      const values = direction ? columns.map(index => gridValue(cells.find(cell => {
        const column = model.columnOf(cell);
        return index >= column && index < column + cell.colSpan;
      }))) : [];
      blocks.push({ rows: group, values });
    }
    flush();
    for (let i = 0; i < result.length; i++) {
      const before = body.rows[i];
      if (result[i] === before) continue;
      if (body.moveBefore) body.moveBefore(result[i], before);
      else body.insertBefore(result[i], before);
    }
  }
  function refresh() {
    if (!selected) return;
    for (const body of table.tBodies) apply(body);
  }
  function toggle(cell, restoredDirection) {
    if (!selected) {
      originalSort.clear();
      for (const heading of model.headers.keys()) {
        if (heading.hasAttribute('aria-sort')) originalSort.set(heading, heading.getAttribute('aria-sort'));
      }
    }
    direction = restoredDirection ?? (selected !== cell || !direction ? 1 : direction === 1 ? -1 : 0);
    selected = cell;
    for (const heading of model.headers.keys()) {
      if (heading === selected && direction) heading.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
      else if (!direction && originalSort.has(heading)) heading.setAttribute('aria-sort', originalSort.get(heading));
      else heading.removeAttribute('aria-sort');
    }
    refresh();
    if (!direction) selected = undefined;
  }
  function snapshot() {
    if (selected) return { index:[...model.headers.keys()].indexOf(selected), direction };
  }
  function restore(sort) {
    if (![1,-1].includes(sort?.direction)) return;
    const heading = [...model.headers.keys()][sort.index];
    if (heading?.querySelector('.grid-sort-button')) toggle(heading, sort.direction);
  }
  return { refresh, toggle, snapshot, restore };
}
