import { h } from '../js/ui.js';
import { mount as mountSheet } from './calling-sheet.js';

/** The Notion layout edits the same worksheet through the existing scoped API. */
export async function mount(ctx) {
  for (const href of ['/assets/css/calling-sheet.css', '/assets/css/calling-sheet-notion.css']) {
    if (!document.querySelector(`link[href="${href}"]`)) {
      document.head.append(h('link', { rel: 'stylesheet', href }));
    }
  }
  return mountSheet(ctx, { notion: true });
}
