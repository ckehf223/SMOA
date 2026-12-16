import { h } from '../js/ui.js';
import { icon } from '../js/icons.js';

// The owning screen keeps its selection, keyboard and query behavior.
export function styleStatusTabs(element) {
  const buttons = [...element.children].filter(node => node.tagName === 'BUTTON');
  for (const name of [...element.classList]) if (name.startsWith('status-tabs-count-')) element.classList.remove(name);
  element.classList.add('status-tabs', 'status-tabs-count-' + buttons.length);
  for (const button of buttons) {
    const text = button.textContent.trim();
    if (!button.querySelector('svg')) button.prepend(icon(
      /목표|실적/.test(text) ? 'target' : /활동|참여|주관자|인력|성장/.test(text) ? 'activity'
        : /단계|추이|시간/.test(text) ? 'flow' : /기록|체크/.test(text) ? 'file' : 'grid'));
    if (!button.querySelector(':scope > span')) {
      const label = h('span');
      for (const node of [...button.childNodes]) if (node.nodeType === Node.TEXT_NODE) label.append(node);
      button.append(label);
    }
  }
  return element;
}
