import { h } from '../js/ui.js';

export function mobileRecordList(wrapper, primaryColumn) {
  wrapper.classList.add('mobile-record-list');
  const table = wrapper.querySelector('table');
  for (const header of table.tHead.rows[0].cells) {
    header.scope = 'col';
    header.dataset.label = header.textContent.trim();
  }
  for (const row of table.tBodies[0].rows) {
    const primary = row.cells[primaryColumn];
    if (primary && primary.colSpan === 1) primary.classList.add('mobile-record-primary');
  }
  if (!document.getElementById('mobile-record-list-style')) {
    document.head.append(h('link', {
      id: 'mobile-record-list-style', rel: 'stylesheet', href: '/assets/css/mobile-record-list.css',
    }));
  }
  return wrapper;
}
