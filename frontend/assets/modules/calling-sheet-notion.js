import { h } from '../js/ui.js';
import { mount as mountSheet } from './calling-sheet.js';

/** Independent program permissions protect this layout while the server shares worksheet records. */
export async function mount(ctx) {
  if(ctx.programId!=='callingSheetNotion')throw Error('콜링시트(노션) 메뉴를 다시 열어 주세요.');
  for (const href of ['/assets/css/calling-sheet.css', '/assets/css/calling-sheet-notion.css']) {
    if (!document.querySelector(`link[href="${href}"]`)) {
      document.head.append(h('link', { rel: 'stylesheet', href }));
    }
  }
  return mountSheet(ctx, { notion: true });
}
