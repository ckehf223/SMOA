import { h } from '../js/ui.js';

// Keep one set of rows and controls in both layouts. Explicit roles preserve table
// navigation when mobile browsers expose the grid layout in their accessibility tree.
export function mobileRecordList(wrapper, primaryColumn) {
  const grid = wrapper.querySelector('table');
  wrapper.classList.add('mobile-record-list');
  grid.setAttribute('role', 'table');
  const headings = Array.from(grid.tHead.rows[0].cells, (cell) => cell.textContent);
  for (const section of [grid.tHead, ...grid.tBodies]) {
    section.setAttribute('role', 'rowgroup');
    for (const row of section.rows) {
      row.setAttribute('role', 'row');
      Array.from(row.cells).forEach((cell, index) => {
        if (section === grid.tHead) {
          cell.setAttribute('role', 'columnheader');
          return;
        }
        cell.setAttribute('role', cell.tagName === 'TH' ? 'rowheader' : 'cell');
        if (cell.colSpan > 1) {
          cell.classList.add('mobile-record-empty');
        } else if (index === primaryColumn) {
          cell.classList.add('mobile-record-primary');
        } else if (headings[index] === '관리') {
          cell.classList.add('mobile-record-actions');
        } else {
          cell.prepend(h('span', { class: 'mobile-record-label', 'aria-hidden': 'true', text: headings[index] }));
        }
      });
    }
  }
  if (!document.getElementById('mobile-record-list-style')) {
    document.head.append(h('link', {
      id: 'mobile-record-list-style', rel: 'stylesheet', href: '/assets/css/mobile-record-list.css',
    }));
  }
  return wrapper;
}
