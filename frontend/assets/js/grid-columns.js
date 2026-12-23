function indices(start, count) {
  return Array.from({ length: count }, (_, index) => start + index);
}

// A zero width marks a hidden column. Allocate whole pixels without accumulating rounding errors.
export function fillGridSpace(widths, spare, fixed) {
  if (spare <= 0) return;
  const visible = widths.map((_, i) => i).filter(i => widths[i] > 0);
  const automatic = visible.filter(i => !fixed.has(i));
  const flexible = automatic.length ? automatic : visible;
  let weight = flexible.reduce((sum, i) => sum + widths[i], 0);
  for (const i of flexible) {
    const extra = Math.round(spare * widths[i] / weight);
    weight -= widths[i];
    widths[i] += extra;
    spare -= extra;
  }
}

// Move the original elements. Sort buttons, input values and event listeners stay on their cells.
function place(parent, nodes, cursor) {
  for (const node of nodes) {
    if (node === cursor) {
      cursor = cursor.nextElementSibling;
    } else if (parent.moveBefore && node.parentElement === parent) {
      parent.moveBefore(node, cursor);
    } else {
      parent.insertBefore(node, cursor);
    }
  }
}

// Retain semantic colgroups (scope="colgroup") and their attributes while exposing one width per leaf.
function columnGroups(table, count) {
  const cols = [], groups = [];
  const elements = [...table.children].filter((child) => child.tagName === 'COLGROUP');
  function add(group, children) {
    const start = cols.length;
    cols.push(...children);
    groups.push({ group, start, children });
  }
  function emptyColumns(group, length) {
    const children = Array.from({ length }, () => document.createElement('col'));
    group.removeAttribute('span');
    group.append(...children);
    return children;
  }
  for (const group of elements) {
    const original = [...group.children].filter((child) => child.tagName === 'COL');
    if (!original.length) {
      add(group, emptyColumns(group, group.span));
      continue;
    }
    const children = [];
    for (const col of original) {
      const span = col.span;
      const next = col.nextSibling;
      if (span > 1) col.removeAttribute('span');
      children.push(col);
      for (let i = 1; i < span; i++) {
        const extra = col.cloneNode(false);
        extra.removeAttribute('id');
        children.push(extra);
        group.insertBefore(extra, next);
      }
    }
    add(group, children);
  }
  if (cols.length < count) {
    const group = document.createElement('colgroup');
    table.insertBefore(group, table.tHead);
    add(group, emptyColumns(group, count - cols.length));
  }
  return { cols, groups };
}

/** Original, zero-based leaf indices are stable across moves and body-row refreshes. */
export function createGridColumns(table) {
  const originalStart = new WeakMap();
  const headers = new Map();
  const pinnedCount = table.hasAttribute('data-grid-pin-first') ? Math.max(1, Number(table.dataset.gridPinFirst) || 1) : 0;
  const lastKey = table.dataset.gridLastKey;
  let width = 0, order = [], rows = [], spans = [];
  const shortRows = new Map();

  // A rowspan occupies slots only in its own thead/tbody/tfoot (including rowspan="0").
  function read(section, constraints) {
    const occupiedUntil = [];
    for (let r = 0; r < section.rows.length; r++) {
      const row = section.rows[r];
      const cells = [...row.cells];
      if (cells.length && originalStart.has(cells[0])) {
        cells.sort((a, b) => originalStart.get(a) - originalStart.get(b));
      }
      let left = 0;
      for (const cell of cells) {
        while (occupiedUntil[left] > r) left++;
        const size = cell.colSpan;
        const end = left + size;
        const bottom = cell.rowSpan ? r + cell.rowSpan : section.rows.length;
        originalStart.set(cell, left);
        if (cell.hasAttribute('data-grid-first') !== (left === 0)) cell.toggleAttribute('data-grid-first', left === 0);
        if (section === table.tHead) {
          headers.set(cell, indices(left, size));
          width = Math.max(width, end);
        }
        if (size > 1) constraints.set(left + ':' + end, { start: left, end });
        for (let i = left; i < end; i++) occupiedUntil[i] = bottom;
        left = end;
      }
      // Missing slots in a short row must stay after its explicit cells. A vertical merge
      // inherited from the row above may move freely on either side of these slots.
      if (cells.length) {
        while (occupiedUntil[left] > r) left++;
        if (left < width) {
          const missing = indices(left, width - left).filter(i => !(occupiedUntil[i] > r));
          const explicit = cells.flatMap(cell => indices(originalStart.get(cell), cell.colSpan));
          shortRows.set(explicit.join() + '/' + missing.join(), { explicit, missing });
        }
      }
      rows.push({ row, cells });
    }
  }

  function readRows() {
    rows = [];
    headers.clear();
    shortRows.clear();
    const constraints = new Map();
    for (const section of [table.tHead, ...table.tBodies, table.tFoot]) {
      if (section) read(section, constraints);
    }
    spans = [...constraints.values()];
  }
  readRows();
  const columns = columnGroups(table, width);
  order = indices(0, width);

  function valid(candidate) {
    if (!Array.isArray(candidate) || candidate.length !== width || columns.cols.length !== width) return false;
    if (candidate.slice(0, pinnedCount).some((leaf, i) => leaf !== i)) return false;
    const lastHeader = lastKey && [...headers.keys()].find(cell => cell.dataset.gridColumnKey === lastKey);
    if (lastHeader && candidate.at(-1) !== originalStart.get(lastHeader)) return false;
    const positions = [];
    for (let i = 0; i < width; i++) {
      const leaf = candidate[i];
      if (!Number.isInteger(leaf) || leaf < 0 || leaf >= width || positions[leaf] !== undefined) return false;
      positions[leaf] = i;
    }
    function contiguous(start, end) {
      let min = width, max = -1;
      for (let i = start; i < end; i++) {
        min = Math.min(min, positions[i]);
        max = Math.max(max, positions[i]);
      }
      return max - min + 1 === end - start;
    }
    return spans.every(({ start, end }) => contiguous(start, end))
      && columns.groups.every(({ start, children }) => contiguous(start, start + children.length))
      && [...shortRows.values()].every(({ explicit, missing }) =>
        Math.max(...explicit.map(i => positions[i])) < Math.min(...missing.map(i => positions[i])));
  }

  function render() {
    const positions = [];
    order.forEach((leaf, i) => { positions[leaf] = i; });
    const active = table.contains(document.activeElement) ? document.activeElement : null;
    for (const { row, cells } of rows) {
      const sorted = cells.length === width ? order.map((i) => cells[i])
        : cells.slice().sort((a, b) => positions[originalStart.get(a)] - positions[originalStart.get(b)]);
      place(row, sorted, row.cells[0] || null);
    }
    const groups = columns.groups.slice().sort((a, b) => positions[a.start] - positions[b.start]);
    for (const { group, start, children } of groups) {
      const sorted = children.map((node, i) => ({ node, position: positions[start + i] }))
        .sort((a, b) => a.position - b.position).map(({ node }) => node);
      place(group, sorted, group.firstElementChild);
    }
    place(table, groups.map(({ group }) => group), table.querySelector(':scope > colgroup'));
    if (active && document.activeElement === document.body) active.focus({ preventScroll: true });
  }

  function apply(candidate) {
    if (!valid(candidate) || candidate.every((leaf, i) => leaf === order[i])) return false;
    order = candidate.slice();
    render();
    return true;
  }
  function insertion(source, target, side) {
    const sourceLeaves = headers.get(source), targetLeaves = headers.get(target);
    if (!sourceLeaves || !targetLeaves || targetLeaves.some((i) => sourceLeaves.includes(i))) return [];
    const moving = order.filter((i) => sourceLeaves.includes(i));
    const rest = order.filter((i) => !sourceLeaves.includes(i));
    const positions = targetLeaves.map((i) => rest.indexOf(i));
    const at = side === 'after' ? Math.max(...positions) + 1 : Math.min(...positions);
    return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  }
  function step(source, delta) {
    const leaves = headers.get(source);
    if (!leaves || ![-1, 1].includes(delta)) return false;
    const moving = order.filter((i) => leaves.includes(i));
    const rest = order.filter((i) => !leaves.includes(i));
    // Crossing an adjacent group may require passing several leaves together.
    for (let at = order.indexOf(moving[0]) + delta; at >= 0 && at <= rest.length; at += delta) {
      const crossed = rest[delta < 0 ? at : at - 1];
      if (columns.cols[crossed]?.hidden) continue;
      if (apply([...rest.slice(0, at), ...moving, ...rest.slice(at)])) return true;
    }
    return false;
  }
  return {
    headers, cols: columns.cols, get order() { return order.slice(); }, apply, step,
    columnOf(cell) { return originalStart.get(cell); },
    isPinned(cell) { return headers.get(cell)?.some(i => i < pinnedCount) || false; },
    canMove(source, target, side = 'before') {
      const next = insertion(source, target, side);
      return valid(next) && next.some((leaf, i) => leaf !== order[i]);
    },
    move(source, target, side = 'before') { return apply(insertion(source, target, side)); },
    refresh() {
      readRows();
      if (!valid(order)) order = indices(0, width);
      render();
    },
  };
}
